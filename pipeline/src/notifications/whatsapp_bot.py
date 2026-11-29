"""
Module de notification WhatsApp (CallMeBot) pour le briefing matinal de l'élu.
Gère l'envoi multi-parties automatique si le récapitulatif dépasse ~1300 caractères.
"""

import logging
import os
import time
import urllib.parse
from datetime import datetime
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

from src.utils.http_client import fetch_url_with_status

load_dotenv()
logger = logging.getLogger(__name__)

PARIS_TZ = ZoneInfo("Europe/Paris")
MAX_WHATSAPP_CHUNK = 1300


def split_whatsapp_message(message: str, max_len: int = MAX_WHATSAPP_CHUNK) -> List[str]:
    """Découpe proprement un message long par blocs de lignes sans couper une phrase."""
    if len(message) <= max_len:
        return [message]

    chunks: List[str] = []
    current_lines: List[str] = []
    current_len = 0

    for line in message.splitlines():
        line_len = len(line) + 1
        if current_lines and current_len + line_len > max_len - 12:
            chunks.append("\n".join(current_lines))
            current_lines = [line]
            current_len = line_len
        else:
            current_lines.append(line)
            current_len += line_len

    if current_lines:
        chunks.append("\n".join(current_lines))

    if len(chunks) > 1:
        total = len(chunks)
        chunks = [f"({i + 1}/{total})\n{chunk}" for i, chunk in enumerate(chunks)]
    return chunks


class WhatsAppNotifier:
    """Envoie le briefing quotidien complet à l'élu via CallMeBot."""

    def __init__(self, phone: Optional[str] = None, api_key: Optional[str] = None):
        self.phone = phone or os.getenv("CALLMEBOT_PHONE")
        self.api_key = api_key or os.getenv("CALLMEBOT_API_KEY")
        self.site_url = os.getenv("SITE_URL", "https://mairiedunieres.github.io/Calendrier/").rstrip("/") + "/"
        self.enabled = bool(self.phone and self.api_key and self.phone != "+33600000000")

    def build_daily_briefing(
        self,
        ref_date_str: str,
        web_report: Dict[str, Any],
        gmail_report: Dict[str, Any],
        email_summaries: List[Dict[str, str]],
        action_items: List[Dict[str, Any]],
        due_reminders: List[Dict[str, Any]],
        supabase_stats: Dict[str, Any],
        sources_health: Optional[Dict[str, Dict[str, Any]]] = None,
    ) -> str:
        now_hm = datetime.now(PARIS_TZ).strftime("%Hh%M")
        lines = [
            f"🏛️ *Briefing Dunières — {ref_date_str} ({now_hm})*",
            "",
        ]

        # 1. Actions de l'IA (Web & Gmail)
        web_added = web_report.get("added") or []
        web_updated = web_report.get("updated") or []
        gmail_added = gmail_report.get("added_pending") or []
        pending_count = supabase_stats.get("pending_count", 0)
        new_rsvps = supabase_stats.get("new_rsvps_24h", 0)

        lines.append("🤖 *Actions de l'IA :*")
        lines.append(f"• Web : +{len(web_added)} ajouté(s), {len(web_updated)} mis à jour")
        for t in web_added[:3]:
            lines.append(f"   ↳ {t}")
        lines.append(f"• Gmail : {len(gmail_added)} proposition(s) ajoutée(s) en attente")
        for t in gmail_added[:3]:
            lines.append(f"   ↳ {t}")
        if pending_count > 0:
            lines.append(f"• ⏳ Total à valider dans Admin : *{pending_count}*")
        if new_rsvps > 0:
            lines.append(f"• 👥 Nouvelles présences (24h) : *{new_rsvps}*")

        # 2. Programme du jour
        today_events = supabase_stats.get("today_events") or []
        lines.append("")
        lines.append("📅 *Au programme aujourd'hui :*")
        if not today_events:
            lines.append("• Rien à l'agenda aujourd'hui.")
        else:
            for ev in today_events[:6]:
                priv_tag = "🔒 " if ev.get("is_private") else ""
                if ev.get("all_day"):
                    time_tag = "[Journée] "
                else:
                    try:
                        st = datetime.fromisoformat(ev["start_time"].replace("Z", "+00:00")).astimezone(PARIS_TZ)
                        time_tag = f"[{st.strftime('%H:%M')}] "
                    except Exception:
                        time_tag = ""
                lines.append(f"• {priv_tag}{time_tag}{ev.get('title')}")

        # 3. Récap des mails reçus
        if email_summaries:
            lines.append("")
            lines.append(f"📧 *Mails reçus ({len(email_summaries)}) :*")
            for mail in email_summaries[:5]:
                sender_short = mail.get("sender", "").split("<")[0].strip()[:28]
                lines.append(f"• *{sender_short}* : {mail.get('summary')}")

        # 4. Choses précises à faire & Rappels
        if action_items or due_reminders:
            lines.append("")
            lines.append("✅ *À faire & Rappels :*")
            for act in action_items[:5]:
                dl = f" (échéance {act['deadline']})" if act.get("deadline") else ""
                prio = "🔴 " if act.get("priority") == "high" else ""
                lines.append(f"• {prio}{act.get('title')}{dl}")
            for rem in due_reminders[:4]:
                d_left = rem.get("days_left", 0)
                when = "AUJOURD'HUI" if d_left == 0 else ("DEMAIN" if d_left == 1 else f"dans {d_left}j")
                lines.append(f"• ⏰ RAPPEL ({when}) : {rem.get('title')}")

        # 5. Santé des sources si alerte
        if sources_health:
            unhealthy = [
                f"{info.get('name', sid)} ({info.get('status')})"
                for sid, info in sources_health.items()
                if isinstance(info, dict) and info.get("status") == "error"
            ]
            if unhealthy:
                lines.append("")
                lines.append("⚠️ *Sources en erreur :* " + ", ".join(unhealthy))

        lines.append("")
        lines.append(f"🔗 Admin : {self.site_url}#admin")
        return "\n".join(lines)

    def send_briefing(self, message: str) -> bool:
        if not self.enabled:
            logger.info("Notifications WhatsApp désactivées (CALLMEBOT_PHONE / CALLMEBOT_API_KEY manquants).")
            return False

        chunks = split_whatsapp_message(message)
        all_ok = True
        for idx, chunk in enumerate(chunks):
            ok = self._send_whatsapp(chunk)
            if not ok:
                all_ok = False
            if idx < len(chunks) - 1:
                time.sleep(2)
        return all_ok

    def _send_whatsapp(self, message: str) -> bool:
        encoded_msg = urllib.parse.quote(message)
        phone_clean = self.phone.replace("+", "").replace(" ", "").strip()
        url = (
            f"https://api.callmebot.com/whatsapp.php"
            f"?phone={phone_clean}&text={encoded_msg}&apikey={self.api_key}"
        )

        logger.info(f"Envoi WhatsApp CallMeBot vers {self.phone[:6]}***...")
        status, res = fetch_url_with_status(url, timeout=12)
        if status == 200 and res is not None:
            low = res.lower()
            if "error" not in low and "invalid" not in low:
                logger.info("Notification WhatsApp délivrée.")
                return True

        logger.warning(f"Réponse inattendue CallMeBot (HTTP {status}): {res}")
        return False
