"""
Collecteur Gmail IMAP pour mj.dunieres@gmail.com.
Lit les emails récents (non encore traités), extrait le texte, les PDF joints
(pypdf) et les invitations agenda (.ics), tout en maintenant un cache dédupliqué.
"""

import email
import hashlib
import imaplib
import io
import json
import logging
import os
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from email.header import decode_header
from email.message import Message
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Set
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup
from pypdf import PdfReader

from src.utils.text_helpers import normalize_text

logger = logging.getLogger(__name__)

PARIS_TZ = ZoneInfo("Europe/Paris")
PIPELINE_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_PROCESSED_PATH = PIPELINE_ROOT / "data" / "cache" / "processed_emails.json"
MAX_PDF_BYTES = 10 * 1024 * 1024


@dataclass
class ParsedIcsEvent:
    """Événement extrait directement d'une pièce jointe .ics."""

    uid: str
    summary: str
    start_iso: str
    end_iso: str
    all_day: bool = False
    location: str = ""
    description: str = ""


@dataclass
class RawEmail:
    """Représentation brute d'un email prêt pour l'analyse IA."""

    id: str
    message_id: str
    subject: str
    sender: str
    received_at: str
    body_text: str
    pdf_texts: List[Dict[str, str]] = field(default_factory=list)
    ics_events: List[ParsedIcsEvent] = field(default_factory=list)


def decode_mime_words(raw_value: Optional[str]) -> str:
    if not raw_value:
        return ""
    parts = decode_header(raw_value)
    decoded_chunks: List[str] = []
    for chunk, charset in parts:
        if isinstance(chunk, bytes):
            enc = charset or "utf-8"
            try:
                decoded_chunks.append(chunk.decode(enc, errors="replace"))
            except LookupError:
                decoded_chunks.append(chunk.decode("utf-8", errors="replace"))
        else:
            decoded_chunks.append(str(chunk))
    return normalize_text("".join(decoded_chunks))


def _unfold_ics(raw_ics: str) -> str:
    return re.sub(r"\r?\n[ \t]", "", raw_ics)


def _unescape_ics(val: str) -> str:
    return (
        val.replace("\\n", "\n")
        .replace("\\N", "\n")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
    )


def _parse_ics_dt(raw_val: str, params: str = "") -> tuple[Optional[str], bool]:
    """Convertit une date/heure ICS en ISO 8601 Europe/Paris + indicateur all_day."""
    val = raw_val.strip()
    if re.fullmatch(r"\d{8}", val) or "VALUE=DATE" in params.upper():
        try:
            d = datetime.strptime(val[:8], "%Y%m%d").date()
            return d.isoformat(), True
        except ValueError:
            return None, False

    m = re.fullmatch(r"(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?", val)
    if not m:
        return None, False

    y, mo, d, h, mi, s = [int(x) for x in m.groups()[:6]]
    is_utc = bool(m.group(7))
    try:
        if is_utc:
            dt = datetime(y, mo, d, h, mi, s, tzinfo=timezone.utc).astimezone(PARIS_TZ)
        else:
            dt = datetime(y, mo, d, h, mi, s, tzinfo=PARIS_TZ)
        return dt.isoformat(), False
    except ValueError:
        return None, False


def parse_ics_bytes(raw_bytes: bytes) -> List[ParsedIcsEvent]:
    """Extrait les VEVENT d'une pièce jointe iCalendar (.ics)."""
    try:
        text = raw_bytes.decode("utf-8", errors="replace")
    except Exception:
        return []

    unfolded = _unfold_ics(text)
    events: List[ParsedIcsEvent] = []
    in_event = False
    current: Dict[str, tuple[str, str]] = {}

    for line in unfolded.splitlines():
        stripped = line.strip()
        if stripped == "BEGIN:VEVENT":
            in_event = True
            current = {}
        elif stripped == "END:VEVENT" and in_event:
            in_event = False
            summary = _unescape_ics(current.get("SUMMARY", ("", ""))[0]).strip()
            dtstart_raw, dtstart_params = current.get("DTSTART", ("", ""))
            dtend_raw, dtend_params = current.get("DTEND", ("", ""))
            start_iso, all_day = _parse_ics_dt(dtstart_raw, dtstart_params)
            end_iso, _ = _parse_ics_dt(dtend_raw, dtend_params)
            if summary and start_iso:
                if not end_iso:
                    end_iso = start_iso
                events.append(
                    ParsedIcsEvent(
                        uid=current.get("UID", ("", ""))[0].strip(),
                        summary=summary,
                        start_iso=start_iso,
                        end_iso=end_iso,
                        all_day=all_day,
                        location=_unescape_ics(current.get("LOCATION", ("", ""))[0]).strip(),
                        description=_unescape_ics(current.get("DESCRIPTION", ("", ""))[0]).strip(),
                    )
                )
        elif in_event and ":" in stripped:
            prop_part, val_part = stripped.split(":", 1)
            prop_name, _, params = prop_part.partition(";")
            current[prop_name.upper()] = (val_part, params)

    return events


