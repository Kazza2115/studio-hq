# Bot WhatsApp du studio

Un membre écrit dans le groupe WhatsApp, le bot comprend la demande (grâce à Claude) et agit dans Studio HQ **au nom de cette personne** :

> **Bot Studio**, session demain (vendredi) à 16h avec Degzzy
> **Bot Studio**, décale la session de Degzzy à 18h
> **Bot Studio**, j’ai payé 24.50 de café pour tout le monde
> **Bot Studio**, j’ai avancé 60 balles de pizzas pour Léa, Moussa et moi
> **Bot Studio**, qui doit quoi ?
> **Bot Studio**, qui est au studio ?
> **Bot Studio**, je viens jeudi matin
> **Bot Studio**, rajoute des piles AA à la liste de courses
> **Bot Studio**, Moussa m’a remboursé 20 francs

Il réagit seulement quand un message contient « **Bot Studio** » (« Studio » seul ne suffit pas), quand on le @mentionne, quand on répond à l’un de ses messages, et en message privé.
Tout ce qu’il fait apparaît en direct dans l’appli, avec les mêmes règles (pas de chevauchement de réservation, parts au centime près, etc.).

## ⚠️ À savoir

WhatsApp n’autorise pas officiellement les bots dans les groupes. Ce bot se connecte comme un « appareil lié » (comme WhatsApp Web) avec la bibliothèque open source Baileys.
Ça fonctionne bien, mais WhatsApp peut bloquer le **numéro du bot**. Utilise donc un **numéro dédié** (une 2e SIM, avec WhatsApp Business sur ton téléphone), jamais ton numéro perso.

## Mise en route (iPhone + ordinateur)

### 1. Le compte WhatsApp du bot, sur ton iPhone
1. Installe **WhatsApp Business** depuis l’App Store (appli séparée de ton WhatsApp perso).
2. Mets la 2e SIM dans l’iPhone (ou active-la en eSIM), ouvre WhatsApp Business et inscris-toi avec **ce 2e numéro**.
   Nom du profil : « Bot Studio ». Si ton iPhone n’a qu’un emplacement SIM, remets ta SIM perso après le code de vérification :
   WhatsApp Business continue de marcher par Internet (garde juste la SIM prépayée active, en cas de nouvelle vérification).
3. Depuis ton WhatsApp perso, ajoute ce numéro au groupe du studio.

### 2. Le bot, sur l’ordinateur
1. Installe **Node.js** (version LTS) : https://nodejs.org
2. Télécharge le code : https://github.com/Kazza2115/studio-hq → *Code* → *Download ZIP*, puis décompresse-le.
3. Dans le dossier `bot`, copie `config.example.txt` en **`config.txt`** et complète les 2 clés :
   - `SUPABASE_SERVICE_ROLE_KEY` : Supabase → projet Studio HQ → *Project Settings → API Keys* → clé secrète ;
   - `ANTHROPIC_API_KEY` : Claude Console → *Obtenir une clé API*.
4. Ouvre un terminal dans le dossier `bot` (Windows : clic droit → *Ouvrir dans le terminal* ; Mac : Terminal, puis `cd ` et glisse le dossier) :
   ```bash
   npm install
   npm start
   ```
5. Un QR code s’affiche. Sur l’iPhone : **WhatsApp Business → Réglages → Appareils connectés → Connecter un appareil**, et scanne-le.
   Si le QR code s’affiche mal, ajoute `WA_PAIRING_NUMBER=41791234567` (le numéro du bot) dans `config.txt` et relance :
   un code s’affiche, à saisir via *Connecter un appareil → Lier avec le numéro de téléphone*.
6. ✅ « Connecté à WhatsApp » : le bot répond tant que l’ordinateur est allumé (désactive la mise en veille pendant les tests).

### 3. Chaque membre lie son compte
Dans l’appli : *Profil → Bot WhatsApp → Lier mon WhatsApp*, puis envoie « Bot Studio lier » suivi du code affiché, dans le groupe.
Ensuite : « Bot Studio, session demain 16h avec Degzzy » 🎉

Optionnel : envoie « Bot Studio groupe » dans le groupe et mets l’identifiant obtenu dans `WA_ALLOWED_GROUPS` (fichier `config.txt`),
pour que le bot n’écoute que ce groupe.

## Mises à jour automatiques

`npm start` lance le bot via un petit lanceur (`launcher.mjs`) qui :
- vérifie **toutes les 30 minutes** s’il y a une nouvelle version sur GitHub, la télécharge, la recompile et redémarre le bot ;
- ne touche **jamais** à `config.txt` ni au dossier `auth` (la connexion WhatsApp) ;
- relance le bot tout seul s’il plante.

Un admin peut aussi écrire **« Bot Studio mets-toi à jour »** dans le groupe pour forcer la vérification.
Pour désactiver : `AUTO_UPDATE=off` dans `config.txt`.

## Musique et statistiques

Le bot répond aux questions sur les artistes, avec des sources publiques et sans clé : **streams Spotify**
(total, par jour, par titre — kworb.net), **auditeurs mensuels**, **vues YouTube**, **fans Deezer**, **dernières sorties**,
**classements Spotify** par pays, et recherche web pour les certifications, l’actualité, etc.
Exemples : « Bot Studio, combien de streams pour Ninho ? », « Bot Studio, compare Gazo et Tiakola »,
« Bot Studio, top 10 en Suisse cette semaine », « Bot Studio, stats du studio ce mois ».

Pour les petits artistes, l’API Spotify (gratuite, `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` dans `config.txt`) aide à les retrouver.

## Annonces dans le groupe

Quand une session ou une dépense est ajoutée, déplacée ou supprimée **sur le site**, le bot l’annonce dans le groupe
(avec le lien direct). Ce qui est fait via WhatsApp n’est pas réannoncé. Ces messages ne coûtent aucun crédit Claude.

Le groupe des annonces est choisi automatiquement au premier échange avec le bot dans un groupe.
Commandes (admins) : « Bot Studio annonces ici » · « Bot Studio stop annonces ».

## Où le faire tourner

Le bot doit tourner en continu (connexion WhatsApp permanente) :

- **Raspberry Pi** au studio (~100 CHF), qui peut aussi afficher l’écran d’accueil de l’entrée : `studio-bot.service` fournit le service systemd.
- **Petit serveur** (VPS ~5 €/mois) : `docker build -t studio-bot . && docker run -d --restart=always --env-file config.txt -v $PWD/auth:/app/auth studio-bot`.

## Coût

Par défaut le bot utilise **Claude Haiku 5.5** : en général **moins d’un demi-centime par demande** (sans recherche web).
Chaque recherche web coûte environ 1 centime de plus (5 au maximum par question).
Le terminal affiche le coût de chaque demande (💰).

Réglages dans `config.txt` : `CLAUDE_MODEL` (`claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`),
`CLAUDE_EFFORT` (`low` par défaut), `WEB_SEARCH_MAX` (5 par défaut) ou `WEB_SEARCH=off`.
