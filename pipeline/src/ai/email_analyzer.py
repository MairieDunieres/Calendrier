"""
Analyseur IA (Gemini 2.5 Flash) des emails reçus sur mj.dunieres@gmail.com
+ Gestionnaire persistant des rappels et échéances.
"""

import hashlib
import json
import logging
import os
import re
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv

from src.ai.schemas import ActionItem, EmailAnalysisResult, EmailExtractedEvent
from src.scrapers.gmail_scraper import RawEmail
from src.utils.date_helpers import extract_time_range, get_current_date, parse_dates_from_string
from src.utils.text_helpers import normalize_text, smart_truncate

load_dotenv()
logger = logging.getLogger(__name__)

PIPELINE_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_REMINDERS_PATH = PIPELINE_ROOT / "data" / "cache" / "reminders.json"


_IGNORED_TECH_SENDERS = (
    "no-reply@accounts.google.com",
    "noreply@github.com",
    "noreply@supabase.io",
    "noreply@mail.app.supabase.io",
)

_IGNORED_TECH_SUBJECT_TOKENS = (
    "alerte de securite",
    "security alert",
    "oauth application",
    "mot de passe d'application",
    "app password",
    "new app has been authorized",
)


def _is_ignored_technical_email(raw_email: RawEmail) -> bool:
    sender_low = (raw_email.sender or "").lower()
    if any(s in sender_low for s in _IGNORED_TECH_SENDERS):
        return True
    subject_norm = (
        normalize_text(raw_email.subject or "")
        .lower()
        .replace("é", "e")
        .replace("è", "e")
        .replace("ê", "e")
    )
    return any(tok in subject_norm for tok in _IGNORED_TECH_SUBJECT_TOKENS)


def _build_email_system_prompt(ref_date: Optional[date] = None) -> str:
    ref = ref_date or get_current_date()
    return f"""Tu es l'assistant personnel de Maxime Jacquiot, élu municipal à Dunières (Haute-Loire) et intercommunal (Haut Pays du Velay Communauté).
Tu analyses les emails reçus sur sa boîte professionnelle (mj.dunieres@gmail.com), incluant le texte extrait de leurs pièces jointes PDF et invitations agenda (.ics).

La date d'aujourd'hui est {ref.isoformat()}.

TES OBJECTIFS :
1. Pertinence (is_relevant_to_mandate) :
   - True pour tout email lié à la mairie, l'intercommunalité, les associations, la vie locale, les convocations, les administrés ou une demande de rendez-vous.
   - False uniquement pour les spams, newsletters commerciales ou notifications techniques automatiques sans utilité.

2. Résumé matinal (summary_one_liner) :
   - 1 phrase claire et synthétique (max 150 caractères) résumant l'essentiel du mail pour le récap WhatsApp.

3. Événements calendrier (events) :
   - Extrais chaque réunion, convocation, commission ou manifestation datée.
   - Utilise en priorité les dates/heures des pièces jointes .ics si présentes.
   - suggested_private = True pour toute réunion interne (conseil municipal, commission, bureau, rendez-vous de travail, convocation interne).
   - suggested_private = False uniquement pour un événement manifestement ouvert au grand public.
   - Choisis la catégorie exacte parmi les 11 catégories autorisées.

4. Choses précises à faire & Échéances (action_items) :
   - Repère toute action attendue de l'élu : répondre à quelqu'un, confirmer une présence, signer/relire un document, préparer un dossier, transmettre une information.
   - Si une date limite est mentionnée ("avant le...", "pour le...", "d'ici vendredi"), indique deadline au format YYYY-MM-DD.
   - Mets priority = "high" si urgent ou échéance proche.
"""


