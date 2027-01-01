# Architecture — Calendrier Unifié de Dunières (v2)

Ce document décrit les 4 briques du projet et les conventions techniques/UX qui les relient.

## Vue d'ensemble

```text
Sources Web (Illiwap, Calaméo, Presse) + Gmail (mj.dunieres@gmail.com)
                          │
                          ▼
            Pipeline Python IA (daily-pipeline.yml)
      Gemini 3.5 Flash Lite + dédoublonnage + .ics
                          │
                          ▼
        Supabase (Postgres + Auth + RLS à 3 rôles)
                          │
                          ▼
     Frontend PWA React 19 / Vite 8 (GitHub Pages)
```

---

## 1. Frontend PWA (`src/`)

- **Vues principales** :
  - `src/components/PublicView.jsx` : vue publique et membre (filtre les événements approuvés selon le rôle, résout le deep-link `?event=<id>`, bouton `+` pour proposer/créer).
  - `src/components/admin/AdminView.jsx` : espace d'administration `#admin` (modération des `pending` avec filtre `Dunières` / `Territoire` et actions groupées, onglets calendrier / demandes / paramètres).
  - `src/components/admin/SettingsPanel.jsx` : gestion des lieux et paramètres (membres du Conseil Municipal, etc.).
- **Composant calendrier** :
  - `src/components/calendar/CalendarComponent.jsx` : vues Mois, Semaine, Jour, Agenda, barre d'outils (navigation date, périmètre Dunières / Tout le territoire, recherche, visibilité, catégories), bandeau multi-jours, modale d'abonnement `.ics`.
- **Événements & RSVP** :
  - `src/components/events/EventFormModal.jsx` : création/édition avec récurrence, détection `all_day`, visibilité interne (`is_private`), option `allow_rsvp`, verrouillage `ai_locked` lors d'une modification humaine d'un événement IA.
  - `src/components/events/EventDetailModal.jsx` & `src/components/events/RsvpSection.jsx` : fiche détaillée et gestion des présences.
- **Contextes, hooks & utilitaires** :
  - `src/contexts/AuthContext.jsx` : session et rôles (`public`, `council`, `admin`).
  - `src/contexts/EventsContext.jsx` / `src/hooks/useEvents.js` : chargement CRUD Supabase et tri.
  - `src/contexts/ToastContext.jsx`, `src/hooks/useAttendees.js`, `src/hooks/useSettings.js`.
  - `src/lib/constants.js` : configuration des catégories, couleurs, `getEventScope` / `isTerritoryEvent`.
  - `src/lib/calendarExport.js` : export et URL d'abonnement `.ics`.

---

## 2. Règles UX de la vue Mois (`CalendarComponent.jsx`)

