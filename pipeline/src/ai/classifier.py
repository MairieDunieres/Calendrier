"""
Module d'évaluation déontologique et de classification par IA (Google Gemini)
aligné sur les 11 catégories unifiées du calendrier de Dunières.
"""

import hashlib
import json
import logging
import os
import re
import time
from datetime import date
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv

from src.ai.schemas import ClassifiedEvent, DocumentEventList
from src.scrapers.base_scraper import RawPublication
from src.utils.date_helpers import extract_time_range, get_current_date, parse_dates_from_string
from src.utils.http_client import fetch_bytes
from src.utils.text_helpers import clean_event_title, normalize_text, smart_truncate

load_dotenv()
logger = logging.getLogger(__name__)

PIPELINE_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_CACHE_PATH = PIPELINE_ROOT / "data" / "cache" / "classifier_cache.json"
CACHE_SCHEMA_VERSION = "unified_v2"


def _build_system_prompt(ref_date: Optional[date] = None) -> str:
    ref = ref_date or get_current_date()
    return f"""Tu es l'assistant d'évaluation déontologique et éditoriale du portail citoyen officiel de la commune de Dunières (Haute-Loire, 43220) et de la communauté de communes 'Haut Pays du Velay Communauté'.

Ton rôle est d'analyser chaque publication web pour déterminer si elle doit être diffusée aux administrés sur le calendrier unifié et de la classer dans l'une des 11 catégories exactes :
- "Conseil Communal" (conseils municipaux de Dunières, délibérations communales, vœux du maire)
- "Conseil Intercommunal" (conseil communautaire Haut Pays du Velay, décisions intercommunales)
- "Commission" (commissions thématiques, réunions de travail municipales)
- "Rendez-vous" (permanences officielles, rendez-vous administratifs datés)
- "Événement Associatif" (fêtes locales, lotos, concours, randos, associations, sports ouverts au public)
- "Événement Culturel" (médiathèque, concerts, cinéma, théâtre, expositions, patrimoine)
- "Enfance & Jeunesse" (écoles, cantine, centre de loisirs, ados, conseil des jeunes)
- "Travaux & Voirie" (arrêtés de circulation, routes barrées, déviations, chantiers, enrobé)
- "Services & Déchets" (déchèterie, collecte des déchets, France Services, MDA, services publics)
- "Alertes & Météo" (alertes météo, neige/verglas, coupures eau/électricité, sécurité publique)
- "Autre" (uniquement si aucune autre catégorie ne convient)

EXCLUSION FORMELLE (is_public_interest = False, category = "Non retenu") :
- FAITS DIVERS INDIVIDUELS : accidents de la route, cambriolages, violences, affaires judiciaires.
- VIE PRIVÉE : litiges de voisinage, condoléances privées.
- ENTREPRISES PRIVÉES & PUBLI-REPORTAGES : ouvertures/portraits de commerces ou entreprises privées, promotions commerciales.
- COMPTES-RENDUS SPORTIFS OU SORTIES DE LIVRES SANS ÉVÉNEMENT À VENIR.
- DÉBATS PARTISANS.

RÈGLES D'EXTRACTION STRICTES :
- La date de référence aujourd'hui est {ref.isoformat()} (année {ref.year}).
- Extrais UNIQUEMENT la date, les horaires, le lieu précis et le tarif d'entrée de l'ÉVÉNEMENT PRINCIPAL.
- Si plusieurs séances ont lieu le même jour, renseigne start_time/end_time avec la première et ajoute les suivantes dans additional_slots au format 'HH:MM-HH:MM'.
- Titre sobre en français avec majuscule initiale (max 120 caractères) et résumé factuel en 1 à 3 phrases.
"""


def _detect_image_mime(data: bytes, url: str) -> Optional[str]:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    low = (url or "").lower()
    if low.endswith(".png"):
        return "image/png"
    if low.endswith((".jpg", ".jpeg")):
        return "image/jpeg"
    if low.endswith(".webp"):
        return "image/webp"
    return None


