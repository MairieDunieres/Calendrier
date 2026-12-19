import sys
import tempfile
import unittest
from datetime import date
from email.message import EmailMessage
from pathlib import Path

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from src.ai.email_analyzer import EmailAnalyzer, ReminderManager
from src.ai.schemas import ActionItem
from src.scrapers.gmail_scraper import parse_email_message, parse_ics_bytes


class TestGmailAndEmailAnalyzer(unittest.TestCase):
    def test_parse_ics_bytes(self):
        ics_raw = (
            "BEGIN:VCALENDAR\r\n"
            "BEGIN:VEVENT\r\n"
            "UID:abc-123\r\n"
            "SUMMARY:Commission Finances\r\n"
            "DTSTART:20261218T183000Z\r\n"
            "DTEND:20261218T203000Z\r\n"
            "LOCATION:Mairie de Dunières\r\n"
            "DESCRIPTION:Préparation budget 2027\r\n"
            "END:VEVENT\r\n"
            "END:VCALENDAR\r\n"
        ).encode("utf-8")

        events = parse_ics_bytes(ics_raw)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0].summary, "Commission Finances")
        self.assertEqual(events[0].location, "Mairie de Dunières")
        self.assertFalse(events[0].all_day)

    def test_parse_email_with_ics_and_heuristic_analysis(self):
        msg = EmailMessage()
        msg["Subject"] = "Convocation Commission Urbanisme"
        msg["From"] = "Secrétariat Mairie <mairie@dunieres.fr>"
        msg["Date"] = "Sat, 28 Nov 2026 09:00:00 +0100"
        msg["Message-ID"] = "<msg-001@dunieres.fr>"
        msg.set_content(
            "Bonjour Maxime,\nMerci de confirmer votre présence avant le 12 décembre 2026.\nCordialement."
        )
        ics_payload = (
            "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u1\r\n"
            "SUMMARY:Commission Urbanisme\r\n"
            "DTSTART:20261215T180000\r\nDTEND:20261215T200000\r\n"
            "LOCATION:Salle du Conseil\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        ).encode("utf-8")
        msg.add_attachment(ics_payload, maintype="text", subtype="calendar", filename="invite.ics")

        raw_email = parse_email_message(msg)
        self.assertEqual(len(raw_email.ics_events), 1)

        analyzer = EmailAnalyzer(api_key="")
        res = analyzer.analyze(raw_email, ref_date=date(2026, 12, 1))
        self.assertTrue(res.is_relevant_to_mandate)
        self.assertEqual(len(res.events), 1)
        self.assertEqual(res.events[0].category, "Commission")
        self.assertTrue(res.events[0].suggested_private)
        self.assertGreaterEqual(len(res.action_items), 1)
        self.assertEqual(res.action_items[0].deadline, "2026-12-12")

    def test_reminder_manager_due_and_purge(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            r_path = Path(tmpdir) / "reminders.json"
            rm = ReminderManager(reminders_path=r_path)
            msg = EmailMessage()
            msg["Subject"] = "Dossier subvention"
            msg["From"] = "DGS <dgs@dunieres.fr>"
            msg["Message-ID"] = "<rem-1@dunieres.fr>"
            msg.set_content("Test")
            raw_email = parse_email_message(msg)

            rm.register_actions(
                raw_email,
                [
                    ActionItem(title="Signer dossier", deadline="2026-12-03", priority="high"),
                    ActionItem(title="Tâche lointaine", deadline="2026-12-25", priority="normal"),
                ],
                ref_date=date(2026, 12, 1),
            )
            rm.save()

            due = rm.get_due_reminders(ref_date=date(2026, 12, 1), horizon_days=3)
            self.assertEqual(len(due), 1)
            self.assertEqual(due[0]["title"], "Signer dossier")
            self.assertEqual(due[0]["days_left"], 2)

    def test_technical_security_emails_are_filtered_locally(self):
        samples = [
            ("Google <no-reply@accounts.google.com>", "Alerte de sécurité"),
            ("GitHub <noreply@github.com>", "[GitHub] A first-party GitHub OAuth application has been added"),
            ("Supabase <noreply@mail.app.supabase.io>", "A new app has been authorized in your organization"),
        ]
        analyzer = EmailAnalyzer(api_key="")
        for sender, subject in samples:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = sender
            msg["Message-ID"] = f"<{abs(hash(subject))}@test.local>"
            msg.set_content("Notification automatique")
            raw_email = parse_email_message(msg)
            res = analyzer.analyze(raw_email, ref_date=date(2026, 12, 20))
            self.assertFalse(res.is_relevant_to_mandate)
            self.assertEqual(res.events, [])
            self.assertEqual(res.action_items, [])


if __name__ == "__main__":
    unittest.main()
