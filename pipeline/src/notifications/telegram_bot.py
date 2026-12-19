"""
Module de notification Telegram (Bot API) pour le briefing matinal de l'élu.
Gère l'envoi multi-parties automatique si le récapitulatif dépasse ~3800 caractères.
"""

import logging
import os
import time
from typing import Optional

import requests
from dotenv import load_dotenv

from src.notifications.whatsapp_bot import split_whatsapp_message

load_dotenv()
logger = logging.getLogger(__name__)

MAX_TELEGRAM_CHUNK = 3800


class TelegramNotifier:
    """Envoie le briefing quotidien complet à l'élu via Telegram Bot API."""

    def __init__(self, bot_token: Optional[str] = None, chat_id: Optional[str] = None):
        self.bot_token = (os.getenv("TELEGRAM_BOT_TOKEN") if bot_token is None else bot_token) or ""
        self.chat_id = (os.getenv("TELEGRAM_CHAT_ID") if chat_id is None else chat_id) or ""
        self.bot_token = self.bot_token.strip()
        self.chat_id = self.chat_id.strip()
        self.enabled = bool(self.bot_token and self.chat_id)

    def send_briefing(self, message: str) -> bool:
        if not self.enabled:
            logger.info("Notifications Telegram désactivées (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID manquants).")
            return False

        chunks = split_whatsapp_message(message, max_len=MAX_TELEGRAM_CHUNK)
        all_ok = True
        for idx, chunk in enumerate(chunks):
            ok = self._send_telegram(chunk)
            if not ok:
                all_ok = False
            if idx < len(chunks) - 1:
                time.sleep(1)
        return all_ok

    def _send_telegram(self, message: str) -> bool:
        url = f"https://api.telegram.org/bot{self.bot_token}/sendMessage"
        payload = {
            "chat_id": self.chat_id,
            "text": message,
            "disable_web_page_preview": True,
        }

        logger.info("Envoi du briefing Telegram vers chat_id=%s...", self.chat_id)
        try:
            resp = requests.post(url, json=payload, timeout=12)
        except requests.RequestException as exc:
            logger.warning("Erreur réseau lors de l'envoi Telegram : %s", exc.__class__.__name__)
            return False

        if resp.status_code == 200:
            try:
                data = resp.json()
            except ValueError:
                data = {}
            if data.get("ok") is True:
                logger.info("Notification Telegram délivrée.")
                return True

        err_desc = "aucun détail"
        try:
            err_body = resp.json()
            if isinstance(err_body, dict) and err_body.get("description"):
                err_desc = str(err_body["description"])
        except ValueError:
            pass
        logger.warning("Réponse inattendue Telegram (HTTP %s) : %s", resp.status_code, err_desc)
        return False