def _extract_pdf_text(pdf_bytes: bytes, max_pages: int = 8) -> str:
    if len(pdf_bytes) > MAX_PDF_BYTES:
        return ""
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        chunks: List[str] = []
        for page in reader.pages[:max_pages]:
            txt = page.extract_text() or ""
            if txt.strip():
                chunks.append(txt.strip())
        return normalize_text("\n\n".join(chunks))[:6000]
    except Exception as e:
        logger.debug(f"Erreur lecture PDF pièce jointe : {e}")
        return ""


def parse_email_message(msg: Message) -> RawEmail:
    """Transforme un email.message.Message en RawEmail structuré."""
    subject = decode_mime_words(msg.get("Subject")) or "(Sans objet)"
    sender = decode_mime_words(msg.get("From")) or "Expéditeur inconnu"
    raw_msg_id = (msg.get("Message-ID") or "").strip()

    date_header = msg.get("Date")
    received_dt: Optional[datetime] = None
    if date_header:
        try:
            received_dt = parsedate_to_datetime(date_header)
            if received_dt.tzinfo is None:
                received_dt = received_dt.replace(tzinfo=PARIS_TZ)
            else:
                received_dt = received_dt.astimezone(PARIS_TZ)
        except Exception:
            received_dt = None
    if received_dt is None:
        received_dt = datetime.now(PARIS_TZ)

    stable_key = raw_msg_id or f"{sender}|{subject}|{received_dt.isoformat()}"
    email_id = hashlib.sha256(stable_key.encode("utf-8")).hexdigest()[:20]

    plain_parts: List[str] = []
    html_parts: List[str] = []
    pdf_texts: List[Dict[str, str]] = []
    ics_events: List[ParsedIcsEvent] = []

    if msg.is_multipart():
        for part in msg.walk():
            content_type = (part.get_content_type() or "").lower()
            disposition = (part.get("Content-Disposition") or "").lower()
            filename = decode_mime_words(part.get_filename())

            try:
                payload = part.get_payload(decode=True)
            except Exception:
                payload = None
            if payload is None:
                continue

            if content_type == "text/calendar" or filename.lower().endswith(".ics"):
                ics_events.extend(parse_ics_bytes(payload))
                continue

            if content_type == "application/pdf" or filename.lower().endswith(".pdf"):
                extracted = _extract_pdf_text(payload)
                if extracted:
                    pdf_texts.append({"filename": filename or "document.pdf", "text": extracted})
                continue

            if "attachment" in disposition:
                continue

            charset = part.get_content_charset() or "utf-8"
            try:
                text_chunk = payload.decode(charset, errors="replace")
            except LookupError:
                text_chunk = payload.decode("utf-8", errors="replace")

            if content_type == "text/plain":
                plain_parts.append(text_chunk)
            elif content_type == "text/html":
                html_parts.append(text_chunk)
    else:
        payload = msg.get_payload(decode=True) or b""
        charset = msg.get_content_charset() or "utf-8"
        try:
            text_chunk = payload.decode(charset, errors="replace")
        except LookupError:
            text_chunk = payload.decode("utf-8", errors="replace")

        if (msg.get_content_type() or "").lower() == "text/html":
            html_parts.append(text_chunk)
        else:
            plain_parts.append(text_chunk)

    body_text = ""
    if plain_parts:
        body_text = normalize_text("\n\n".join(plain_parts))
    elif html_parts:
        soup = BeautifulSoup("\n".join(html_parts), "html.parser")
        for tag in soup(["script", "style", "head"]):
            tag.decompose()
        body_text = normalize_text(soup.get_text("\n"))

    return RawEmail(
        id=email_id,
        message_id=raw_msg_id or email_id,
        subject=subject,
        sender=sender,
        received_at=received_dt.isoformat(),
        body_text=body_text[:8000],
        pdf_texts=pdf_texts,
        ics_events=ics_events,
    )


