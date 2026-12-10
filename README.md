# Studio HQ

Appli interne du studio : **badgeuse**, **planning de présence**, **réservations** de salles/matériel,
**dépenses partagées** (façon Tricount), **classement** et **écran d’accueil** pour l’entrée.

Stack : React + Vite + TypeScript · Supabase (auth, Postgres, Realtime, Storage) · Cloudflare Pages.

## Fonctionnalités

| Module | Détail |
|---|---|
| Badgeuse | Bouton « Badger mon arrivée / départ » dans l’appli (+5 pts) ou **QR code à l’entrée** (+10 pts, présence certifiée). Premier arrivé +5, avant 9h +3. Les sessions oubliées sont fermées automatiquement. |
| Accueil | Qui est au studio en temps réel, qui est attendu, statut du jour, solde, résas du jour, courses. |
| Planning | Grille semaine : chacun indique journée / matin / après-midi / soirée ; ✓ quand la présence a été badgée. |
| Réservations | Frise horaire par salle / matériel, chevauchements impossibles (contrainte Postgres). |
| Dépenses | Parts égales, pondérées ou montants exacts (au centime, calcul côté serveur), remboursements, soldes, remboursements suggérés (nombre minimal de virements), justificatifs (photo/PDF), stats mensuelles, export CSV, dépenses récurrentes (loyer, internet…), liste de courses → dépense, récap à partager. |
| Classement | Points du mois, top 3, distinctions (premier arrivé, plus d’heures, plus assidu, QR). |
| Profil | Nom, couleur, **avatar** (initiales, photo importée ou illustration générée), statut du jour, invitation. |
| Écran d’accueil | `/ecran` en plein écran sur une tablette : horloge, présents, QR code, résas, classement, message de bienvenue à chaque arrivée. |
| Admin | Rôles (membre / admin / écran), salles & matériel, QR code imprimable et régénérable, code d’invitation, nom du studio, devise. |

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
5. **Premier compte** = admin (pas besoin de code). Les suivants s’inscrivent avec le **code d’invitation**
   (Profil → Inviter un collègue).

## Déploiement (Cloudflare Pages)

Le workflow `.github/workflows/deploy.yml` construit et publie à chaque push sur `main`.
Secrets GitHub à créer : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.

Alternative sans secrets Cloudflare : *Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git*,
build `npm run build`, dossier `dist`, variables `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.

## Écran d’entrée

1. Admin → Membres : créer un compte « Écran » (s’inscrire avec le code d’invitation, puis lui donner le rôle **Écran**).
2. Sur la tablette : se connecter avec ce compte → l’appli affiche directement `/ecran`, avec le QR code.
3. Ou imprimer le QR code (Admin → QR code de l’entrée → Imprimer) et le coller au mur.

Si le QR code fuite (photo partagée…), Admin → **Régénérer** : l’ancien cesse de fonctionner.
