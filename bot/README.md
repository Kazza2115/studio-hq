# Bot WhatsApp du studio

Un membre écrit dans le groupe WhatsApp, le bot comprend la demande (grâce à Claude) et agit dans Studio HQ **au nom de cette personne** :

> **Studio**, session demain (vendredi) à 16h avec Degzzy
> **Studio**, décale la session de Degzzy à 18h
> **Studio**, j’ai payé 24.50 de café pour tout le monde
> **Studio**, j’ai avancé 60 balles de pizzas pour Léa, Moussa et moi
> **Studio**, qui doit quoi ?
> **Studio**, qui est au studio ?
> **Studio**, je viens jeudi matin
> **Studio**, rajoute des piles AA à la liste de courses
> **Studio**, Moussa m’a remboursé 20 francs

Il réagit quand on l’appelle par son nom en début de message (« Studio, … »), quand on le @mentionne, quand on répond à l’un de ses messages, et en message privé.
Tout ce qu’il fait apparaît en direct dans l’appli, avec les mêmes règles (pas de chevauchement de réservation, parts au centime près, etc.).

## ⚠️ À savoir

WhatsApp n’autorise pas officiellement les bots dans les groupes. Ce bot se connecte comme un « appareil lié » (comme WhatsApp Web) avec la bibliothèque open source Baileys.
Ça fonctionne bien, mais WhatsApp peut bloquer le **numéro du bot**. Utilise donc un **numéro dédié** (une carte SIM prépayée), jamais ton numéro perso.

## Mise en route

1. **Numéro du bot** : une SIM prépayée dans un vieux téléphone, avec WhatsApp installé (WhatsApp Business convient aussi). Ajoute ce numéro au groupe du studio, nomme-le « Studio ».
2. **Base de données** : `supabase/schema.sql` à jour (il contient les fonctions du bot).
3. **Configuration** :
   ```bash
   cd bot
   cp .env.example .env   # remplir : URL Supabase, clé service_role, clé API Claude
   npm install
   npm run build
   npm start
   ```
   Un QR code s’affiche : sur le téléphone du bot, *WhatsApp → Appareils connectés → Connecter un appareil*, puis scanne-le.
   (Sans écran pratique : mets `WA_PAIRING_NUMBER=41791234567` dans `.env`, un code à 8 caractères s’affiche à la place.)
4. **Chaque membre** : dans l’appli, *Profil → Bot WhatsApp → Lier mon WhatsApp*, puis envoie « Studio lier 123456 » dans le groupe.
5. Optionnel : envoie « Studio groupe » dans le groupe, et mets l’identifiant obtenu dans `WA_ALLOWED_GROUPS` pour que le bot n’écoute que ce groupe.

## Où le faire tourner

Le bot doit tourner en continu (connexion WhatsApp permanente) :

- **Raspberry Pi** au studio (~100 CHF), qui peut aussi afficher l’écran d’accueil de l’entrée : `studio-bot.service` fournit le service systemd.
- **Petit serveur** (VPS ~5 €/mois) : `docker build -t studio-bot . && docker run -d --restart=always --env-file .env -v $PWD/auth:/app/auth studio-bot`.

## Coût

Claude Opus 5.5 avec un effort de réflexion « low » : quelques centimes par demande, donc en général **moins de 5 CHF/mois** pour un studio.
Réglable avec `CLAUDE_EFFORT` (`low` / `medium` / `high`) et `CLAUDE_MODEL` dans `.env`.
