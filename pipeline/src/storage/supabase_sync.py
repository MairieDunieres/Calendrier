"""
Synchronisation bidirectionnelle sécurisée entre le pipeline IA et Supabase
(via clé service_role stockée uniquement dans GitHub Secrets / .env).
"""

import logging
import os
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set
from zoneinfo import ZoneInfo

import requests

from src.ai.schemas import ClassifiedEvent, EmailExtractedEvent
from src.scrapers.base_scraper import RawPublication
from src.scrapers.gmail_scraper import RawEmail

logger = logging.getLogger(__name__)

PARIS_TZ = ZoneInfo("Europe/Paris")
NON_PARTICIPATIVE_CATEGORIES = {
    "Travaux & Voirie",
    "Alertes & Météo",
    "Services & Déchets",
}


def _to_paris_iso(date_str: str, time_str: Optional[str], is_end: bool = False) -> str:
    d = date.fromisoformat(date_str)
    if time_str:
        hh, mm = [int(x) for x in time_str.split(":")]
        dt = datetime(d.year, d.month, d.day, hh, mm, 0, tzinfo=PARIS_TZ)
    else:
        dt = datetime(d.year, d.month, d.day, 23 if is_end else 0, 59 if is_end else 0, 0, tzinfo=PARIS_TZ)
    return dt.isoformat()


