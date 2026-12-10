# Studio HQ

🔗 **https://kazza2115.github.io/studio-hq/**

Appli interne du studio : **calendrier des sessions** heure par heure, **badgeuse**, **planning de présence**,
**dépenses partagées** (façon Tricount) et **écran d’accueil** pour l’entrée, plus un **bot WhatsApp**.

Stack : React + Vite + TypeScript · Supabase (auth, Postgres, Realtime, Storage) · Cloudflare Pages.

## Fonctionnalités

| Module | Détail |
|---|---|
| Calendrier | Vue semaine ou jour, découpée heure par heure. Clic sur un créneau → session avec **artiste**, type (session, réunion, shooting…), durée, notes. Chevauchements impossibles (contrainte Postgres). Les présences prévues s’affichent en haut de chaque jour. |
| Badgeuse | Bouton « Badger mon arrivée / départ » dans l’appli ou **QR code à l’entrée**. Les présences oubliées sont fermées automatiquement. |
| Accueil | Qui est au studio en temps réel, qui est attendu, statut du jour, solde, sessions du jour, courses. |
| Présences | Grille semaine : chacun indique journée / matin / après-midi / soirée ; ✓ quand la présence a été badgée. |
| Dépenses | Parts égales, pondérées ou montants exacts (au centime, calcul côté serveur), remboursements, soldes, remboursements suggérés (nombre minimal de virements), justificatifs (photo/PDF), stats mensuelles, export CSV, dépenses récurrentes (loyer, internet…), liste de courses → dépense, récap à partager. |
| Profil | Nom, couleur, **avatar** (initiales, photo importée ou illustration générée), statut du jour, lien d’inscription à partager, liaison WhatsApp. |
| Écran d’accueil | `/ecran` en plein écran sur une tablette : horloge, présents, QR code, sessions du jour, message de bienvenue à chaque arrivée. |
| Admin | Rôles (membre / admin / écran), activation des comptes, salles & matériel réservables, QR code imprimable et régénérable, nom du studio, devise. |

## Bot WhatsApp

Le dossier [`bot/`](bot/README.md) contient l’assistant du groupe WhatsApp : « Bot Studio, session demain 16h avec Degzzy »,
« Bot Studio, j’ai payé 24.50 de café pour tout le monde », « Bot Studio, qui doit quoi ? »… Il agit dans l’appli au nom de la personne qui écrit.

## Installation

1. **Supabase** : créer un projet, puis *SQL Editor* → coller `supabase/schema.sql` → *Run*
   (le script est idempotent, on peut le rejouer après une mise à jour).
2. *Authentication → Providers → Email* : désactiver **Confirm email** pour simplifier
   l’inscription (le serveur mail intégré de Supabase est limité à quelques emails par heure).
3. *Authentication → URL Configuration* : mettre l’URL du site (ex. `https://studio-hq.pages.dev`).
4. En local :
   ```bash
   cp .env.example .env   # renseigner l’URL et la clé anon (Project Settings → API)
   npm install
   npm run dev
   ```
5. **Premier compte** = admin. Les suivants s’inscrivent librement (Profil → Inviter un collègue pour partager le lien) ;
   un admin peut désactiver un compte dans Administration → Membres.

## Déploiement

### GitHub Pages (par défaut)

`.github/workflows/pages.yml` publie l’appli sur `https://<compte>.github.io/studio-hq/` à chaque push sur `main`.

1. *Settings → Pages → Source* : **GitHub Actions**.
2. La connexion Supabase (URL + clé publique) est dans `.env.production`.
3. Supabase → *Authentication → URL Configuration* : ajouter `https://<compte>.github.io/studio-hq/` aux URLs de redirection.

GitHub Pages sur un repo **privé** demande un compte GitHub Pro ; sur un repo public c’est gratuit
(le code ne contient aucun secret : la clé « anon » de Supabase est publique par nature, les données sont protégées par les règles d’accès).

### Cloudflare Pages (domaine perso)

`.github/workflows/deploy.yml` (lancement manuel), secrets `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` en plus.
Alternative sans secrets Cloudflare : *Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git*,
build `npm run build`, dossier `dist`, variables `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.

## Écran d’entrée

1. Créer un compte pour la tablette (inscription normale), puis Admin → Membres : lui donner le rôle **Écran**.
2. Sur la tablette : se connecter avec ce compte → l’appli affiche directement `/ecran`, avec le QR code.
3. Ou imprimer le QR code (Admin → QR code de l’entrée → Imprimer) et le coller au mur.

Si le QR code fuite (photo partagée…), Admin → **Régénérer** : l’ancien cesse de fonctionner.
