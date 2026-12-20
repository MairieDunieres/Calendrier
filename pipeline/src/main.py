"""
Orchestrateur quotidien du Calendrier Unifié de Dunières :
1. Collecte multi-sources Web (Illiwap, La Commère 43, Le Progrès) + enrichissement Calaméo/PDF
2. Classification IA Gemini -> synchronisation Supabase (approved, horizon large J-30 à J+365)
3. Scan Gmail IMAP (mj.dunieres@gmail.com) + PDF + .ics -> analyse Gemini -> pending dans Supabase
4. Régénération du flux public/calendar.ics depuis Supabase
5. Envoi du briefing matinal WhatsApp (actions IA, programme, mails, tâches & rappels)
"""

import hashlib
import json
import logging
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = PIPELINE_ROOT.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from dotenv import load_dotenv

load_dotenv(PROJECT_ROOT / ".env")
load_dotenv(PIPELINE_ROOT / ".env")

from src.ai.classifier import GeminiClassifier
from src.ai.email_analyzer import EmailAnalyzer, ReminderManager
from src.enrichment.recursive_manager import RecursiveEnrichmentManager
from src.notifications.telegram_bot import TelegramNotifier
from src.notifications.whatsapp_bot import WhatsAppNotifier
from src.scrapers.base_scraper import RawPublication
from src.scrapers.commere43_scraper import Commere43Scraper
from src.scrapers.gmail_scraper import GmailScraper
from src.scrapers.illiwap_scraper import IlliwapScraper
from src.scrapers.leprogres_scraper import LeProgresScraper
from src.storage.supabase_sync import SupabaseSync
from src.utils.date_helpers import extract_time_range, get_current_date, parse_dates_from_string
from src.utils.ics_builder import write_ics_file
from src.utils.text_helpers import normalize_text

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("UnifiedPipeline")


def is_calameo_event_upcoming(
    d_start: date,
    d_end: Optional[date],
    ref_date: date,
    max_allowed: date,
) -> bool:
    """Pour les agendas Calaméo, ignore tout événement déjà terminé avant aujourd'hui."""
    effective_end = d_end or d_start
    return effective_end >= ref_date and d_start <= max_allowed


