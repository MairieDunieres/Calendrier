# Roadmap — Calendrier Unifié de Dunières (v2)

## Réalisé

### Socle v2 & Modération
- [x] Fusion du calendrier citoyen et du calendrier mairie en une seule PWA unifiée.
- [x] Gestion des 3 niveaux d'accès (**Tout public**, **Conseil Municipal**, **Admin**) avec politiques RLS Supabase durcies (`migration_v2.sql`, `rls_hardening_v2.sql`).
- [x] Module de présences / RSVP conforme RGPD (`event_attendees`).
- [x] Export et abonnement iCalendar (`.ics`) compatible téléphone/ordinateur.
- [x] Verrouillage `ai_locked` empêchant le pipeline IA d'écraser une modification humaine.

### Pipeline IA & Couverture territoriale
- [x] Collecte quotidienne automatique (Illiwap Dunières & HPVC, agendas Calaméo, *La Commère 43*, *Le Progrès*, Gmail `mj.dunieres@gmail.com`) via **Gemini 3.5 Flash Lite**.
- [x] Dédoublonnage / fusion automatique et liste noire `ai_ignored_events` pour les rejets admin.
- [x] Modération en masse dans `#admin` avec filtre `Dunières` / `Territoire` et boutons **Tout valider** / **Tout rejeter**.
- [x] Briefing quotidien **Telegram** (WhatsApp CallMeBot disponible en option).
- [x] Vue publique centrée sur **Dunières** par défaut avec bouton 1 clic **« Tout le territoire »**.

### Améliorations visibilité & lisibilité du calendrier (janvier 2027)
- [x] Isolation des événements multi-jours dans un bandeau repliable **« En cours & sur plusieurs jours »** (replié par défaut sur mobile, déplié sur ordinateur).
- [x] Priorité de tri inversée : ponctuels avec horaire → toute la journée (1 jour) → multi-jours.
- [x] Grille Mois unifiée (desktop & mobile) : semaines passées compressées/atténuées, aujourd'hui et prochains jours agrandis.
- [x] Horaires compacts (`15h`, `14h30`) et **titres affichés en entier** sans troncature pour les journées ayant 1–2 événements (multi-lignes à partir de 3).
- [x] **Badge ambre discret** dans l'en-tête des journées couvertes par des événements multi-jours (fermetures, marché annulé…).
- [x] **Barre d'en-tête dédiée cliquable** (et espace libre en bas de case) pour ouvrir facilement la vue **Jour**, où le bandeau *« Journée »* affiche les titres complets.

---

## À venir / Idées

- [ ] **Affinage du prompt du pipeline IA** :
  - éviter d'étaler une annulation ponctuelle (ex. marché hebdomadaire) sur toute une semaine au lieu du jour concerné ;
  - mieux distinguer ou filtrer les annonces purement informatives (vœux, offres d'emploi).
- [ ] **Filtre rapide « Infos & services »** : interrupteur en 1 clic (sur le modèle *Dunières / Tout le territoire*) pour masquer/afficher `Services & Déchets` et `Travaux & Voirie`.
- [ ] **Optimisation du bundle frontend** : code-splitting Vite (`rolldownOptions.output.codeSplitting`) pour faire passer le chunk JS principal sous les 500 kB.
