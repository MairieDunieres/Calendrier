import sys
import unittest
from email.message import EmailMessage
from pathlib import Path
from unittest.mock import MagicMock, patch

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from src.ai.schemas import EmailExtractedEvent
from src.notifications.telegram_bot import TelegramNotifier
from src.notifications.whatsapp_bot import WhatsAppNotifier, split_whatsapp_message
from src.scrapers.gmail_scraper import parse_email_message
from src.storage.supabase_sync import SupabaseSync


class TestSupabaseSyncAndWhatsApp(unittest.TestCase):
    def test_sync_web_events_respects_locked_and_ignored(self):
        sync = SupabaseSync(supabase_url="https://demo.supabase.co", service_role_key="secret")

        payloads = [
            {"external_id": "web_ignored", "title": "Ignoré"},
            {"external_id": "web_locked", "title": "Verrouillé"},
            {"external_id": "web_existing", "title": "Existant"},
            {"external_id": "web_new", "title": "Nouveau"},
        ]

        with (
            patch.object(sync, "fetch_ignored_external_ids", return_value={"web_ignored"}),
            patch.object(
                sync,
                "fetch_existing_ai_events",
                return_value={
                    "web_locked": {"id": "id-1", "ai_locked": True},
                    "web_existing": {"id": "id-2", "ai_locked": False},
                },
            ),
            patch.object(sync, "_patch", return_value={"id": "id-2"}) as mock_patch,
            patch.object(sync, "_insert", return_value={"id": "id-3"}) as mock_insert,
        ):
            report = sync.sync_web_events(payloads)

        self.assertEqual(report["skipped_ignored"], 1)
        self.assertEqual(report["skipped_locked"], 1)
        self.assertEqual(report["updated"], ["Existant"])
        self.assertEqual(report["added"], ["Nouveau"])
        mock_patch.assert_called_once()
        mock_insert.assert_called_once()

    def test_gmail_event_payload_is_pending(self):
        msg = EmailMessage()
        msg["Subject"] = "Réunion"
        msg["From"] = "Test <a@b.fr>"
        msg["Message-ID"] = "<id-99@b.fr>"
        msg.set_content("Corps")
        raw_email = parse_email_message(msg)

        ext = EmailExtractedEvent(
            title="Réunion Budget",
            description="Point budget",
            category="Commission",
            location="Mairie",
            start_date="2026-12-10",
            start_time="18:30",
            end_time="20:00",
            suggested_private=True,
        )
        payload = SupabaseSync.build_gmail_event_payload(raw_email, ext, 0)
        self.assertEqual(payload["status"], "pending")
        self.assertTrue(payload["is_private"])
        self.assertEqual(payload["source_type"], "gmail_ai")
        self.assertEqual(payload["created_by_role"], "ai")

    def test_whatsapp_briefing_and_chunking(self):
        notifier = WhatsAppNotifier(phone="+33612345678", api_key="key")
        msg = notifier.build_daily_briefing(
            ref_date_str="2026-12-01",
            web_report={"added": ["Marché de Noël"], "updated": []},
            gmail_report={"added_pending": ["Commission Finances"]},
            email_summaries=[{"sender": "Mairie <m@d.fr>", "subject": "Convoc", "summary": "Convocation vendredi"}],
            action_items=[{"title": "Confirmer présence", "deadline": "2026-12-03", "priority": "high"}],
            due_reminders=[{"title": "Signer arrêté", "days_left": 0}],
            supabase_stats={
                "pending_count": 2,
                "new_rsvps_24h": 5,
                "today_events": [
                    {
                        "title": "Bureau Municipal",
                        "is_private": True,
                        "all_day": False,
                        "start_time": "2026-12-01T18:30:00+01:00",
                    }
                ],
            },
        )
        self.assertIn("Marché de Noël", msg)
        self.assertIn("Commission Finances", msg)
        self.assertIn("Confirmer présence", msg)
        self.assertIn("RAPPEL (AUJOURD'HUI)", msg)
        self.assertIn("🔒 [18:30] Bureau Municipal", msg)
        self.assertIn("#admin", msg)

        long_msg = "\n".join([f"Ligne numéro {i} avec beaucoup de texte informatif" for i in range(60)])
        chunks = split_whatsapp_message(long_msg, max_len=500)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(chunks[0].startswith("(1/"))

    def test_telegram_notifier_disabled_and_send(self):
        disabled = TelegramNotifier(bot_token="", chat_id="")
        with patch("src.notifications.telegram_bot.requests.post") as mock_post:
            self.assertFalse(disabled.send_briefing("hello"))
            mock_post.assert_not_called()

        notifier = TelegramNotifier(bot_token="123:ABC", chat_id="99999")

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.json.return_value = {"ok": True}
        with patch("src.notifications.telegram_bot.requests.post", return_value=ok_resp) as mock_post:
            self.assertTrue(notifier.send_briefing("Test briefing"))
            mock_post.assert_called_once_with(
                "https://api.telegram.org/bot123:ABC/sendMessage",
                json={
                    "chat_id": "99999",
                    "text": "Test briefing",
                    "disable_web_page_preview": True,
                },
                timeout=12,
            )

        err_resp = MagicMock()
        err_resp.status_code = 400
        err_resp.json.return_value = {"ok": False}
        with patch("src.notifications.telegram_bot.requests.post", return_value=err_resp):
            self.assertFalse(notifier.send_briefing("Test briefing"))


if __name__ == "__main__":
    unittest.main()
