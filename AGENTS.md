# Consignes de collaboration — Calendrier Unifié de Dunières

Ce fichier définit les règles permanentes à suivre par tout agent IA ou contributeur intervenant sur ce dépôt.

## 1. Environnement Windows / PowerShell

- Sur ce poste, `npm.ps1` est bloqué par la politique d'exécution PowerShell.
- Toujours utiliser **`npm.cmd`** (`npm.cmd run dev`, `npm.cmd run lint`, `npm.cmd run build`).

## 2. Vérifications obligatoires avant commit

Après toute modification de code frontend (`src/`), exécuter dans `Calendrier-Dunieres-Unifie` :

1. `npm.cmd run lint` — doit se terminer avec le code **0** (aucune erreur ESLint).
2. `npm.cmd run build` — doit se terminer avec le code **0** (compilation Vite + PWA sans erreur).

Si un fichier du pipeline Python (`pipeline/`) est modifié, exécuter les tests concernés dans `pipeline/tests/`.

## 3. Documentation synchronisée obligatoire

À chaque évolution fonctionnelle, UX, d'architecture ou de configuration, **mettre à jour dans le même élan** les fichiers `.md` concernés **avant** de pousser sur `main` :

- `README.md` — si les fonctionnalités visibles, la stack ou les commandes évoluent.
- `ARCHITECTURE.md` — si la structure, les règles UX calendrier, le schéma BDD/RLS, le pipeline ou les workflows changent.
- `ROADMAP.md` — pour cocher ce qui est livré et consigner les nouvelles pistes.
- `GUIDE_INSTALLATION.md` — si l'installation, les secrets, les comptes ou le comportement utilisateur décrit dans le guide changent.

Ne jamais considérer une tâche comme terminée tant que la documentation impactée n'est pas à jour.

## 4. Git & déploiement continu

- Utiliser des messages de commit conventionnels : `feat(...)`, `fix(...)`, `docs(...)`, `chore(...)`.
- Après vérification (et mise à jour des `.md`), committer et **pousser sur `origin/main`**.
- Le robot quotidien (`daily-pipeline.yml`) pousse régulièrement des commits `chore(ics): mise à jour quotidienne calendar.ics` sur `origin/main` : si un push est rejeté, faire `git fetch origin && git rebase origin/main` puis `git push`.
- Le workflow `deploy-pages.yml` redéploie automatiquement GitHub Pages (`gh-pages`) à chaque push sur `main` (sauf changements limités à `GUIDE_INSTALLATION.md` et `supabase/**`).

## 5. Principes UX à préserver (surtout sur téléphone)

- **Conserver la grille calendrier complète visible sans cliquer** (ne pas remplacer la vue Mois mobile par un mini-calendrier à points seuls nécessitant de taper sur chaque jour).
- **Éviter le spam multi-jours dans les cases** : garder les événements multi-jours isolés dans le bandeau repliable *« En cours & sur plusieurs jours »* (replié par défaut sur mobile), avec un badge discret sur les journées concernées.
- **Lisibilité prioritaire pour aujourd'hui et le futur** : semaines passées compressées, titres complets (ou multi-lignes si journée très chargée) et horaires compacts sur les jours présents/à venir.
- **Toujours laisser une zone cliquable dédiée** (barre d'en-tête de case + espace libre en bas) pour ouvrir facilement la vue **Jour** même lorsque les événements remplissent toute la case.
