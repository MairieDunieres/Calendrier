import json
import sys
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from src.ai.classifier import GeminiClassifier
from src.ai.schemas import ClassifiedEvent
from src.enrichment.calameo_resolver import CalameoResolver
from src.main import is_calameo_event_upcoming
from src.scrapers.base_scraper import RawPublication
from src.scrapers.commere43_scraper import Commere43Scraper
from src.storage.supabase_sync import SupabaseSync
from src.utils.ics_builder import build_ics_from_supabase_events, is_territory_event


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

    def test_calameo_resolve_download_enabled(self):
        pinwheel_payload = json.dumps({
            "status": "ok",
            "content": {
                "name": "Agenda Décembre 2026",
                "key": "261203115448-abc",
                "account": {"name": "Haut Pays du Velay tourisme"},
                "document": {"pages": 3},
                "url": {"poster": "//i.calameoassets.com/261203115448-abc/large.jpg"},
                "features": {
                    "download": {
                        "enabled": True,
                        "url": "https://www.calameo.com/download/001159770test",
                    }
                },
            },
        })
        resolver = CalameoResolver()
        with (
            patch("src.enrichment.calameo_resolver.fetch_url", side_effect=[pinwheel_payload, "", ""]),
            patch.object(resolver, "_extract_pdf_content", return_value=("[Page 1] Concert de Noël le 20 décembre 2026", None)),
        ):
            res = resolver.resolve("https://www.calameo.com/read/001159770test")

        self.assertIsNotNone(res)
        self.assertEqual(res["title"], "Agenda Décembre 2026")
        self.assertEqual(res["pages_count"], 3)
        self.assertIn("Concert de Noël", res["pdf_text"])
        self.assertEqual(
            res["page_image_urls"],
            [
                "https://i.calameoassets.com/261203115448-abc/p1.jpg",
                "https://i.calameoassets.com/261203115448-abc/p2.jpg",
                "https://i.calameoassets.com/261203115448-abc/p3.jpg",
            ],
        )

    def test_calameo_resolve_download_disabled(self):
        pinwheel_payload = json.dumps({
            "status": "ok",
            "content": {
                "name": "Agenda Sans Téléchargement",
                "key": "261203115448-xyz",
                "account": {"name": "HPVC"},
                "document": {"pages": 2},
                "url": {"poster": "//i.calameoassets.com/261203115448-xyz/large.jpg"},
                "features": {"download": {"enabled": False}},
            },
        })
        resolver = CalameoResolver()
        with patch("src.enrichment.calameo_resolver.fetch_url", side_effect=[pinwheel_payload, "", ""]):
            res = resolver.resolve("https://www.calameo.com/read/001159770xyz")

        self.assertIsNotNone(res)
        self.assertEqual(res["pdf_text"], "")
        self.assertIsNone(res["download_url"])
        self.assertEqual(
            res["page_image_urls"],
            [
                "https://i.calameoassets.com/261203115448-xyz/p1.jpg",
                "https://i.calameoassets.com/261203115448-xyz/p2.jpg",
            ],
        )

    def test_build_web_event_payload_calameo_override_pending(self):
        pub = RawPublication(
            id="iw1",
            source_id="illiwap_comcom",
            source_name="Illiwap Haut Pays du Velay Communauté",
            title="Agenda du mois",
            content="Voir Calaméo",
            url="https://station.illiwap.com/fr/public/haut-pays-du-velay-communaute",
            enrichment={"calameo": {"bkcode": "001159770test", "original_url": "https://www.calameo.com/read/001159770test"}},
        )
        ev = ClassifiedEvent(
            is_public_interest=True,
            title="Concert de Noël",
            summary="Concert à l'église de Dunières.",
            category="Événement Culturel",
            location="Église, Dunières",
            start_date="2026-12-20",
            start_time="17:00",
        )
        payload = SupabaseSync.build_web_event_payload(
            pub=pub,
            classified=ev,
            start_date_iso="2026-12-20",
            end_date_iso=None,
            timing={"start_time": "17:00", "end_time": None, "duration_minutes": None, "all_day": False, "slots": []},
            external_id_override="calameo_001159770test_abc123",
            force_status="pending",
        )
        self.assertEqual(payload["external_id"], "calameo_001159770test_abc123")
        self.assertEqual(payload["status"], "pending")

    def test_commere43_fetch_rss_priority_and_search_403_tolerant(self):
        rss_xml = """<?xml version="1.0" encoding="utf-8"?>
        <rss version="2.0"><channel>
          <item>
            <title>Dunières : marché de Noël</title>
            <link>https://www.lacommere43.fr/pays-de-montfaucon/item/12345-marche.html</link>
            <description>Un marché de Noël est organisé à Dunières.</description>
            <pubDate>Sat, 19 Dec 2026 10:00:00 +0100</pubDate>
          </item>
          <item>
            <title>Brioude : conférence</title>
            <link>https://www.lacommere43.fr/brioude/item/99999-conf.html</link>
            <description>Conférence hors territoire.</description>
            <pubDate>Sat, 19 Dec 2026 11:00:00 +0100</pubDate>
          </item>
        </channel></rss>"""
        scraper = Commere43Scraper(
            source_config={
                "id": "lacommere43",
                "nom": "La Commère 43",
                "feeds": ["https://www.lacommere43.fr/pays-de-montfaucon?format=feed&type=rss"],
                "search_url": "https://www.lacommere43.fr/index.php?option=com_search&searchword=Duni%C3%A8res&ordering=newest",
            },
            territory_keywords=["Dunières", "Haut Pays du Velay"],
        )

        def fake_fetch(url, timeout=15, headers=None):
            if "format=feed" in url:
                return rss_xml
            if "com_search" in url:
                return None  # simule un 403
            return None

        with patch("src.scrapers.commere43_scraper.fetch_url", side_effect=fake_fetch):
            pubs = scraper.fetch()

        self.assertEqual(len(pubs), 1)
        self.assertIn("Dunières", pubs[0].title)
        self.assertEqual(pubs[0].id, "lacommere43_12345")

    def test_calameo_upcoming_filter(self):
        ref = date(2026, 12, 20)
        max_allowed = date(2027, 12, 20)

        # Événement passé
        self.assertFalse(is_calameo_event_upcoming(date(2026, 12, 19), None, ref, max_allowed))
        # Événement du jour
        self.assertTrue(is_calameo_event_upcoming(date(2026, 12, 20), None, ref, max_allowed))
        # Événement multi-jours commencé hier mais se terminant aujourd'hui ou demain
        self.assertTrue(is_calameo_event_upcoming(date(2026, 12, 19), date(2026, 12, 20), ref, max_allowed))
        self.assertTrue(is_calameo_event_upcoming(date(2026, 12, 19), date(2026, 12, 21), ref, max_allowed))
        # Événement futur dans l'horizon
        self.assertTrue(is_calameo_event_upcoming(date(2027, 1, 10), None, ref, max_allowed))
        # Événement au-delà de max_allowed
        self.assertFalse(is_calameo_event_upcoming(date(2027, 12, 21), None, ref, max_allowed))

    def test_territory_detection_and_ics_default_dunieres_only(self):
        ev_dunieres = {
            "id": "e1",
            "title": "Concert de Noël",
            "location": "Église, Dunières",
            "category": "Événement Culturel",
            "status": "approved",
            "is_private": False,
            "start_time": "2026-12-20T17:00:00+01:00",
            "end_time": "2026-12-20T19:00:00+01:00",
        }
        ev_raucoules = {
            "id": "e2",
            "title": "Collecte de don du sang",
            "location": "Salle polyvalente, Raucoules",
            "category": "Services & Déchets",
            "status": "approved",
            "is_private": False,
            "start_time": "2026-12-21T14:30:00+01:00",
            "end_time": "2026-12-21T18:00:00+01:00",
        }
        ev_montfaucon = {
            "id": "e3",
            "title": "Marché solidaire",
            "location": "Montfaucon-en-Velay",
            "category": "Événement Associatif",
            "status": "approved",
            "is_private": False,
            "start_time": "2026-12-22T09:00:00+01:00",
            "end_time": "2026-12-22T12:00:00+01:00",
        }
        ev_riotord = {
            "id": "e4",
            "title": "Marché de Noël de Riotord",
            "location": "Salle des fêtes, Riotord",
            "category": "Événement Associatif",
            "status": "approved",
            "is_private": False,
            "start_time": "2026-12-23T14:00:00+01:00",
            "end_time": "2026-12-23T17:00:00+01:00",
        }
        ev_conseil = {
            "id": "e5",
            "title": "Conseil Communautaire",
            "location": "Saint-Bonnet-le-Froid",
            "category": "Conseil Intercommunal",
            "status": "approved",
            "is_private": False,
            "start_time": "2026-12-21T19:00:00+01:00",
            "end_time": "2026-12-21T21:00:00+01:00",
        }

        self.assertFalse(is_territory_event(ev_dunieres))
        self.assertTrue(is_territory_event(ev_raucoules))
        self.assertTrue(is_territory_event(ev_montfaucon))
        self.assertTrue(is_territory_event(ev_riotord))
        self.assertFalse(is_territory_event(ev_conseil))

        ics_default = build_ics_from_supabase_events(
            [ev_dunieres, ev_raucoules, ev_montfaucon, ev_riotord, ev_conseil]
        )
        self.assertIn("Concert de Noël", ics_default)
        self.assertIn("Conseil Communautaire", ics_default)
        self.assertNotIn("Collecte de don du sang", ics_default)
        self.assertNotIn("Marché solidaire", ics_default)
        self.assertNotIn("Marché de Noël de Riotord", ics_default)

        ics_all = build_ics_from_supabase_events(
            [ev_dunieres, ev_raucoules, ev_montfaucon, ev_riotord, ev_conseil],
            include_territory=True,
        )
        self.assertIn("Collecte de don du sang", ics_all)
        self.assertIn("Marché solidaire", ics_all)
        self.assertIn("Marché de Noël de Riotord", ics_all)


if __name__ == "__main__":
    unittest.main()