1. **Séparation des événements multi-jours et ponctuels** :
   - `getEventDaySpan(event)` calcule le nombre de jours couverts (en ajustant les fins à `00:00:00` pour qu'un événement 20h–00h reste ponctuel).
   - Un seul `useMemo` produit :
     - `singleDayEventsByDate` : événements d'un seul jour affichés dans les cases de la vue Mois ;
     - `multiDayEventsByDate` : événements multi-jours indexés par jour (sert à afficher le badge ambre discret dans l'en-tête de chaque journée concernée) ;
     - `multiDayEvents` : liste dédupliquée alimentant le bandeau repliable ;
     - `eventsByDate` : tous les événements (vues Semaine et Jour).
2. **Bandeau repliable « En cours & sur plusieurs jours »** :
   - Replié par défaut sur mobile (`window.innerWidth < 640`) pour limiter le bruit visuel ; déplié par défaut sur ordinateur.
   - Affiche en priorité les événements actifs ou à venir, puis les passés (atténués), avec pagination `+X autre(s)` / `Réduire` au-delà de 3 éléments.
3. **Priorité de tri (`compareDayEvents`)** :
   1. Événements ponctuels avec horaire (`!all_day && !isMultiDay`) ;
   2. Événements « toute la journée » d'un seul jour (`all_day && !isMultiDay`) ;
   3. Événements multi-jours (`isMultiDay`) en dernier.
4. **Hiérarchie temporelle et lisibilité** :
   - **Grille unifiée desktop + mobile** (tout reste visible d'un coup d'œil sans clic obligatoire).
   - **Semaines entièrement passées** : compressées (`flex-none`, `min-h-[34px] sm:min-h-[48px]`), fond grisé, max 2 micro-étiquettes atténuées.
   - **Jours passés de la semaine en cours** : atténués (`opacity-65`, max 3 événements tronqués).
   - **Aujourd'hui & futur** : agrandis (`flex-1`, `min-h-[125px] sm:min-h-[145px]`), horaires compacts (`15h`, `14h30`), **titres complets sans troncature** quand la case contient 1–2 événements (`break-words`), et `line-clamp-4 sm:line-clamp-3` à partir de 3 événements.
   - **Zone cliquable dédiée sur chaque case** : barre d'en-tête séparée (`min-h-[26px] sm:min-h-[30px]`) + marge de respiration cliquable en bas (`pb-4 sm:pb-5`) permettant d'ouvrir facilement la vue **Jour** même sur une journée très remplie.
   - **Badge ambre discret** (`CalendarRange` + compteur) dans l'en-tête des journées contenant des infos multi-jours (fermetures, marché annulé…).
   - **Vue Jour** : les titres du bandeau *« Journée »* ne sont pas tronqués (`whitespace-normal break-words`).

---

## 3. Base de données & Sécurité (`supabase/`)

- Scripts SQL :
  - `supabase/migration_v2.sql` : migration non destructive.
  - `supabase/rls_hardening_v2.sql` : durcissement et optimisation des politiques RLS.
- Tables principales :
  - `events` : événements (publics, internes `is_private`, statut `pending` / `approved`, `source_type`, `ai_locked`, `ai_metadata`).
  - `event_attendees` : participations / RSVP RGPD.
  - `ai_ignored_events` : liste noire des événements IA rejetés par l'admin afin d'éviter leur réimportation.
  - `settings` : paramètres globaux (lieux prédéfinis, membres du conseil).
- Rôles : `public` (lecture des `approved` publics + soumission en `pending`), `council` (lecture/création sur tous les `approved`, y compris internes), `admin` (tous droits + modération).

---

## 4. Pipeline IA Python (`pipeline/`)

- **Configuration** : `pipeline/config/sources.json` (Illiwap Mairie de Dunières, Illiwap HPVC, flux RSS *La Commère 43*, *Le Progrès - Haute-Loire*, support Calaméo & Google Drive) et `pipeline/config/manual_events.json`.
- **Modules (`pipeline/src/`)** :
  - Collecte multi-sources + lecture Gmail (`mj.dunieres@gmail.com`).
  - Classification et structuration (`ai/classifier.py`, `ai/email_analyzer.py`, `ai/schemas.py`) via **Gemini 3.5 Flash Lite**.
  - Stockage Supabase et dédoublonnage / respect de `ai_locked` et `ai_ignored_events`.
  - Génération de `public/calendar.ics` (centré sur Dunières par défaut) via `utils/ics_builder.py`.
  - Notification / briefing quotidien Telegram (WhatsApp CallMeBot optionnel).
- **Tests** : `pipeline/tests/` (`test_classifier_and_ics.py`, `test_gmail_and_email_ai.py`, `test_supabase_and_whatsapp.py`).

---

## 5. CI/CD (`.github/workflows/`)

- `ci.yml` : vérifications automatiques (lint / tests / build).
- `deploy-pages.yml` : compilation Vite + PWA et publication sur la branche `gh-pages` à chaque push sur `main` (ignore `GUIDE_INSTALLATION.md` et `supabase/**`).
- `daily-pipeline.yml` : exécution quotidienne du pipeline Python IA (matin autour de 07h23–07h30 heure de Paris) et mise à jour de `public/calendar.ics`.
