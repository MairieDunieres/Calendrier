# Calendrier Unifié de Dunières (v2)

Application web progressive (PWA) centralisant la vie locale, les événements associatifs et culturels, les informations pratiques et l'agenda interne de la commune de **Dunières** et du **Haut Pays du Velay**.

- **Production** : https://mairiedunieres.github.io/Calendrier/
- **Accès modération** : https://mairiedunieres.github.io/Calendrier/#admin

## Fonctionnalités clés

- **3 niveaux d'accès (Supabase Auth + RLS)** :
  - **Tout public** : consultation des événements publics approuvés, proposition citoyenne, inscription/présence (RSVP RGPD).
  - **Conseil Municipal** (`conseil@dunieres.fr`) : accès en plus aux réunions internes et création directe.
  - **Administrateur** (`admin@admin.fr`) : modération des demandes (validation/rejet unitaire ou groupé), édition/suppression, paramètres.
- **Périmètre géographique en 1 clic** : vue centrée sur **Dunières** par défaut, avec bouton **« Tout le territoire »** pour inclure le Haut Pays du Velay.
- **Vue Mois lisible sur mobile et ordinateur** :
  - bandeau repliable **« En cours & sur plusieurs jours »** (replié par défaut sur téléphone, déplié sur ordinateur) pour éviter que les annonces multi-jours ne masquent les rendez-vous ponctuels ;
  - priorité de tri aux événements ponctuels avec horaire ;
  - semaines passées compressées/atténuées, aujourd'hui et prochains jours agrandis avec **titres complets** (1–2 événements) ou multi-lignes (3+) ;
  - badge ambre discret dans l'en-tête des journées concernées par des infos multi-jours et **barre d'en-tête cliquable dédiée** sur chaque case pour ouvrir la vue **Jour** (bandeau *« Journée »* sans troncature).
- **Vues multiples & filtres** : Mois, Semaine, Jour, Agenda, recherche plein texte, filtres par catégorie et visibilité (membres).
- **Abonnement calendrier (`.ics`)** : export/abonnement compatible Google Calendar, Apple Calendrier et Outlook (`public/calendar.ics`).
- **Collecte IA quotidienne automatique** : scraping Illiwap (Dunières & HPVC), agendas Calaméo, presse locale (*La Commère 43*, *Le Progrès*) et emails (`mj.dunieres@gmail.com`) analysés par **Gemini 3.5 Flash Lite**, dédoublonnés, avec briefing quotidien sur **Telegram** (et WhatsApp CallMeBot en option).

## Stack technique

- **Frontend** : React 19, Vite 8, Tailwind CSS 4, `date-fns`, `lucide-react`, `vite-plugin-pwa`
- **Backend / BDD / Auth** : Supabase (Postgres, Auth, Row Level Security)
- **Pipeline IA** : Python (`pipeline/`), Gemini 3.5 Flash Lite, Gmail IMAP, iCalendar (`.ics`), Telegram Bot API
- **CI/CD & Hébergement** : GitHub Actions (`ci.yml`, `deploy-pages.yml`, `daily-pipeline.yml`) et GitHub Pages (`gh-pages`)

## Développement local

Sur Windows PowerShell, utiliser **`npm.cmd`** si l'exécution de scripts (`npm.ps1`) est désactivée :

```powershell
# Installer les dépendances
npm.cmd install

# Lancer le serveur de développement
npm.cmd run dev

# Vérifier le lint ESLint
npm.cmd run lint

# Compiler la version de production (dist/ + PWA)
npm.cmd run build
```

Les variables d'environnement front nécessaires sont listées dans `.env.example` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

## Documentation du projet

- [GUIDE_INSTALLATION.md](GUIDE_INSTALLATION.md) — Configuration complète (Supabase, Gmail, Telegram, secrets GitHub, GitHub Pages, premier test).
- [ARCHITECTURE.md](ARCHITECTURE.md) — Architecture technique détaillée (frontend, règles UX calendrier, BDD/RLS, pipeline IA, CI/CD).
- [ROADMAP.md](ROADMAP.md) — Fonctionnalités livrées et prochaines améliorations envisagées.
- [AGENTS.md](AGENTS.md) — Règles permanentes de collaboration, de vérification et de mise à jour documentaire.