class ReminderManager:
    """Persiste les tâches/échéances extraites des mails et génère les rappels quotidiens."""

    def __init__(self, reminders_path: Optional[Path] = None):
        self.reminders_path = Path(reminders_path) if reminders_path else DEFAULT_REMINDERS_PATH
        self._items: List[Dict[str, Any]] = self._load()

    def _load(self) -> List[Dict[str, Any]]:
        if not self.reminders_path.exists():
            return []
        try:
            with open(self.reminders_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, list) else []
        except Exception:
            return []

    def save(self) -> None:
        try:
            self.reminders_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.reminders_path, "w", encoding="utf-8") as f:
                json.dump(self._items, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.warning(f"Impossible de sauvegarder reminders.json : {e}")

    def register_actions(
        self,
        email_obj: RawEmail,
        action_items: List[ActionItem],
        ref_date: Optional[date] = None,
    ) -> None:
        ref = ref_date or get_current_date()
        existing_ids = {item.get("id") for item in self._items}

        for idx, act in enumerate(action_items):
            if not act.deadline:
                continue
            try:
                dl = date.fromisoformat(act.deadline)
            except ValueError:
                continue
            if dl < ref:
                continue

            item_id = hashlib.sha256(
                f"{email_obj.id}|{idx}|{act.title}".encode("utf-8")
            ).hexdigest()[:16]
            if item_id in existing_ids:
                continue

            self._items.append({
                "id": item_id,
                "title": act.title,
                "deadline": act.deadline,
                "priority": act.priority,
                "mail_subject": email_obj.subject,
                "mail_from": email_obj.sender,
            })
            existing_ids.add(item_id)

    def get_due_reminders(self, ref_date: Optional[date] = None, horizon_days: int = 3) -> List[Dict[str, Any]]:
        """Retourne les rappels dont l'échéance est entre aujourd'hui et J+horizon_days, et purge les anciens."""
        ref = ref_date or get_current_date()
        kept: List[Dict[str, Any]] = []
        due: List[Dict[str, Any]] = []

        for item in self._items:
            dl_str = item.get("deadline")
            if not dl_str:
                continue
            try:
                dl = date.fromisoformat(dl_str)
            except ValueError:
                continue

            # Purger si dépassé depuis plus de 2 jours
            if dl < ref - timedelta(days=2):
                continue

            kept.append(item)
            days_left = (dl - ref).days
            if days_left <= horizon_days:
                due.append({**item, "days_left": days_left})

        self._items = kept
        due.sort(key=lambda x: (x.get("days_left", 99), 0 if x.get("priority") == "high" else 1))
        return due


class EmailAnalyzer:
    """Analyse les emails avec Gemini 2.5 Flash (+ repli heuristique fiable)."""

    def __init__(self, api_key: Optional[str] = None):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY")
        self.client = None
        if self.api_key and self.api_key != "AIzaSyYourGeminiApiKeyHere":
            try:
                from google import genai
                self.client = genai.Client(api_key=self.api_key)
                logger.info("Client Google Gemini (Analyseur Emails) initialisé.")
            except Exception as e:
                logger.warning(f"Gemini indisponible pour EmailAnalyzer : {e}")

    def analyze(self, raw_email: RawEmail, ref_date: Optional[date] = None) -> EmailAnalysisResult:
        if _is_ignored_technical_email(raw_email):
            logger.info("Notification technique ignorée localement (non transmise à Gemini) : '%s'", raw_email.subject)
            return EmailAnalysisResult(
                is_relevant_to_mandate=False,
                summary_one_liner="Notification technique ignorée",
                events=[],
                action_items=[],
            )
        ref = ref_date or get_current_date()
        if self.client:
            try:
                return self._analyze_with_gemini(raw_email, ref)
            except Exception as e:
                logger.warning(f"Erreur Gemini sur email '{raw_email.subject}': {e}. Repli heuristique.")
        return self._analyze_heuristically(raw_email, ref)

    def _analyze_with_gemini(self, raw_email: RawEmail, ref_date: date) -> EmailAnalysisResult:
        from google.genai import types

        pdf_block = ""
        if raw_email.pdf_texts:
            parts = [f"--- PDF: {p['filename']} ---\n{p['text'][:2500]}" for p in raw_email.pdf_texts[:3]]
            pdf_block = "\n\nPIÈCES JOINTES PDF :\n" + "\n\n".join(parts)

        ics_block = ""
        if raw_email.ics_events:
            ics_lines = [
                f"- {ev.summary} | Début: {ev.start_iso} | Fin: {ev.end_iso} | All-day: {ev.all_day} | Lieu: {ev.location}"
                for ev in raw_email.ics_events
            ]
            ics_block = "\n\nINVITATIONS AGENDA (.ICS) DÉTECTÉES :\n" + "\n".join(ics_lines)

        prompt = f"""Analyse cet email reçu sur mj.dunieres@gmail.com :
EXPÉDITEUR : {raw_email.sender}
OBJET : {raw_email.subject}
DATE RÉCEPTION : {raw_email.received_at}

CORPS DU MESSAGE :
{raw_email.body_text[:4500]}{ics_block}{pdf_block}

Retourne le JSON structuré attendu."""

        last_exc: Optional[Exception] = None
        delays = (2, 5)
        for attempt in range(3):
            try:
                response = self.client.models.generate_content(
                    model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=_build_email_system_prompt(ref_date),
                        response_mime_type="application/json",
                        response_schema=EmailAnalysisResult,
                        temperature=0.1,
                    ),
                )
                data = json.loads(response.text)
                result = EmailAnalysisResult(**data)
                result.summary_one_liner = smart_truncate(normalize_text(result.summary_one_liner), 160)
                return result
            except Exception as e:
                last_exc = e
                if attempt < len(delays):
                    time.sleep(delays[attempt])

        raise last_exc if last_exc else RuntimeError("Échec Gemini EmailAnalyzer")

    def _analyze_heuristically(self, raw_email: RawEmail, ref_date: date) -> EmailAnalysisResult:
        full_text = f"{raw_email.subject}\n{raw_email.body_text}"
        for p in raw_email.pdf_texts:
            full_text += f"\n{p.get('text', '')}"
        low = full_text.lower()

        # Détection spam / newsletter commerciale basique
        if any(w in low for w in ["se désabonner", "unsubscribe", "offre promotionnelle", "code promo"]) and not any(
            w in low for w in ["dunières", "dunieres", "conseil", "mairie", "commune", "commission", "velay"]
        ):
            return EmailAnalysisResult(
                is_relevant_to_mandate=False,
                summary_one_liner=f"Newsletter/publicité ignorée ({raw_email.subject[:60]})",
                events=[],
                action_items=[],
            )

        events: List[EmailExtractedEvent] = []

        # 1. Exploiter directement les .ics joints s'ils existent
        for ics in raw_email.ics_events:
            s_date = ics.start_iso[:10]
            e_date = ics.end_iso[:10] if ics.end_iso else s_date
            s_time = None if ics.all_day or "T" not in ics.start_iso else ics.start_iso[11:16]
            e_time = None if ics.all_day or "T" not in ics.end_iso else ics.end_iso[11:16]

            cat = "Rendez-vous"
            s_low = f"{ics.summary} {ics.description}".lower()
            if "conseil communautaire" in s_low or "intercommunal" in s_low:
                cat = "Conseil Intercommunal"
            elif "conseil municipal" in s_low or "conseil communal" in s_low:
                cat = "Conseil Communal"
            elif "commission" in s_low:
                cat = "Commission"

            events.append(
                EmailExtractedEvent(
                    title=smart_truncate(ics.summary, 120),
                    description=smart_truncate(ics.description or raw_email.subject, 300),
                    category=cat,
                    location=ics.location or "Dunières",
                    start_date=s_date,
                    end_date=e_date if e_date != s_date else None,
                    start_time=s_time,
                    end_time=e_time,
                    suggested_private=True,
                )
            )

        # 2. Sinon recherche heuristique dans le texte
        if not events:
            d_start, d_end = parse_dates_from_string(full_text, default_year=ref_date.year, ref_date=ref_date)
            if d_start and any(
                kw in low
                for kw in ["réunion", "convocation", "conseil", "commission", "rendez-vous", "invitation", "assemblée"]
            ):
                timing = extract_time_range(full_text)
                cat = "Rendez-vous"
                priv = True
                if "conseil communautaire" in low or "haut pays du velay" in low:
                    cat = "Conseil Intercommunal"
                elif "conseil municipal" in low:
                    cat = "Conseil Communal"
                elif "commission" in low:
                    cat = "Commission"
                elif any(w in low for w in ["fête", "inauguration", "association", "loto", "concert"]):
                    cat = "Événement Associatif"
                    priv = False

                events.append(
                    EmailExtractedEvent(
                        title=smart_truncate(raw_email.subject, 120),
                        description=smart_truncate(raw_email.body_text or raw_email.subject, 280),
                        category=cat,
                        location="Dunières",
                        start_date=d_start.isoformat(),
                        end_date=d_end.isoformat() if d_end else None,
                        start_time=timing.get("start_time"),
                        end_time=timing.get("end_time"),
                        suggested_private=priv,
                    )
                )

        # 3. Détection simple d'actions
        action_items: List[ActionItem] = []
        action_match = re.search(
            r"([^.\n]{0,80}(?:merci de|veuillez|confirmer votre présence|répondre avant|retour attendu|à signer|relire)[^.\n]{0,100})",
            full_text,
            re.IGNORECASE,
        )
        if action_match:
            phrase = normalize_text(action_match.group(1))
            dl_d, _ = parse_dates_from_string(phrase, default_year=ref_date.year, ref_date=ref_date)
            action_items.append(
                ActionItem(
                    title=smart_truncate(phrase, 110),
                    deadline=dl_d.isoformat() if dl_d else None,
                    priority="high" if any(w in phrase.lower() for w in ["urgent", "avant le", "impératif"]) else "normal",
                )
            )

        summary = smart_truncate(f"{raw_email.subject} — {raw_email.sender.split('<')[0].strip()}", 155)
        return EmailAnalysisResult(
            is_relevant_to_mandate=True,
            summary_one_liner=summary,
            events=events,
            action_items=action_items,
        )
