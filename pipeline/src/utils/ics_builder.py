"""
Générateur du flux global iCalendar (public/calendar.ics) conforme RFC 5545.
"""

import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

PARIS_TZ = ZoneInfo("Europe/Paris")

INTERNAL_CATEGORIES = {
    "Conseil Communal",
    "Conseil Intercommunal",
    "Commission",
    "Rendez-vous",
}

NEIGHBOR_COMMUNE_TOKENS = (
    "montfaucon",
    "riotord",
    "raucoules",
    "saint-bonnet",
    "st-bonnet",
    "saint bonnet",
    "st bonnet",
    "saint-romain",
    "st-romain",
    "saint romain",
    "st romain",
    "montregard",
    "saint-julien",
    "st-julien",
    "saint julien",
    "st julien",
    "tence",
    "lapte",
    "grazac",
    "yssingeaux",
    "brioude",
    "le puy",
    "monistrol",
    "sainte-sigolene",
    "les villettes",
)


def _normalize_scope_text(value: Any) -> str:
    text = str(value or "").lower()
    normalized = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in normalized if unicodedata.category(ch) != "Mn")


def is_territory_event(ev: Dict[str, Any]) -> bool:
    """Retourne True si l'événement public concerne une commune voisine hors Dunières."""
    if not ev:
        return False
    ai_meta = ev.get("ai_metadata") or {}
    if isinstance(ai_meta, dict):
        if ai_meta.get("scope") == "dunieres":
            return False
        if ai_meta.get("scope") == "territory":
            return True
    if ev.get("is_private") or ev.get("category") in INTERNAL_CATEGORIES:
        return False

    loc = _normalize_scope_text(ev.get("location"))
    if "dunieres" in loc:
        return False
    if any(token in loc for token in NEIGHBOR_COMMUNE_TOKENS):
        return True

    title = _normalize_scope_text(ev.get("title"))
    if "dunieres" in title:
        return False
    if any(token in title for token in NEIGHBOR_COMMUNE_TOKENS):
        return True

    return False


def _escape_ics_text(value: str) -> str:
    if not value:
        return ""
    return (
        str(value)
        .replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\n", "\\n")
    )


def _fold_ics_line(line: str) -> str:
    encoded = line.encode("utf-8")
    if len(encoded) <= 75:
        return line

    chunks: List[str] = []
    current = ""
    current_bytes = 0
    for ch in line:
        ch_bytes = len(ch.encode("utf-8"))
        if current_bytes + ch_bytes > 75:
            chunks.append(current)
            current = " " + ch
            current_bytes = 1 + ch_bytes
        else:
            current += ch
            current_bytes += ch_bytes
    if current:
        chunks.append(current)
    return "\r\n".join(chunks)


def build_ics_from_supabase_events(events: List[Dict[str, Any]], include_territory: bool = False) -> str:
    dtstamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Commune de Dunieres//Calendrier Unifie//FR",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Calendrier Dunières",
        "X-WR-TIMEZONE:Europe/Paris",
    ]

    for ev in events:
        if ev.get("is_private") or ev.get("status") != "approved":
            continue
        if not include_territory and is_territory_event(ev):
            continue
        start_raw = ev.get("start_time")
        end_raw = ev.get("end_time") or start_raw
        if not start_raw:
            continue

        try:
            start_dt = datetime.fromisoformat(start_raw.replace("Z", "+00:00"))
            end_dt = datetime.fromisoformat(end_raw.replace("Z", "+00:00"))
        except ValueError:
            continue

        if start_dt.tzinfo is None:
            start_dt = start_dt.replace(tzinfo=PARIS_TZ)
        else:
            start_dt = start_dt.astimezone(PARIS_TZ)

        if end_dt.tzinfo is None:
            end_dt = end_dt.replace(tzinfo=PARIS_TZ)
        else:
            end_dt = end_dt.astimezone(PARIS_TZ)

        uid = f"{ev.get('id', 'evt')}@calendrier.dunieres.fr"
        summary = _escape_ics_text(ev.get("title") or "Événement Dunières")
        desc_parts = [ev.get("description") or ""]
        if ev.get("price"):
            desc_parts.append(f"Tarif : {ev['price']}")
        if ev.get("source_url"):
            desc_parts.append(f"Source : {ev['source_url']}")
        description = _escape_ics_text("\n\n".join(p for p in desc_parts if p))
        location = _escape_ics_text(ev.get("location") or "Dunières")
        category = _escape_ics_text(ev.get("category") or "")

        lines.extend(["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{dtstamp}"])

        if ev.get("all_day"):
            from datetime import timedelta
            end_excl = end_dt.date() + timedelta(days=1)
            lines.append(f"DTSTART;VALUE=DATE:{start_dt.date().strftime('%Y%m%d')}")
            lines.append(f"DTEND;VALUE=DATE:{end_excl.strftime('%Y%m%d')}")
        else:
            lines.append(f"DTSTART:{start_dt.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}")
            lines.append(f"DTEND:{end_dt.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}")

        lines.append(f"SUMMARY:{summary}")
        if description:
            lines.append(f"DESCRIPTION:{description}")
        if location:
            lines.append(f"LOCATION:{location}")
        if category:
            lines.append(f"CATEGORIES:{category}")
        if ev.get("source_url"):
            lines.append(f"URL:{ev['source_url']}")
        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")
    folded = [_fold_ics_line(ln) for ln in lines]
    return "\r\n".join(folded) + "\r\n"


def write_ics_file(events: List[Dict[str, Any]], output_path: Path) -> None:
    content = build_ics_from_supabase_events(events)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8", newline="") as f:
        f.write(content)