class SupabaseSync:
    """Client REST Supabase (service_role) avec protection anti-écrasement & liste noire."""

    def __init__(
        self,
        supabase_url: Optional[str] = None,
        service_role_key: Optional[str] = None,
        timeout: int = 15,
    ):
        self.url = (supabase_url or os.getenv("SUPABASE_URL") or "").rstrip("/")
        self.key = (service_role_key or os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
        self.timeout = timeout
        self.enabled = bool(self.url and self.key and "votre-projet" not in self.url)

        self.headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    def _get(self, table: str, params: Dict[str, str]) -> List[Dict[str, Any]]:
        if not self.enabled:
            return []
        resp = requests.get(
            f"{self.url}/rest/v1/{table}",
            headers=self.headers,
            params=params,
            timeout=self.timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, list) else []

    def _insert(self, table: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if not self.enabled:
            return None
        resp = requests.post(
            f"{self.url}/rest/v1/{table}",
            headers=self.headers,
            json=payload,
            timeout=self.timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        return data[0] if isinstance(data, list) and data else None

    def _patch(self, table: str, eq_filters: Dict[str, str], payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if not self.enabled:
            return None
        params = {k: f"eq.{v}" for k, v in eq_filters.items()}
        resp = requests.patch(
            f"{self.url}/rest/v1/{table}",
            headers=self.headers,
            params=params,
            json=payload,
            timeout=self.timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        return data[0] if isinstance(data, list) and data else None

    def fetch_ignored_external_ids(self) -> Set[str]:
        try:
            rows = self._get("ai_ignored_events", {"select": "external_id"})
            return {r["external_id"] for r in rows if r.get("external_id")}
        except Exception as e:
            logger.warning(f"Impossible de lire ai_ignored_events : {e}")
            return set()

    def fetch_existing_ai_events(self) -> Dict[str, Dict[str, Any]]:
        try:
            rows = self._get(
                "events",
                {
                    "select": "id,external_id,title,ai_locked,status,is_private,source_type",
                    "external_id": "not.is.null",
                },
            )
            return {r["external_id"]: r for r in rows if r.get("external_id")}
        except Exception as e:
            logger.warning(f"Impossible de lire les événements IA existants : {e}")
            return {}

    @staticmethod
    def build_web_event_payload(
        pub: RawPublication,
        classified: ClassifiedEvent,
        start_date_iso: str,
        end_date_iso: Optional[str],
        timing: Dict[str, Any],
    ) -> Dict[str, Any]:
        all_day = bool(timing.get("all_day", True))
        s_time = timing.get("start_time")
        e_time = timing.get("end_time")
        if s_time and not e_time:
            sh, sm = [int(x) for x in s_time.split(":")]
            dur = timing.get("duration_minutes") or 120
            tot = min(23 * 60 + 55, sh * 60 + sm + int(dur))
            e_time = f"{tot // 60:02d}:{tot % 60:02d}"

        end_d = end_date_iso or start_date_iso
        start_iso = _to_paris_iso(start_date_iso, None if all_day else s_time, is_end=False)
        end_iso = _to_paris_iso(end_d, None if all_day else e_time, is_end=True if all_day else False)

        attachment_type = list(pub.enrichment.keys())[0] if pub.enrichment else None
        attachment_url = None
        if pub.enrichment:
            att = pub.enrichment.get("calameo") or pub.enrichment.get("pdf") or {}
            if isinstance(att, dict):
                attachment_url = att.get("viewer_url") or att.get("url") or att.get("source_url")

        allow_rsvp = classified.category not in NON_PARTICIPATIVE_CATEGORIES
        additional_slots = [
            f"{s['start_time']}-{s['end_time']}"
            for s in (timing.get("slots") or [])[1:]
            if s.get("start_time") and s.get("end_time")
        ]

        return {
            "external_id": f"web_{pub.id}",
            "title": classified.title,
            "description": classified.summary,
            "location": classified.location,
            "start_time": start_iso,
            "end_time": end_iso,
            "all_day": all_day,
            "category": classified.category,
            "status": "approved",
            "is_private": False,
            "created_by_role": "ai",
            "source_type": "web_ai",
            "source_name": pub.source_name,
            "source_url": pub.url,
            "image_url": pub.image_url,
            "price": classified.price,
            "attachment_url": attachment_url,
            "attachment_type": attachment_type,
            "allow_rsvp": allow_rsvp,
            "ai_metadata": {
                "badge": classified.badge,
                "importance": classified.importance,
                "content_type": classified.content_type,
                "additional_slots": additional_slots,
            },
        }

    @staticmethod
    def build_gmail_event_payload(
        raw_email: RawEmail,
        extracted: EmailExtractedEvent,
        index: int,
    ) -> Dict[str, Any]:
        all_day = not bool(extracted.start_time)
        s_time = extracted.start_time
        e_time = extracted.end_time
        if s_time and not e_time:
            sh, sm = [int(x) for x in s_time.split(":")]
            tot = min(23 * 60 + 55, sh * 60 + sm + 90)
            e_time = f"{tot // 60:02d}:{tot % 60:02d}"

        end_d = extracted.end_date or extracted.start_date
        start_iso = _to_paris_iso(extracted.start_date, None if all_day else s_time, is_end=False)
        end_iso = _to_paris_iso(end_d, None if all_day else e_time, is_end=True if all_day else False)

        allow_rsvp = extracted.category not in NON_PARTICIPATIVE_CATEGORIES
        return {
            "external_id": f"gmail_{raw_email.id}_{index}",
            "title": extracted.title,
            "description": extracted.description,
            "location": extracted.location,
            "start_time": start_iso,
            "end_time": end_iso,
            "all_day": all_day,
            "category": extracted.category,
            "status": "pending",
            "is_private": bool(extracted.suggested_private),
            "created_by_role": "ai",
            "source_type": "gmail_ai",
            "source_name": "Gmail IA",
            "price": extracted.price,
            "allow_rsvp": allow_rsvp,
            "ai_metadata": {
                "mail_from": raw_email.sender,
                "mail_subject": raw_email.subject,
                "suggested_private": bool(extracted.suggested_private),
            },
        }

    def sync_web_events(self, payloads: List[Dict[str, Any]]) -> Dict[str, Any]:
        report = {"added": [], "updated": [], "skipped_locked": 0, "skipped_ignored": 0}
        if not self.enabled:
            logger.info(f"Supabase désactivé (mode simulation) : {len(payloads)} événement(s) web prêt(s).")
            return report

        ignored_ids = self.fetch_ignored_external_ids()
        existing_map = self.fetch_existing_ai_events()

        for payload in payloads:
            ext_id = payload["external_id"]
            if ext_id in ignored_ids:
                report["skipped_ignored"] += 1
                continue

            existing = existing_map.get(ext_id)
            if existing:
                if existing.get("ai_locked"):
                    report["skipped_locked"] += 1
                    continue
                try:
                    self._patch("events", {"id": existing["id"]}, payload)
                    report["updated"].append(payload["title"])
                except Exception as e:
                    logger.warning(f"Échec mise à jour événement web '{payload['title']}': {e}")
            else:
                try:
                    self._insert("events", payload)
                    report["added"].append(payload["title"])
                except Exception as e:
                    logger.warning(f"Échec insertion événement web '{payload['title']}': {e}")

        return report

    def sync_gmail_events(self, payloads: List[Dict[str, Any]]) -> Dict[str, Any]:
        report = {"added_pending": [], "skipped_existing": 0, "skipped_ignored": 0}
        if not self.enabled:
            logger.info(f"Supabase désactivé (mode simulation) : {len(payloads)} événement(s) Gmail prêt(s).")
            return report

        ignored_ids = self.fetch_ignored_external_ids()
        existing_map = self.fetch_existing_ai_events()

        for payload in payloads:
            ext_id = payload["external_id"]
            if ext_id in ignored_ids:
                report["skipped_ignored"] += 1
                continue
            if ext_id in existing_map:
                report["skipped_existing"] += 1
                continue
            try:
                self._insert("events", payload)
                report["added_pending"].append(payload["title"])
            except Exception as e:
                logger.warning(f"Échec insertion événement Gmail '{payload['title']}': {e}")

        return report

    def fetch_public_events_for_ics(self, past_days: int = 30, future_days: int = 365) -> List[Dict[str, Any]]:
        if not self.enabled:
            return []
        now = datetime.now(PARIS_TZ)
        min_dt = (now - timedelta(days=past_days)).isoformat()
        max_dt = (now + timedelta(days=future_days)).isoformat()
        try:
            return self._get(
                "events",
                {
                    "select": "*",
                    "status": "eq.approved",
                    "is_private": "eq.false",
                    "end_time": f"gte.{min_dt}",
                    "start_time": f"lte.{max_dt}",
                    "order": "start_time.asc",
                },
            )
        except Exception as e:
            logger.warning(f"Erreur récupération événements publics pour .ics : {e}")
            return []

    def fetch_daily_briefing_stats(self, ref_date: date) -> Dict[str, Any]:
        stats: Dict[str, Any] = {
            "today_events": [],
            "pending_count": 0,
            "new_rsvps_24h": 0,
        }
        if not self.enabled:
            return stats

        day_start = datetime(ref_date.year, ref_date.month, ref_date.day, 0, 0, 0, tzinfo=PARIS_TZ).isoformat()
        day_end = datetime(ref_date.year, ref_date.month, ref_date.day, 23, 59, 59, tzinfo=PARIS_TZ).isoformat()
        since_24h = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()

        try:
            stats["today_events"] = self._get(
                "events",
                {
                    "select": "id,title,start_time,end_time,all_day,is_private,category,location",
                    "status": "eq.approved",
                    "start_time": f"lte.{day_end}",
                    "end_time": f"gte.{day_start}",
                    "order": "start_time.asc",
                },
            )
        except Exception as e:
            logger.warning(f"Erreur lecture événements du jour : {e}")

        try:
            pending_rows = self._get("events", {"select": "id", "status": "eq.pending"})
            stats["pending_count"] = len(pending_rows)
        except Exception as e:
            logger.warning(f"Erreur lecture demandes en attente : {e}")

        try:
            rsvp_rows = self._get(
                "event_attendees",
                {"select": "id", "created_at": f"gte.{since_24h}"},
            )
            stats["new_rsvps_24h"] = len(rsvp_rows)
        except Exception as e:
            logger.warning(f"Erreur lecture nouvelles inscriptions 24h : {e}")

        return stats
