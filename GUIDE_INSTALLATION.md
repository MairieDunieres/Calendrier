# Guide d'installation — Calendrier Unifié de Dunières (v2)

Ce guide décrit la configuration complète (à réaliser une seule fois) pour activer :
1. Les 3 niveaux d'accès (**Tout public**, **Conseil Municipal**, **Admin**),
2. Les inscriptions / présences sur les événements (RSVP RGPD),
3. L'import automatique Web + lecture de `mj.dunieres@gmail.com` par l'IA (**Gemini 3.5 Flash Lite**), avec **dédoublonnage / fusion automatique** sur la même journée, bornage des événements multi-jours, extraction multi-événements des agendas **Calaméo** (tous les événements publics à venir du Haut Pays du Velay hors offres commerciales privées, envoyés en validation **Admin**), et flux presse locale (*La Commère 43*, *Le Progrès*) également soumis à validation **Admin**. La vue publique affiche **Dunières par défaut** avec un bouton 1 clic **« Tout le territoire »**,
4. Le briefing quotidien **Telegram** à **07h30** *(WhatsApp CallMeBot reste disponible en option)*,
5. L'accès rapide à la modération via `#admin` (ouverture automatique de la fenêtre de connexion Admin si déconnecté).

---

## Étape 1 — Mettre à jour la base Supabase (sans rien effacer)

