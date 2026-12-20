"""
Résolveur récursif pour les publications Calaméo (agendas, plaquettes touristiques, affiches).
Supporte les métadonnées pinwheel, le téléchargement PDF (texte ou binaire multimodal)
et le repli par images de pages publiques.
"""

import io
import json
import logging
import re
from typing import Any, Dict, List, Optional, Tuple
from bs4 import BeautifulSoup
from pypdf import PdfReader

from src.utils.http_client import fetch_bytes, fetch_url
from src.utils.text_helpers import normalize_text, smart_truncate

logger = logging.getLogger(__name__)

MAX_PDF_TEXT_CHARS = 24000
MAX_MULTIMODAL_PDF_BYTES = 18 * 1024 * 1024


def _clean_calameo_description(text: Optional[str]) -> str:
    if not text:
        return ""
    cleaned = normalize_text(text)
    cleaned = re.sub(r"(?:\.\.\.\s*)?(?:\n|\s)+(?:Plus|Lire la suite)\s*$", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


class CalameoResolver:
    """Extrait le contenu textuel, PDF, images de pages et métadonnées d'un agenda Calaméo."""

    def __init__(
        self,
        timeout: int = 15,
        max_pdf_size_mb: int = 45,
        max_pdf_pages: int = 20,
        max_vision_pages: int = 10,
    ):
        self.timeout = timeout
        self.max_pdf_size_mb = max_pdf_size_mb
        self.max_pdf_pages = max_pdf_pages
        self.max_vision_pages = max_vision_pages

    @staticmethod
    def extract_bkcode(url: str) -> Optional[str]:
        """Extrait l'identifiant Calaméo (bkcode) d'une URL."""
        match = re.search(r"/(?:read|books)/([a-zA-Z0-9]+)", url)
        if match:
            return match.group(1)
        match_query = re.search(r"bkcode=([a-zA-Z0-9]+)", url)
        if match_query:
            return match_query.group(1)
        return None

    def _fetch_pinwheel_metadata(self, bkcode: str) -> Dict[str, Any]:
        """Interroge l'API publique pinwheel de Calaméo pour récupérer les métadonnées complètes."""
        api_url = f"https://d.calameo.com/pinwheel/viewer/book/get?bkcode={bkcode}"
        raw = fetch_url(api_url, timeout=self.timeout)
        if not raw:
            return {}
        try:
            payload = json.loads(raw)
        except ValueError:
            logger.warning(f"Réponse pinwheel JSON invalide pour Calaméo {bkcode}")
            return {}

        if not isinstance(payload, dict) or payload.get("status") != "ok":
            return {}

        content = payload.get("content") or {}
        if not isinstance(content, dict):
            return {}

        account = content.get("account") or {}
        document = content.get("document") or {}
        url_info = content.get("url") or {}
        features = content.get("features") or {}
        download = features.get("download") or {}

        poster = url_info.get("poster")
        if isinstance(poster, str) and poster.startswith("//"):
            poster = f"https:{poster}"

        pages_count = 0
        try:
            pages_count = int(document.get("pages") or 0)
        except (TypeError, ValueError):
            pages_count = 0

        return {
            "title": normalize_text(content.get("name")) if content.get("name") else None,
            "author": normalize_text(account.get("name")) if account.get("name") else None,
            "key": content.get("key") or None,
            "pages_count": pages_count,
            "cover_image": poster or None,
            "download_enabled": bool(download.get("enabled")),
            "download_url": download.get("url") or None,
        }

    def _extract_pdf_content(self, download_url: str) -> Tuple[str, Optional[bytes]]:
        """
        Télécharge le PDF Calaméo et extrait le texte page par page.
        Si le texte extrait est trop court (< 120 car., PDF image/scanné) et <= 18 Mo,
        conserve les octets PDF pour lecture multimodale par Gemini.
        """
        max_bytes = self.max_pdf_size_mb * 1024 * 1024
        pdf_data = fetch_bytes(download_url, timeout=max(self.timeout, 30), max_size_bytes=max_bytes)
        if not pdf_data:
            logger.warning(f"Impossible de télécharger le PDF Calaméo depuis {download_url}")
            return "", None

        extracted_chunks: List[str] = []
        try:
            reader = PdfReader(io.BytesIO(pdf_data))
            pages_to_read = min(len(reader.pages), self.max_pdf_pages)
            for page_idx in range(pages_to_read):
                text = reader.pages[page_idx].extract_text()
                if text:
                    clean_text = re.sub(r"\s+", " ", text).strip()
                    if clean_text:
                        extracted_chunks.append(f"[Page {page_idx + 1}] {clean_text}")
        except Exception as e:
            logger.warning(f"Erreur lors du décodage PDF Calaméo : {e}")

        pdf_text = "\n".join(extracted_chunks)[:MAX_PDF_TEXT_CHARS]
        if len(pdf_text) < 120 and len(pdf_data) <= MAX_MULTIMODAL_PDF_BYTES:
            logger.info(
                f"PDF Calaméo peu textuel ({len(pdf_text)} car., {len(pdf_data)} octets) : "
                "conservation du binaire pour Gemini multimodal."
            )
            return pdf_text, pdf_data

        if pdf_text:
            logger.info(f"PDF Calaméo extrait avec succès ({len(pdf_text)} caractères).")
        return pdf_text, None

    def resolve(self, url: str) -> Optional[Dict[str, Any]]:
        bkcode = self.extract_bkcode(url)
        if not bkcode:
            logger.warning(f"Impossible de trouver le code document Calaméo dans {url}")
            return None

        logger.info(f"Résolution récursive Calaméo pour le document : {bkcode}")

        # 1. Priorité : métadonnées structurées via l'API pinwheel
        pinwheel = self._fetch_pinwheel_metadata(bkcode)
        title = pinwheel.get("title")
        author = pinwheel.get("author")
        cover_image = pinwheel.get("cover_image")
        calameo_key = pinwheel.get("key")
        pages_count = int(pinwheel.get("pages_count") or 0)
        download_enabled = bool(pinwheel.get("download_enabled"))
        download_url = pinwheel.get("download_url")
        description = None

        # 2. Complément via la page book publique (description / secours métadonnées)
        book_url = f"https://www.calameo.com/books/{bkcode}"
        html = fetch_url(book_url, timeout=self.timeout)
        if html:
            soup = BeautifulSoup(html, "html.parser")

            if not title:
                t_elem = soup.select_one("h1.title, .book-detail h1")
                if t_elem:
                    title = normalize_text(t_elem.get_text(strip=True))

            if not author:
                a_elem = soup.select_one(".name, .author")
                if a_elem:
                    author = normalize_text(a_elem.get_text(strip=True))

            d_elem = soup.select_one(".book-description .about.hidden, .book-description p")
            if d_elem:
                description = _clean_calameo_description(d_elem.get_text(separator="\n", strip=True))

            og_desc = soup.find("meta", property="og:description")
            if og_desc and og_desc.get("content"):
                cand_og = _clean_calameo_description(og_desc["content"])
                if len(cand_og) > len(description or ""):
                    description = cand_og

            if not cover_image:
                img_elem = soup.select_one(".images img, .book-container img")
                if img_elem and img_elem.get("src"):
                    cover_image = img_elem.get("src")
                    if cover_image.startswith("//"):
                        cover_image = f"https:{cover_image}"

        # 3. Repli via la liseuse (ctx-content) si description vide
        if not description:
            viewer_url = f"https://v.calameo.com/?bkcode={bkcode}"
            v_html = fetch_url(viewer_url, timeout=self.timeout)
            if v_html:
                v_soup = BeautifulSoup(v_html, "html.parser")
                ctx = v_soup.select_one("#ctx-content")
                if ctx:
                    if not title:
                        h1 = ctx.find("h1")
                        title = normalize_text(h1.get_text(strip=True)) if h1 else None
                    if not author:
                        h3 = ctx.find("h3")
                        author = normalize_text(h3.get_text(strip=True)) if h3 else None
                    p = ctx.find("p")
                    if p:
                        description = _clean_calameo_description(p.get_text(separator="\n", strip=True))

        # 4. Extraction du PDF si le téléchargement est autorisé
        pdf_text = ""
        pdf_bytes: Optional[bytes] = None
        if download_enabled and download_url:
            pdf_text, pdf_bytes = self._extract_pdf_content(download_url)

        # 5. URLs des images de pages publiques (repli Vision si PDF bloqué ou scanné)
        page_image_urls: List[str] = []
        if calameo_key and pages_count > 0:
            limit = min(pages_count, self.max_vision_pages)
            page_image_urls = [
                f"https://i.calameoassets.com/{calameo_key}/p{i}.jpg"
                for i in range(1, limit + 1)
            ]

        if not title and not description and not pdf_text and not page_image_urls:
            logger.warning(f"Aucune métadonnée extraite pour Calaméo {bkcode}")
            return None

        clean_desc = _clean_calameo_description(description)
        summary_text = f"Document Calaméo '{title or 'Sans titre'}'"
        if author:
            summary_text += f" (par {author})"
        if clean_desc:
            summary_text += f" :\n{clean_desc}"
        if pdf_text:
            summary_text += f"\n\n[Extrait texte PDF Calaméo]\n{pdf_text[:2500]}"

        preview_text = smart_truncate(clean_desc or pdf_text or summary_text, 320)

        return {
            "type": "calameo",
            "bkcode": bkcode,
            "title": title or "Agenda / Document Calaméo",
            "author": author or "Haut Pays du Velay",
            "description": clean_desc,
            "preview_text": preview_text,
            "cover_image_url": cover_image,
            "enriched_text": summary_text,
            "original_url": url,
            "pages_count": pages_count,
            "download_url": download_url if download_enabled else None,
            "pdf_text": pdf_text,
            "pdf_bytes": pdf_bytes,
            "page_image_urls": page_image_urls,
        }
