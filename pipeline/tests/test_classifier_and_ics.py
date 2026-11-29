import sys
import unittest
from datetime import date
from pathlib import Path

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from src.ai.classifier import GeminiClassifier
from src.scrapers.base_scraper import RawPublication
from src.utils.ics_builder import build_ics_from_supabase_events


class TestUnifiedClassifierAndIcs(unittest.TestCase):
    def setUp(self):
        self.clf = GeminiClassifier(api_key="")

    def test_conseil_communal_category(self):
        pub = RawPublication(
            id="p1",
            source_id="illiwap_dunieres",
            source_name="Illiwap Mairie de Dunières",
            title="Conseil municipal du 15 décembre 2026",
            content="Le conseil municipal se réunira en séance publique à la Mairie de Dunières à 19h30.",
            url="https://station.illiwap.com/fr/public/43087",
        )
        res = self.clf.classify(pub, ref_date=date(2026, 12, 1))
        self.assertTrue(res.is_public_interest)
        self.assertEqual(res.category, "Conseil Communal")
        self.assertEqual(res.start_date, "2026-12-15")
        self.assertEqual(res.start_time, "19:30")

    def test_travaux_voirie_category(self):
        pub = RawPublication(
            id="p2",
            source_id="illiwap_dunieres",
            source_name="Illiwap Mairie de Dunières",
            title="Arrêté de circulation : travaux rue du Stade",
            content="Route barrée du 10 au 12 décembre 2026 pour travaux d'enrobé à Dunières.",
            url="https://station.illiwap.com/fr/public/43087",
        )
        res = self.clf.classify(pub, ref_date=date(2026, 12, 1))
        self.assertTrue(res.is_public_interest)
        self.assertEqual(res.category, "Travaux & Voirie")
        self.assertEqual(res.importance, "high")

    def test_fait_divers_rejected(self):
        pub = RawPublication(
            id="p3",
            source_id="lacommere43",
            source_name="La Commère 43",
            title="Cambriolage cette nuit à Dunières",
            content="Un vol avec effraction a été commis dans une habitation.",
            url="https://www.lacommere43.fr/test",
        )
        res = self.clf.classify(pub, ref_date=date(2026, 12, 1))
        self.assertFalse(res.is_public_interest)
        self.assertEqual(res.category, "Non retenu")

    def test_ics_excludes_private_and_pending(self):
        events = [
            {
                "id": "e1",
                "title": "Fête de Noël",
                "description": "Marché et animations",
                "location": "Place de l'Église, Dunières",
                "start_time": "2026-12-20T10:00:00+01:00",
                "end_time": "2026-12-20T18:00:00+01:00",
                "all_day": False,
                "is_private": False,
                "status": "approved",
                "category": "Événement Associatif",
            },
            {
                "id": "e2",
                "title": "Réunion Interne Secret",
                "start_time": "2026-12-21T19:00:00+01:00",
                "end_time": "2026-12-21T21:00:00+01:00",
                "is_private": True,
                "status": "approved",
            },
            {
                "id": "e3",
                "title": "Proposition en attente",
                "start_time": "2026-12-22T14:00:00+01:00",
                "end_time": "2026-12-22T16:00:00+01:00",
                "is_private": False,
                "status": "pending",
            },
        ]
        ics = build_ics_from_supabase_events(events)
        self.assertIn("SUMMARY:Fête de Noël", ics)
        self.assertNotIn("Réunion Interne Secret", ics)
        self.assertNotIn("Proposition en attente", ics)


if __name__ == "__main__":
    unittest.main()