1. Ouvrez votre projet sur [Supabase](https://supabase.com/dashboard).
2. Allez dans **SQL Editor** → **New query**.
3. Copiez-collez l'intégralité du fichier [`supabase/migration_v2.sql`](supabase/migration_v2.sql) et cliquez sur **Run**.
   - Ce script est **non-destructif** : tous vos événements et lieux existants sont conservés.
   - Il ajoute la table des présences (`event_attendees`), la liste noire IA (`ai_ignored_events`), et les règles de sécurité (RLS) à 3 niveaux.
   - *(Recommandé)* Exécutez ensuite [`supabase/rls_hardening_v2.sql`](supabase/rls_hardening_v2.sql) pour renforcer les politiques RLS et optimiser leurs performances.

---

## Étape 2 — Créer le compte « Conseil Municipal » dans Supabase

Votre compte Administrateur (`admin@admin.fr`) existe déjà. Il suffit d'ajouter le compte partagé pour les élus :

1. Dans Supabase, allez dans **Authentication** → **Users** → **Add user** → **Create new user**.
2. Saisissez exactement :
   - **Email** : `conseil@dunieres.fr`
   - **Password** : choisissez le mot de passe partagé pour le Conseil Municipal (différent de votre mot de passe Admin !).
   - Cochez **Auto Confirm User** et cliquez sur **Create user**.
3. *(Conseil)* Une fois connecté en Admin sur le site, allez dans l'onglet **Paramètres** pour pré-remplir la liste des **Membres du Conseil Municipal** (ex : `Maxime J.`, `Marie D.`...) afin que chaque élu puisse indiquer sa présence en 1 clic.

---

## Étape 3 — Récupérer les clés Supabase pour GitHub

1. Dans Supabase : **Project Settings** (icône engrenage) → **API Keys** *(onglet Legacy `anon, service_role API keys` si besoin)*.
2. Notez ces 3 valeurs :
   - **Project URL** (`https://xxxx.supabase.co`)
   - **anon / public key**
   - **service_role key** *(secrète, utilisée uniquement par le robot Python sur GitHub Actions)*

---

## Étape 4 — Activer le Mot de passe d'application Gmail (`mj.dunieres@gmail.com`)

Pour que l'IA lise vos nouveaux mails sans exposer votre vrai mot de passe Google :

1. Connectez-vous au compte Google `mj.dunieres@gmail.com` et ouvrez [myaccount.google.com/security](https://myaccount.google.com/security).
2. Vérifiez que la **Validation en deux étapes** est activée.
3. Recherchez **« Mots de passe des applications »** (App Passwords) — ou allez sur [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
4. Créez un mot de passe nommé `Calendrier Dunieres IA`.
5. Google vous affiche un code à 16 lettres (ex: `abcd efgh ijkl mnop`). Conservez-le pour l'étape 6.

---

## Étape 5 — Activer le briefing quotidien sur Telegram (recommandé, gratuit et illimité)

1. Dans **Telegram**, recherchez **`@BotFather`** *(compte officiel avec coche bleue)* et envoyez **`/newbot`**.
2. Choisissez un nom (ex. `Calendrier Dunières`) et un identifiant finissant par `bot` (ex. `calendrier_dunieres_43_bot`).
3. Copiez le **token** HTTP API affiché (format `123456789:AAH...`) → ce sera **`TELEGRAM_BOT_TOKEN`**.
4. **Indispensable** : cliquez sur le lien bleu de **votre nouveau bot** (pas BotFather) et appuyez sur **Démarrer** (`/start`) pour l'autoriser à vous écrire.
5. Recherchez **`@userinfobot`** sur Telegram et cliquez sur **Démarrer** : il vous répond avec votre **`Id`** numérique (ex. `123456789`) → ce sera **`TELEGRAM_CHAT_ID`** *(chiffres uniquement)*.

> *(Optionnel)* **WhatsApp via CallMeBot** : le robot supporte toujours CallMeBot si vous préférez également recevoir le briefing sur WhatsApp (`CALLMEBOT_PHONE` + `CALLMEBOT_API_KEY`). Comme le bot gratuit CallMeBot sature régulièrement (*"This Bot is full"*), Telegram est recommandé par défaut.

---

## Étape 6 — Configurer les Secrets sur GitHub

1. Allez sur le dépôt GitHub `MairieDunieres/Calendrier` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
2. Ajoutez les secrets suivants :

| Nom du Secret | Obligatoire | Valeur à renseigner |
| :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | Oui | L'URL de votre projet Supabase |
| `VITE_SUPABASE_ANON_KEY` | Oui | La clé publique `anon` Supabase |
| `SUPABASE_URL` | Oui | L'URL de votre projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Oui | La clé secrète `service_role` Supabase |
| `GEMINI_API_KEY` | Oui | Votre clé API Google Gemini gratuite ([AI Studio](https://aistudio.google.com/apikey), utilisée avec `gemini-3.5-flash-lite`) |
| `GMAIL_USER` | Oui | `mj.dunieres@gmail.com` |
| `GMAIL_APP_PASSWORD` | Oui | Le code à 16 lettres généré à l'étape 4 |
| `TELEGRAM_BOT_TOKEN` | Oui *(recommandé)* | Le token donné par `@BotFather` à l'étape 5 |
| `TELEGRAM_CHAT_ID` | Oui *(recommandé)* | Votre `Id` numérique donné par `@userinfobot` |
| `CALLMEBOT_PHONE` | Optionnel | Votre numéro au format international (ex: `+33612345678`) |
| `CALLMEBOT_API_KEY` | Optionnel | La clé API reçue sur WhatsApp par CallMeBot |

*(Astuce : vous pouvez surcharger le modèle IA via une variable d'environnement `GEMINI_MODEL` ; par défaut le pipeline utilise `gemini-3.5-flash-lite`.)*

---

## Étape 7 — Activer GitHub Pages sur la branche `gh-pages`

Le workflow [`deploy-pages.yml`](.github/workflows/deploy-pages.yml) compile l'application React/Vite et publie le site prêt à l'emploi sur la branche **`gh-pages`** :

1. Sur GitHub, ouvrez **`MairieDunieres/Calendrier`** → **Settings** → **Pages**.
2. Sous **Build and deployment → Branch**, sélectionnez **`gh-pages`** et **`/ (root)`**, puis cliquez sur **Save**.
3. Votre application PWA est en ligne à l'adresse : **`https://mairiedunieres.github.io/Calendrier/`**.
   - Les utilisateurs ayant déjà installé l'ancienne version n'ont rien à réinstaller : la PWA se met à jour automatiquement à la réouverture.

---

## Étape 8 — Tester manuellement le robot une première fois

1. Sur GitHub, allez dans l'onglet **Actions** → **Collecte Quotidienne IA (Web + Gmail + WhatsApp)**.
2. Cliquez sur **Run workflow**.
3. En ~1–2 minutes :
   - Les événements officiels Illiwap sont publiés automatiquement après classification par **Gemini 3.5 Flash Lite**, dédoublonnage/fusion et bornage (les durées > 7 jours sont ramenées au jour de début).
   - La presse locale (*La Commère 43*, *Le Progrès*), les agendas **Calaméo** (tous les événements publics à venir du territoire hors offres commerciales privées) et vos nouveaux mails arrivent dans l'onglet **Demandes** de l'espace **Admin**, avec filtre **`Dunières` / `Territoire`** et boutons **Tout valider** / **Tout rejeter** (tout rejet est mémorisé dans `ai_ignored_events` pour ne plus revenir).
   - Sur le calendrier public, la vue de base est centrée sur **Dunières** ; un bouton 1 clic **« Tout le territoire »** permet d'afficher le reste du Haut Pays du Velay.
   - L'affichage de la vue **Mois** (ordinateur et téléphone) conserve la grille calendrier complète en isolant les événements multi-jours dans un bandeau repliable **« En cours & sur plusieurs jours »** (replié par défaut sur mobile pour moins de spam, avec priorité aux événements ponctuels à horaire) ; les semaines passées sont compressées/atténuées, aujourd'hui et les jours suivants sont agrandis avec horaires compacts et titres affichés en entier sans coupure (1–2 événements) ou sur plusieurs lignes (3+), un **badge ambre discret** signale les journées concernées par des infos multi-jours (fermetures, annulation de marché…), et chaque case dispose d'une **barre d'en-tête dédiée cliquable** (plus un espace libre en bas) pour ouvrir la vue **Jour** où le bandeau *« Journée »* reste intégralement lisible.
   - Le fichier `public/calendar.ics` (abonnement téléphone) reste centré sur **Dunières** par défaut et est régénéré/poussé automatiquement.
   - Vous recevez votre briefing complet sur **Telegram** avec un lien direct `#admin`.
4. Désormais, le robot tourne automatiquement **chaque matin autour de 07h23–07h30** (heure de Paris, gestion été/hiver basée sur le décalage horaire pour résister aux retards éventuels de GitHub Actions).
   - *(Optionnel)* Pour une ponctualité exacte à la minute, vous pouvez utiliser un déclencheur externe gratuit (ex. `cron-job.org`) appelant l'API GitHub `workflow_dispatch` à 07h30 heure de Paris.