def run_pipeline() -> bool:
    logger.info("=================================================================")
    logger.info("DÉMARRAGE PIPELINE UNIFIÉ — DUNIÈRES (WEB + GMAIL + SUPABASE + WA)")
    logger.info("=================================================================")

    ref_date = get_current_date()
    config_file = PIPELINE_ROOT / "config" / "sources.json"
    with open(config_file, "r", encoding="utf-8") as f:
        config = json.load(f)

    keywords = config.get("territoire_keywords", ["Dunières", "Haut Pays du Velay"])
    enrichment_rules = config.get("enrichment_rules", {})
    default_timeout = int(enrichment_rules.get("request_timeout_seconds", 15))
    max_pdf_mb = int(enrichment_rules.get("max_pdf_size_mb", 10))
    max_calameo_pdf_mb = int(enrichment_rules.get("max_calameo_pdf_size_mb", 45))

    horizon = config.get("horizon", {})
    past_days = int(horizon.get("past_days", 30))
    future_days = int(horizon.get("future_days", 365))
    min_allowed = ref_date - timedelta(days=past_days)
    max_allowed = ref_date + timedelta(days=future_days)

    # 1. Collecte Web
    all_raw_pubs: List[RawPublication] = []
    sources_health: Dict[str, Dict[str, Any]] = {}

    for source in config.get("sources", []):
        if not source.get("enabled", True):
            continue
        source_cfg = dict(source)
        source_cfg.setdefault("timeout", default_timeout)
        s_id = source_cfg.get("id", "unknown")
        s_type = source_cfg.get("type")
        s_name = source_cfg.get("nom", s_id)

        try:
            if s_type == "illiwap":
                pubs = IlliwapScraper(source_cfg).fetch()
            elif s_type == "commere43":
                pubs = Commere43Scraper(source_cfg, keywords).fetch()
            elif s_type == "leprogres":
                pubs = LeProgresScraper(source_cfg, keywords).fetch()
            else:
                continue

            all_raw_pubs.extend(pubs)
            sources_health[s_id] = {
                "name": s_name,
                "status": "ok" if pubs else "empty",
                "fetched": len(pubs),
            }
        except Exception as e:
            logger.error(f"Erreur collecte source {s_name}: {e}")
            sources_health[s_id] = {"name": s_name, "status": "error", "fetched": 0}

    enrichment_manager = RecursiveEnrichmentManager(
        max_pdf_size_mb=max_pdf_mb,
        max_calameo_pdf_size_mb=max_calameo_pdf_mb,
        timeout=default_timeout,
    )
    unique_pubs = enrichment_manager.deduplicate(all_raw_pubs)
    enriched_pubs = enrichment_manager.enrich_publications(unique_pubs)

    # 2. Classification Web IA (sans limite J-7/J+7)
    classifier = GeminiClassifier()
    supabase_sync = SupabaseSync()
    web_payloads: List[Dict[str, Any]] = []

    for pub in enriched_pubs:
        if "calameo" in pub.enrichment:
            cal_events = classifier.extract_calameo_events(pub, ref_date=ref_date)
            if cal_events:
                bkcode = pub.enrichment["calameo"].get("bkcode") or pub.id
                for ev in cal_events:
                    d_start = None
                    d_end = None
                    if ev.start_date:
                        try:
                            d_start = date.fromisoformat(ev.start_date)
                        except ValueError:
                            pass
                    if ev.end_date:
                        try:
                            d_end = date.fromisoformat(ev.end_date)
                        except ValueError:
                            pass
                    if not d_start:
                        continue
                    if d_end and d_end < d_start:
                        d_end = None
                    if d_end and (d_end - d_start).days > 7:
                        d_end = None
                    if not is_calameo_event_upcoming(d_start, d_end, ref_date, max_allowed):
                        continue
                    timing = {
                        "start_time": ev.start_time,
                        "end_time": ev.end_time,
                        "duration_minutes": None,
                        "all_day": ev.start_time is None,
                        "slots": [],
                    }
                    ext_hash = hashlib.sha1(f"{d_start.isoformat()}|{ev.title.lower()}".encode("utf-8")).hexdigest()[:10]
                    ext_id = f"calameo_{bkcode}_{ext_hash}"
                    web_payloads.append(
                        supabase_sync.build_web_event_payload(
                            pub=pub,
                            classified=ev,
                            start_date_iso=d_start.isoformat(),
                            end_date_iso=d_end.isoformat() if d_end else None,
                            timing=timing,
                            external_id_override=ext_id,
                            force_status="pending",
                        )
                    )
                continue

        classified = classifier.classify(pub, ref_date=ref_date)
        if not classified.is_public_interest:
            continue

        d_start = None
        d_end = None
        if classified.start_date:
            try:
                d_start = date.fromisoformat(classified.start_date)
            except ValueError:
                pass
        if classified.end_date:
            try:
                d_end = date.fromisoformat(classified.end_date)
            except ValueError:
                pass

        if not d_start:
            d_start, d_end_fb = parse_dates_from_string(
                f"{pub.title}\n{pub.published_at or ''}",
                default_year=ref_date.year,
                ref_date=ref_date,
            )
            if not d_end and d_end_fb:
                d_end = d_end_fb

        if not d_start:
            continue
        if d_end and d_end < d_start:
            d_end = None
        if d_end and (d_end - d_start).days > 7:
            d_end = None

        effective_end = d_end or d_start
        if effective_end < min_allowed or d_start > max_allowed:
            continue

        fb_timing = extract_time_range(f"{normalize_text(pub.title)}\n{normalize_text(pub.content)}")
        timing = {
            "start_time": classified.start_time or fb_timing.get("start_time"),
            "end_time": classified.end_time or fb_timing.get("end_time"),
            "duration_minutes": fb_timing.get("duration_minutes"),
            "all_day": (classified.start_time or fb_timing.get("start_time")) is None,
            "slots": fb_timing.get("slots") or [],
        }
        web_payloads.append(
            supabase_sync.build_web_event_payload(
                pub=pub,
                classified=classified,
                start_date_iso=d_start.isoformat(),
                end_date_iso=d_end.isoformat() if d_end else None,
                timing=timing,
            )
        )

    classifier.save_cache()
    web_report = supabase_sync.sync_web_events(web_payloads)

    # 3. Scan Gmail IMAP & Analyse IA
    gmail_scraper = GmailScraper()
    email_analyzer = EmailAnalyzer()
    reminder_manager = ReminderManager()

    raw_emails = gmail_scraper.fetch_recent_emails()
    gmail_payloads: List[Dict[str, Any]] = []
    email_summaries: List[Dict[str, str]] = []
    today_actions: List[Dict[str, Any]] = []
    processed_ids = set()

    for raw_email in raw_emails:
        processed_ids.add(raw_email.id)
        analysis = email_analyzer.analyze(raw_email, ref_date=ref_date)
        if not analysis.is_relevant_to_mandate:
            continue

        email_summaries.append({
            "sender": raw_email.sender,
            "subject": raw_email.subject,
            "summary": analysis.summary_one_liner,
        })

        for idx, ev in enumerate(analysis.events):
            gmail_payloads.append(
                supabase_sync.build_gmail_event_payload(raw_email, ev, idx)
            )

        for act in analysis.action_items:
            today_actions.append(act.model_dump())
        reminder_manager.register_actions(raw_email, analysis.action_items, ref_date=ref_date)

    gmail_scraper.save_processed(processed_ids)
    due_reminders = reminder_manager.get_due_reminders(ref_date=ref_date, horizon_days=3)
    reminder_manager.save()

    gmail_report = supabase_sync.sync_gmail_events(gmail_payloads)

    # 4. Génération de public/calendar.ics depuis Supabase
    if supabase_sync.enabled:
        public_events = supabase_sync.fetch_public_events_for_ics(past_days=30, future_days=365)
        ics_path = PROJECT_ROOT / "public" / "calendar.ics"
        write_ics_file(public_events, ics_path)
        logger.info(f"Flux iCalendar généré : {ics_path} ({len(public_events)} événements publics).")

    # 5. Briefing WhatsApp quotidien
    supabase_stats = supabase_sync.fetch_daily_briefing_stats(ref_date)
    notifier = WhatsAppNotifier()
    briefing_msg = notifier.build_daily_briefing(
        ref_date_str=ref_date.isoformat(),
        web_report=web_report,
        gmail_report=gmail_report,
        email_summaries=email_summaries,
        action_items=today_actions,
        due_reminders=due_reminders,
        supabase_stats=supabase_stats,
        sources_health=sources_health,
    )
    logger.info("Aperçu du briefing quotidien :\n" + briefing_msg)
    notifier.send_briefing(briefing_msg)
    telegram_notifier = TelegramNotifier()
    telegram_notifier.send_briefing(briefing_msg)

    logger.info("=================================================================")
    logger.info("PIPELINE QUOTIDIEN TERMINÉ AVEC SUCCÈS")
    logger.info("=================================================================")
    return True


if __name__ == "__main__":
    ok = run_pipeline()
    sys.exit(0 if ok else 1)