class GmailScraper:
    """Client IMAP sécurisé pour scanner la boîte de réception Gmail de l'élu."""

    def __init__(
        self,
        gmail_user: Optional[str] = None,
        app_password: Optional[str] = None,
        lookback_hours: Optional[int] = None,
        processed_cache_path: Optional[Path] = None,
    ):
        self.gmail_user = (gmail_user or os.getenv("GMAIL_USER") or "mj.dunieres@gmail.com").strip()
        self.app_password = (app_password or os.getenv("GMAIL_APP_PASSWORD") or "").replace(" ", "").strip()
        env_hours = os.getenv("GMAIL_LOOKBACK_HOURS", "48")
        try:
            self.lookback_hours = lookback_hours if lookback_hours is not None else int(env_hours)
        except ValueError:
            self.lookback_hours = 48
        self.processed_cache_path = (
            Path(processed_cache_path) if processed_cache_path else DEFAULT_PROCESSED_PATH
        )
        self.enabled = bool(self.gmail_user and self.app_password)
        self._processed_ids: Dict[str, str] = self._load_processed()

    def _load_processed(self) -> Dict[str, str]:
        if not self.processed_cache_path.exists():
            return {}
        try:
            with open(self.processed_cache_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def save_processed(self, processed_ids: Set[str]) -> None:
        if not processed_ids:
            return
        now_iso = datetime.now(PARIS_TZ).isoformat()
        for eid in processed_ids:
            self._processed_ids[eid] = now_iso

        # Garder les 1000 derniers IDs traités maximum
        if len(self._processed_ids) > 1000:
            sorted_items = sorted(self._processed_ids.items(), key=lambda x: x[1], reverse=True)[:1000]
            self._processed_ids = dict(sorted_items)

        try:
            self.processed_cache_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.processed_cache_path, "w", encoding="utf-8") as f:
                json.dump(self._processed_ids, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.warning(f"Impossible de sauvegarder processed_emails.json : {e}")

    def fetch_recent_emails(self, max_emails: int = 35) -> List[RawEmail]:
        if not self.enabled:
            logger.info("Scanner Gmail désactivé (GMAIL_APP_PASSWORD non configuré).")
            return []

        since_date = (datetime.now(PARIS_TZ) - timedelta(hours=self.lookback_hours)).strftime("%d-%b-%Y")
        emails: List[RawEmail] = []

        try:
            with imaplib.IMAP4_SSL("imap.gmail.com", 993, timeout=20) as mail:
                mail.login(self.gmail_user, self.app_password)
                status, _ = mail.select("INBOX", readonly=True)
                if status != "OK":
                    logger.warning("Impossible de sélectionner INBOX Gmail.")
                    return []

                status, data = mail.search(None, f'(SINCE "{since_date}")')
                if status != "OK" or not data or not data[0]:
                    return []

                msg_nums = data[0].split()[-max_emails:]
                cutoff_dt = datetime.now(PARIS_TZ) - timedelta(hours=self.lookback_hours)

                for num in reversed(msg_nums):
                    res_status, msg_data = mail.fetch(num, "(BODY.PEEK[])")
                    if res_status != "OK" or not msg_data:
                        continue

                    raw_bytes = None
                    for item in msg_data:
                        if isinstance(item, tuple) and len(item) >= 2:
                            raw_bytes = item[1]
                            break
                    if not raw_bytes:
                        continue

                    parsed_msg = email.message_from_bytes(raw_bytes)
                    raw_email = parse_email_message(parsed_msg)

                    # Vérifier que la date est bien dans la fenêtre lookback_hours
                    try:
                        rec_dt = datetime.fromisoformat(raw_email.received_at)
                        if rec_dt < cutoff_dt:
                            continue
                    except ValueError:
                        pass

                    if raw_email.id in self._processed_ids:
                        continue

                    emails.append(raw_email)

            logger.info(f"Gmail IMAP : {len(emails)} nouveau(x) mail(s) à analyser.")
            return emails
        except Exception as e:
            logger.error(f"Erreur connexion Gmail IMAP : {e}")
            return []
