# Guide d'installation — Calendrier Unifié de Dunières (v2)

Ce guide explique les **5 actions manuelles simples** à réaliser une seule fois pour activer :
1. Les 3 niveaux d'accès (**Tout public**, **Conseil Municipal**, **Admin**),
2. Les inscriptions / présences sur les événements,
3. L'import automatique Web + lecture de `mj.dunieres@gmail.com` par l'IA,
4. Le briefing quotidien WhatsApp à **07h30**.

---

## Étape 1 — Mettre à jour la base Supabase (sans rien effacer)

1. Ouvrez votre projet sur [Supabase](https://supabase.com/dashboard).
2. Allez dans **SQL Editor** → **New query**.
3. Copiez-collez l'intégralité du fichier [`supabase/migration_v2.sql`](supabase/migration_v2.sql) et cliquez sur **Run**.
   - Ce script est **non-destructif** : tous vos événements et lieux existants sont conservés.
   - Il ajoute la table des présences (`event_attendees`), la liste noire IA (`ai_ignored_events`), et les règles de sécurité (RLS) à 3 niveaux.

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

1. Dans Supabase : **Project Settings** (icône engrenage) → **API** (ou **API Keys**).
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

## Étape 5 — Activer WhatsApp gratuit avec CallMeBot (1 minute)

**CallMeBot** est un petit service gratuit qui permet au robot du calendrier de vous envoyer un message WhatsApp automatique chaque matin à 07h30 :

1. Sur votre téléphone, enregistrez dans vos contacts le numéro officiel CallMeBot : **`+34 644 71 81 99`** (ou vérifiez le numéro actif sur [callmebot.com/blog/free-api-whatsapp-messages](https://www.callmebot.com/blog/free-api-whatsapp-messages/)).
2. Envoyez à ce contact sur WhatsApp le message exact :
   `I allow callmebot to send me messages`
3. Dans les secondes qui suivent, le bot vous répond avec votre **`apikey`** (un code à 6–7 chiffres).

---

## Étape 6 — Configurer les Secrets sur GitHub

1. Allez sur le dépôt GitHub `MairieDunieres/Calendrier` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
2. Ajoutez chacun des secrets suivants :

| Nom du Secret | Valeur à renseigner |
| :--- | :--- |
| `VITE_SUPABASE_URL` | L'URL de votre projet Supabase |
| `VITE_SUPABASE_ANON_KEY` | La clé publique `anon` Supabase |
| `SUPABASE_URL` | L'URL de votre projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | La clé secrète `service_role` Supabase |
| `GEMINI_API_KEY` | Votre clé API Google Gemini (`AIza...`) |
| `GMAIL_USER` | `mj.dunieres@gmail.com` |
| `GMAIL_APP_PASSWORD` | Le code à 16 lettres généré à l'étape 4 |
| `CALLMEBOT_PHONE` | Votre numéro au format international (ex: `+33612345678`) |
| `CALLMEBOT_API_KEY` | La clé reçue sur WhatsApp à l'étape 5 |

---

## Étape 7 — Tester manuellement le robot une première fois

1. Sur GitHub, allez dans l'onglet **Actions** → **Collecte Quotidienne IA (Web + Gmail + WhatsApp)**.
2. Cliquez sur **Run workflow**.
3. En ~1 minute, les événements locaux sont synchronisés dans Supabase, vos mails récents sont analysés dans l'onglet **Demandes**, et vous recevez votre premier briefing sur WhatsApp !
4. Désormais, le robot tournera tout seul **chaque matin à 07h30** (heure de Paris).