class GeminiClassifier:
    """Classeur IA utilisant Google Gemini avec cache disque et repli heuristique déterministe."""

    def __init__(self, api_key: Optional[str] = None, cache_path: Optional[Path] = None):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY")
        self.cache_path = Path(cache_path) if cache_path is not None else DEFAULT_CACHE_PATH
        self.client = None
        self._cache: Dict[str, Dict[str, Any]] = {}

        if self.api_key and self.api_key != "AIzaSyYourGeminiApiKeyHere":
            try:
                from google import genai
                self.client = genai.Client(api_key=self.api_key)
                self._load_cache()
                logger.info("Client Google Gemini (Classificateur Web) initialisé.")
            except Exception as e:
                logger.warning(f"Impossible d'initialiser google-genai : {e}. Mode repli actif.")
        else:
            logger.info("Aucune clé GEMINI_API_KEY valide : mode heuristique activé.")

        self.stats: Dict[str, Any] = {
            "mode": "gemini" if self.client else "heuristic",
            "gemini_ok": 0,
            "gemini_fallback": 0,
            "cache_hits": 0,
            "heuristic_only": 0,
        }

    def _load_cache(self) -> None:
        if not self.cache_path.exists():
            return
        try:
            with open(self.cache_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                self._cache = data
        except Exception:
            self._cache = {}

    def save_cache(self) -> None:
        if not self.client or not self._cache:
            return
        try:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.cache_path, "w", encoding="utf-8") as f:
                json.dump(self._cache, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.warning(f"Impossible de sauvegarder le cache IA : {e}")

    def _compute_cache_key(self, pub: RawPublication, ref_date: date) -> str:
        payload = "|".join([
            CACHE_SCHEMA_VERSION,
            str(ref_date.year),
            pub.id or "",
            normalize_text(pub.title),
            normalize_text(pub.content),
            str(pub.published_at or ""),
            ",".join(sorted(pub.enrichment.keys())),
            str(pub.image_url or ""),
        ])
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def classify(self, pub: RawPublication, ref_date: Optional[date] = None) -> ClassifiedEvent:
        ref = ref_date or get_current_date()

        if self.client:
            cache_key = self._compute_cache_key(pub, ref)
            cached = self._cache.get(cache_key)
            if isinstance(cached, dict) and cached.get("engine") == "gemini" and isinstance(cached.get("event"), dict):
                try:
                    event = ClassifiedEvent(**cached["event"])
                    self.stats["cache_hits"] += 1
                    return event
                except Exception:
                    pass

            try:
                event = self._classify_with_gemini(pub, ref_date=ref)
                self._cache[cache_key] = {
                    "engine": "gemini",
                    "cached_at": ref.isoformat(),
                    "event": event.model_dump(),
                }
                self.stats["gemini_ok"] += 1
                return event
            except Exception as e:
                logger.warning(f"Erreur Gemini pour '{pub.title}': {e}. Repli heuristique.")
                self.stats["gemini_fallback"] += 1
                return self._classify_heuristically(pub, ref_date=ref)

        self.stats["heuristic_only"] += 1
        return self._classify_heuristically(pub, ref_date=ref)

    def _classify_with_gemini(self, pub: RawPublication, ref_date: Optional[date] = None) -> ClassifiedEvent:
        from google.genai import types

        ref = ref_date or get_current_date()
        clean_title = normalize_text(pub.title)
        clean_content = normalize_text(pub.content)

        prompt = f"""Analyse cette publication issue de la source '{pub.source_name}' (type={'presse' if pub.raw_metadata.get('is_press') else 'officiel'}) :
TITRE : {clean_title}
DATE SOURCE : {pub.published_at or 'Inconnue'}
CONTENU COMPLET (incluant enrichissements Calaméo/PDF) :
{clean_content[:4000]}

Retourne l'objet JSON correspondant au schéma attendu."""

        contents: Any = prompt
        if (
            not pub.raw_metadata.get("is_press")
            and pub.image_url
            and len(clean_content) < 280
        ):
            img_bytes = fetch_bytes(pub.image_url, timeout=10, max_size_bytes=3 * 1024 * 1024)
            if img_bytes:
                mime = _detect_image_mime(img_bytes, pub.image_url)
                if mime:
                    contents = [prompt, types.Part.from_bytes(data=img_bytes, mime_type=mime)]

        last_exc: Optional[Exception] = None
        delays = (2, 5)
        for attempt in range(3):
            try:
                response = self.client.models.generate_content(
                    model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=_build_system_prompt(ref),
                        response_mime_type="application/json",
                        response_schema=ClassifiedEvent,
                        temperature=0.1,
                    ),
                )
                data = json.loads(response.text)
                event = ClassifiedEvent(**data)
                event.title = clean_event_title(smart_truncate(event.title, 120))
                event.summary = normalize_text(event.summary)
                event.location = normalize_text(event.location) or "Dunières / Haut Pays du Velay"
                if event.price:
                    event.price = normalize_text(event.price)
                return event
            except Exception as e:
                last_exc = e
                if attempt < len(delays):
                    time.sleep(delays[attempt])

        raise last_exc if last_exc else RuntimeError("Échec Gemini inconnu")

    def extract_calameo_events(
        self,
        pub: RawPublication,
        ref_date: Optional[date] = None,
    ) -> List[ClassifiedEvent]:
        """
        Extrait tous les événements publics datés distincts d'un agenda Calaméo
        (texte PDF, PDF binaire multimodal, ou images de pages publiques).
        """
        if not self.client or "calameo" not in pub.enrichment:
            return []

        from google.genai import types

        ref = ref_date or get_current_date()
        cal = pub.enrichment["calameo"]
        bkcode = str(cal.get("bkcode") or "")
        pdf_text = str(cal.get("pdf_text") or "")
        pdf_bytes = cal.get("pdf_bytes")
        page_image_urls = list(cal.get("page_image_urls") or [])

        has_text = len(pdf_text.strip()) >= 120
        if not has_text and not pdf_bytes and not page_image_urls:
            return []

        digest_src = hashlib.sha1(pdf_text[:2000].encode("utf-8")).hexdigest() if has_text else str(len(page_image_urls))
        cache_key = hashlib.sha256(
            "|".join(["calameo_multi_v2", str(ref.year), bkcode, str(len(pdf_text)), digest_src]).encode("utf-8")
        ).hexdigest()

        cached = self._cache.get(cache_key)
        if isinstance(cached, dict) and cached.get("engine") == "gemini" and isinstance(cached.get("events"), list):
            try:
                events = [ClassifiedEvent(**item) for item in cached["events"]]
                self.stats["cache_hits"] += 1
                return events
            except Exception:
                pass

        doc_title = normalize_text(str(cal.get("title") or pub.title))
        prompt = f"""Analyse cet agenda officiel Calaméo intitulé '{doc_title}' (source : '{pub.source_name}', année de référence : {ref.year}, aujourd'hui : {ref.isoformat()}).

Extrais UNIQUEMENT les événements publics datés pertinents pour un calendrier municipal citoyen de Dunières (max 25).

RÈGLES STRICTES DE FILTRAGE (anti-saturation) :
1. EXCLUSION DU COMMERCIAL PRIVÉ : ignore systématiquement les offres commerciales privées (séances/nocturnes de spa, dégustations ou soirées chez des cavistes/bars à vin, brunchs/menus ou cours de cuisine de restaurants, ventes privées ou animations commerciales de boutiques, séances payantes récurrentes de yoga/sophrologie/bien-être hors grand événement associatif).
2. PÉRIMÈTRE GÉOGRAPHIQUE :
   - À Dunières : garde tous les événements publics associatifs, culturels, citoyens, sportifs, santé/services, expositions, cinéma et fêtes locales.
   - Dans les autres communes du Haut Pays du Velay (Montfaucon-en-Velay, Riotord, Raucoules, Saint-Bonnet-le-Froid, Saint-Romain-Lachalm, Montregard, Saint-Julien-Molhesabate) : ne garde QUE les temps forts majeurs ou d'utilité publique (don du sang, Téléthon, marchés de Noël, fêtes de village, grands concerts/spectacles, événements intercommunaux HPVC). Ignore les petits ateliers locaux (couture, scrabble, aquarelle, pyrogravure, etc.) et les activités commerciales.
3. Ignore les publicités et pages de garde sans événement daté.

Pour chaque événement retenu :
- is_public_interest = true
- start_date OBLIGATOIRE au format YYYY-MM-DD (et end_date si plusieurs jours)
- start_time et end_time au format 24h HH:MM si indiqués, sinon null
- location : lieu précis en précisant le nom de la commune (ex. 'Salle des fêtes, Dunières')
- category : catégorie exacte parmi les 11 catégories unifiées
- title : titre sobre et clair (max 120 caractères)
- summary : résumé factuel concis en 1 à 2 phrases
- price : tarif explicite ou 'Gratuit' si mentionné, sinon null"""

        contents: Any = prompt
        if has_text:
            contents = f"{prompt}\n\nCONTENU TEXTUEL EXTRAIT DU PDF :\n{pdf_text[:24000]}"
        elif pdf_bytes:
            contents = [
                prompt,
                types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf"),
            ]
        else:
            parts: List[Any] = [prompt]
            for img_url in page_image_urls[:8]:
                img_bytes = fetch_bytes(img_url, timeout=10, max_size_bytes=3 * 1024 * 1024)
                if img_bytes:
                    mime = _detect_image_mime(img_bytes, img_url)
                    if mime:
                        parts.append(types.Part.from_bytes(data=img_bytes, mime_type=mime))
            if len(parts) <= 1:
                return []
            contents = parts

        last_exc: Optional[Exception] = None
        delays = (2, 5)
        for attempt in range(3):
            try:
                response = self.client.models.generate_content(
                    model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=_build_system_prompt(ref),
                        response_mime_type="application/json",
                        response_schema=DocumentEventList,
                        temperature=0.1,
                    ),
                )
                data = json.loads(response.text)
                parsed = DocumentEventList(**data)
                cleaned_events: List[ClassifiedEvent] = []
                for ev in parsed.events[:40]:
                    if not ev.is_public_interest or not ev.start_date:
                        continue
                    ev.title = clean_event_title(smart_truncate(ev.title, 120))
                    ev.summary = normalize_text(ev.summary)
                    ev.location = normalize_text(ev.location) or "Haut Pays du Velay"
                    if ev.price:
                        ev.price = normalize_text(ev.price)
                    cleaned_events.append(ev)

                self._cache[cache_key] = {
                    "engine": "gemini",
                    "cached_at": ref.isoformat(),
                    "events": [ev.model_dump() for ev in cleaned_events],
                }
                self.stats["gemini_ok"] += 1
                logger.info(f"Calaméo '{doc_title}' : {len(cleaned_events)} événement(s) extrait(s) par Gemini.")
                return cleaned_events
            except Exception as e:
                last_exc = e
                if attempt < len(delays):
                    time.sleep(delays[attempt])

        logger.warning(f"Échec extraction multi-événements Calaméo '{doc_title}' : {last_exc}")
        return []

    @staticmethod
    def _extract_primary_text(title_clean: str, content_clean: str, is_press: bool) -> str:
        if not is_press:
            return f"{title_clean}\n{content_clean}"
        paragraphs = [p.strip() for p in content_clean.split("\n\n") if p.strip()]
        if len(paragraphs) <= 1 and "\n" in content_clean:
            paragraphs = [p.strip() for p in content_clean.split("\n") if p.strip()]
        kept: List[str] = []
        for idx, p in enumerate(paragraphs[:3]):
            if idx >= 1 and len(p) <= 95 and not p.endswith((".", "!", "?", "»", '"')):
                if re.search(
                    r"\b(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre|no[ëe]l|sortie)\b",
                    p,
                    re.IGNORECASE,
                ):
                    break
            kept.append(p)
        body = "\n\n".join(kept) if kept else content_clean[:800]
        return f"{title_clean}\n{body}"

    def _extract_location(self, text: str) -> str:
        for line in text.splitlines():
            if "📍" in line:
                loc = normalize_text(line.split("📍", 1)[1].strip(" :-–\t"))
                if 2 < len(loc) <= 120:
                    return loc

        m_venue = re.search(
            r"\b(?:à\s+la|a\s+la|à\s+l['’]|au)\s+"
            r"((?:Salle|Médiathèque|Bibliothèque|Gymnase|Mairie|Cinéma|Église|Caserne|Centre|Foyer|Espace|Maison|Stade|Complexe)"
            r"(?:\s+(?:de\s+la|de\s+l['’]|des|du|de|d['’]))?"
            r"(?:\s+[A-Za-zÀ-ÿ0-9'’-]+){1,6}?)"
            r"(?=\s+(?:a|est|sont|ont|aura|sera|propose|accueille|rencontre|pour|avec|qui|et)\b|\s+(?:de|du|le)\s+\d|[,.\n(:]|$)",
            text,
            re.IGNORECASE,
        )
        commune_match = re.search(
            r"\b(?:à|en)\s+(Dunières|Montfaucon-en-Velay|Raucoules|Riotord|Saint[- ]Romain[- ]Lachalm|Montregard|Saint[- ]Bonnet[- ]le[- ]Froid|Saint[- ]Julien[- ]Molhesabate|Tence)\b",
            text,
            re.IGNORECASE,
        )
        venue_str = normalize_text(m_venue.group(1)) if m_venue else ""
        if venue_str and venue_str[0].islower():
            venue_str = venue_str[0].upper() + venue_str[1:]

        commune_str = ""
        if commune_match:
            raw_c = normalize_text(commune_match.group(1))
            commune_str = raw_c.title().replace("-En-", "-en-").replace("-Le-", "-le-") if raw_c.isupper() else raw_c

        if venue_str and commune_str:
            return venue_str if commune_str.lower() in venue_str.lower() else f"{venue_str}, {commune_str}"
        if venue_str:
            return venue_str
        if commune_str:
            return commune_str
        return "Dunières / Haut Pays du Velay"

    @staticmethod
    def _extract_price(text: str) -> Optional[str]:
        if not text:
            return None
        segments = re.split(r"[\n.!?;]+", text)
        excluded_re = re.compile(
            r"(?:lot\s*=|premier\s+lot|b[ée]n[ée]fices?|vendue?\s+au\s+prix|éditions?|budget|subvention)",
            re.IGNORECASE,
        )
        for seg in segments:
            if excluded_re.search(seg):
                continue
            m = re.search(
                r"(?:tarif|prix|adulte|formule|place|billet|entr[ée]e|inscription|menu)"
                r"(?:\s*\([^)]+\))?\s*[:àa]?\s*(\d+(?:[.,]\d{1,2})?\s*€)",
                seg,
                re.IGNORECASE,
            )
            if m:
                return re.sub(r"\s+", " ", m.group(1)).strip()

        for seg in segments:
            if excluded_re.search(seg):
                continue
            if re.search(r"\b(?:entr[ée]e\s+libre|acc[èe]s\s+libre)\b", seg, re.IGNORECASE):
                return "Gratuit"
            if re.search(r"\bgratuit(?:e|s)?\b", seg, re.IGNORECASE) and not re.search(
                r"accompagnement\s+gratuit|moins\s+de\s+\d+\s+ans", seg, re.IGNORECASE
            ):
                return "Gratuit"
        return None

    @staticmethod
    def _make_rejection(title_clean: str, reason: str) -> ClassifiedEvent:
        return ClassifiedEvent(
            is_public_interest=False,
            rejection_reason=reason,
            title=clean_event_title(smart_truncate(title_clean, 120)),
            summary="Information exclue du portail public.",
            category="Non retenu",
            badge="Exclu",
            location="Dunières",
            importance="low",
            content_type="news",
            price=None,
            start_date=None,
            end_date=None,
        )

    def _classify_heuristically(self, pub: RawPublication, ref_date: Optional[date] = None) -> ClassifiedEvent:
        ref = ref_date or get_current_date()
        is_press = bool(pub.raw_metadata.get("is_press"))
        title_clean = clean_event_title(pub.title) or normalize_text(pub.title)
        content_clean = normalize_text(pub.content)
        full_text = f"{title_clean}\n{content_clean}".lower()
        primary_text = self._extract_primary_text(title_clean, content_clean, is_press=is_press)
        primary_lower = primary_text.lower()

        if any(re.search(p, full_text, re.IGNORECASE) for p in [r"\bpubli-?reportage\b", r"\bcontenu sponsoris[ée]\b"]):
            return self._make_rejection(title_clean, "Publi-reportage ou communication commerciale privée")

        has_public_marker = any(
            w in primary_lower
            for w in [
                "association", "conseil municipal", "mairie", "commune",
                "fête", "marché", "forum", "karaoké", "spectacle",
                "concert", "loto", "concours", "réunion publique",
            ]
        )
        private_patterns = [
            r"\bmicro-?entreprise\b", r"\bouvre son garage\b", r"\bcr[ée]e des bijoux\b",
            r"\blance son activit[ée]\b", r"\bpropose diff[ée]rentes prestations\b",
        ]
        if not has_public_marker and any(re.search(p, full_text) for p in private_patterns):
            return self._make_rejection(title_clean, "Portrait ou ouverture d'entreprise commerciale privée")

        strong_safe = [
            "réunion publique", "sensibilisation", "premiers secours", "formation",
            "route barrée", "déviation", "cinéma", "spectacle", "théâtre", "atelier", "conférence",
        ]
        is_safe = any(w in full_text for w in strong_safe)
        fait_divers = [
            r"\baccident de la route\b", r"\baccident mortel\b", r"\bcambriolages?\b",
            r"\bvol avec effraction\b", r"\bgarde [àa] vue\b", r"\btribunal correctionnel\b",
        ]
        if not is_safe and any(re.search(p, full_text, re.IGNORECASE) for p in fait_divers):
            return self._make_rejection(title_clean, "Fait divers individuel sans portée de service public")

        # Mapping vers les 11 catégories unifiées
        category = "Événement Associatif"
        badge = "Animation"
        importance = "normal"

        if any(w in primary_lower for w in [
            "monoxyde de carbone", "intoxication", "alerte", "vigilance météo",
            "coupure d'eau", "coupure d'électricité", "enedis", "neige", "verglas", "inondation"
        ]):
            category = "Alertes & Météo"
            badge = "Alerte Publique"
            importance = "high"
        elif any(w in primary_lower for w in [
            "arrêté", "travaux", "circulation", "route barrée", "déviation", "enrobé", "chantier"
        ]):
            category = "Travaux & Voirie"
            badge = "Arrêté / Travaux"
            importance = "high"
        elif any(w in primary_lower for w in [
            "déchets", "déchèterie", "déchetterie", "poubelles", "france services", "mda"
        ]):
            category = "Services & Déchets"
            badge = "Service Public"
        elif "conseil communautaire" in primary_lower or "haut pays du velay" in primary_lower and "conseil" in primary_lower:
            category = "Conseil Intercommunal"
            badge = "Intercommunalité"
            importance = "high"
        elif any(
            re.search(rf"\b{re.escape(w)}\b", primary_lower)
            for w in [
                "conseil municipal", "délibération", "arrêté municipal", "arrêté du maire",
                "vœux du maire", "séance du conseil", "ordre du jour", "enquête publique", "élections"
            ]
        ) and "conseil municipal des jeunes" not in primary_lower:
            category = "Conseil Communal"
            badge = "Conseil Municipal"
            importance = "high"
        elif "commission" in primary_lower:
            category = "Commission"
            badge = "Commission"
        elif any(w in primary_lower for w in ["permanence", "rendez-vous"]):
            category = "Rendez-vous"
            badge = "Permanence"
        elif any(w in primary_lower for w in [
            "médiathèque", "bibliothèque", "exposition", "cinéma", "spectacle", "musique", "concert", "théâtre"
        ]):
            category = "Événement Culturel"
            badge = "Culture"
        elif any(w in primary_lower for w in [
            "école", "cantine", "jeunesse", "ados", "centre de loisirs"
        ]) and not any(w in primary_lower for w in ["soirée", "karaoké", "loto", "concert"]):
            category = "Enfance & Jeunesse"
            badge = "Enfance"

        d_start, d_end = parse_dates_from_string(primary_text, default_year=ref.year, ref_date=ref)
        if not d_start and pub.published_at:
            d_pub, _ = parse_dates_from_string(pub.published_at, default_year=ref.year, ref_date=ref)
            if d_pub:
                d_start = d_pub

        start_str = d_start.strftime("%Y-%m-%d") if d_start else None
        end_str = d_end.strftime("%Y-%m-%d") if d_end else None

        timing = extract_time_range(primary_text)
        slots = timing.get("slots", [])
        additional_slots = [
            f"{s['start_time']}-{s['end_time']}"
            for s in slots[1:]
            if s.get("start_time") and s.get("end_time")
        ]

        if category == "Alertes & Météo":
            content_type = "alert"
        elif category in ("Travaux & Voirie", "Conseil Communal", "Conseil Intercommunal", "Services & Déchets"):
            content_type = "info"
        elif is_press and not timing.get("start_time"):
            content_type = "news"
        else:
            content_type = "event"

        clean_lines = []
        body_part = primary_text.split("\n", 1)[1] if "\n" in primary_text else content_clean
        for line in body_part.splitlines():
            s = line.strip()
            if not s or s.startswith("http") or s.lower() == title_clean.lower():
                continue
            clean_lines.append(s)

        summary_base = " ".join(clean_lines[:3]) if clean_lines else title_clean
        return ClassifiedEvent(
            is_public_interest=True,
            rejection_reason=None,
            title=smart_truncate(title_clean, 120),
            summary=smart_truncate(summary_base, 260),
            category=category,
            badge=badge,
            location=self._extract_location(primary_text),
            importance=importance,
            content_type=content_type,
            price=self._extract_price(primary_text),
            start_date=start_str,
            end_date=end_str,
            start_time=timing.get("start_time"),
            end_time=timing.get("end_time"),
            additional_slots=additional_slots,
        )
