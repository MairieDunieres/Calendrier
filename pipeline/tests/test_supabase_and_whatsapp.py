import sys
import unittest
from email.message import EmailMessage
from pathlib import Path
from unittest.mock import MagicMock, patch

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from src.ai.schemas import ClassifiedEvent, EmailExtractedEvent
from src.notifications.telegram_bot import TelegramNotifier
from src.notifications.whatsapp_bot import WhatsAppNotifier, split_whatsapp_message
from src.scrapers.base_scraper import RawPublication
from src.scrapers.gmail_scraper import parse_email_message
from src.storage.supabase_sync import SupabaseSync, are_events_duplicates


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

    def test_duplicate_detection_and_merge(self):
        self.assertTrue(
            are_events_duplicates(
                {
                    "title": "Conseil Communautaire",
                    "start_time": "2026-12-21T19:00:00+01:00",
                    "category": "Conseil Intercommunal",
                },
                {
                    "title": "Conseil Intercommunal de Haut Pays du Velay Communauté",
                    "start_time": "2026-12-21T19:00:00+01:00",
                    "category": "Conseil Intercommunal",
                },
            )
        )
        self.assertTrue(
            are_events_duplicates(
                {
                    "title": "Offre d'emploi : Agent d'accueil et d'entretien à la piscine intercommunale",
                    "start_time": "2026-12-31T23:00:00+00:00",
                    "category": "Services & Déchets",
                },
                {
                    "title": "Haut Pays du Velay Communauté - Offres d'emploi",
                    "start_time": "2027-01-01T05:30:00+00:00",
                    "category": "Services & Déchets",
                },
            )
        )
        self.assertTrue(
            are_events_duplicates(
                {
                    "title": "Animations et festivités de décembre sur le Haut Pays du Velay",
                    "start_time": "2026-11-30T23:00:00+00:00",
                    "category": "Événement Culturel",
                },
                {
                    "title": "Calendrier des fêtes de décembre 2026",
                    "start_time": "2026-11-30T23:00:00+00:00",
                    "category": "Événement Culturel",
                },
            )
        )
        self.assertFalse(
            are_events_duplicates(
                {
                    "title": "Commission Enfance",
                    "start_time": "2026-11-30T18:00:00+01:00",
                    "category": "Commission",
                },
                {
                    "title": "Calendrier des fêtes de décembre 2026",
                    "start_time": "2026-11-30T23:00:00+00:00",
                    "category": "Événement Culturel",
                },
            )
        )
        self.assertFalse(
            are_events_duplicates(
                {
                    "title": "Conseil municipal",
                    "start_time": "2026-12-14T19:00:00+01:00",
                    "category": "Conseil Communal",
                },
                {
                    "title": "Conseil municipal",
                    "start_time": "2027-02-16T19:00:00+01:00",
                    "category": "Conseil Communal",
                },
            )
        )

        sync = SupabaseSync(supabase_url="https://demo.supabase.co", service_role_key="secret")
        existing_manual = {
            "id": "manual-1",
            "title": "Conseil Communautaire",
            "description": "",
            "location": "Salle HPVC",
            "start_time": "2026-12-21T19:00:00+01:00",
            "category": "Conseil Intercommunal",
            "source_url": None,
            "ai_locked": False,
        }
        incoming_web = {
            "external_id": "web_hpvc_123",
            "title": "Conseil Intercommunal de Haut Pays du Velay Communauté",
            "description": "Ordre du jour publié sur Illiwap",
            "location": "Autre lieu",
            "start_time": "2026-12-21T19:00:00+01:00",
            "category": "Conseil Intercommunal",
            "source_url": "https://station.illiwap.com/test",
        }
        with (
            patch.object(sync, "fetch_ignored_external_ids", return_value=set()),
            patch.object(sync, "fetch_existing_ai_events", return_value={}),
            patch.object(sync, "fetch_all_events_for_dedup", return_value=[existing_manual]),
            patch.object(sync, "_patch", return_value=existing_manual) as mock_patch,
            patch.object(sync, "_insert") as mock_insert,
        ):
            report = sync.sync_web_events([incoming_web])

        mock_insert.assert_not_called()
        mock_patch.assert_called_once_with(
            "events",
            {"id": "manual-1"},
            {
                "description": "Ordre du jour publié sur Illiwap",
                "source_url": "https://station.illiwap.com/test",
            },
        )
        self.assertEqual(len(report["merged"]), 1)

    def test_web_event_official_vs_press_status(self):
        classified = ClassifiedEvent(
            is_public_interest=True,
            title="Concert de Noël",
            summary="Un concert à la salle polyvalente.",
            category="Événement Culturel",
        )
        illiwap_pub = RawPublication(
            id="p1",
            source_id="illiwap_dunieres",
            source_name="Illiwap Mairie de Dunières",
            title="Concert de Noël",
            content="...",
            url="https://station.illiwap.com/p1",
        )
        press_pub = RawPublication(
            id="p2",
            source_id="lacommere43",
            source_name="La Commère 43",
            title="Concert de Noël",
            content="...",
            url="https://www.lacommere43.fr/p2",
        )
        timing = {"all_day": False, "start_time": "20:00", "end_time": "22:00"}

        official_payload = SupabaseSync.build_web_event_payload(
            illiwap_pub, classified, "2026-12-20", None, timing
        )
        press_payload = SupabaseSync.build_web_event_payload(
            press_pub, classified, "2026-12-20", None, timing
        )
        self.assertEqual(official_payload["status"], "approved")
        self.assertEqual(press_payload["status"], "pending")


if __name__ == "__main__":
    unittest.main()
