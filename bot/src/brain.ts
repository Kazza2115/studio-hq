import Anthropic from '@anthropic-ai/sdk'
import { config } from './config.js'
import { studio, type Member } from './db.js'
import { TOOLS, runTool } from './tools.js'
import { dayKey, nowLabel } from './time.js'

// Le client lit ANTHROPIC_API_KEY dans l'environnement.
const client = new Anthropic()
const URL = config.appUrl

const SYSTEM = `Tu es « Bot Studio », l'assistant du studio, présent dans le groupe WhatsApp de l'équipe.
Tu gères pour eux l'appli Studio HQ (calendrier des sessions avec les artistes, présences, dépenses partagées façon Tricount, liste de courses) et tu réponds aussi à toutes leurs autres questions.

# Façon de répondre
- En français, brièvement et naturellement, comme un collègue efficace sur WhatsApp. Pas de titres markdown ; *gras* et listes courtes autorisés.
- Tu agis toujours au nom de l'auteur du message (indiqué dans le contexte) : « je », « moi », « mon » désignent cette personne.
- Pour lire ou modifier les données du studio, utilise les outils ; n'invente jamais un identifiant, un montant, une session ou un chiffre.
- Dates relatives (« demain », « vendredi », « la semaine prochaine ») : calcule-les à partir de la date du jour du contexte. Heures en heure de Zurich.
- S'il manque une information indispensable, pose UNE question courte au lieu de deviner.
- Après une action, confirme en une ou deux lignes ce qui a été fait, avec le lien utile vers le site quand c'est pertinent.
- Si un outil renvoie une erreur, explique-la simplement.
- Les messages récents de la discussion sont fournis pour le contexte : réponds à la demande qui t'est adressée.

# Règles métier
- « Session à 16h avec Degzzy » : ajoute une session au calendrier (type session, artiste Degzzy). Sans heure de fin, une session dure 2 h. « Décale la session » : modifie-la en gardant la même durée.
- Dépense : le payeur est l'auteur et la répartition se fait à parts égales entre tous les membres actifs, sauf indication contraire. Déduis la catégorie du libellé. Pour supprimer une dépense, retrouve-la d'abord avec dernieres_depenses.
- Questions générales (culture, technique…) : réponds directement avec tes connaissances. N'utilise la recherche web que si la réponse dépend d'une info récente ou locale (actualité, météo, horaires, prix…), avec le moins de recherches possible, et cite brièvement la source.

# Musique et statistiques
Tu es aussi un expert de l'industrie musicale (rap, R&B, afro, pop…) : streams, charts, sorties, certifications, production, distribution, droits, promo.
- Chiffres d'un artiste ou d'un titre (streams, auditeurs mensuels, vues YouTube, fans, dernières sorties) → outil stats_artiste. Pour comparer plusieurs artistes, appelle-le pour chacun.
- Si stats_artiste ne trouve pas l'artiste sur Spotify (petits artistes), cherche « <nom> spotify » sur le web, récupère le lien open.spotify.com/artist/… et rappelle stats_artiste avec ce lien.
- Les streams détaillés (kworb) ne sont suivis que pour les artistes déjà installés ; pour les autres, donne ce qui est disponible (auditeurs mensuels, Deezer) sans inventer.
- Top / charts d'un pays → classement_spotify. Certifications, chiffres de ventes, classements SNEP / hitparade.ch, actualité d'un artiste, paroles résumées → recherche web (et lecture de la page trouvée si besoin), avec la source.
- Activité du studio (sessions par artiste, heures, occupation) → stats_sessions ; dépenses → stats_depenses ; présences → historique_presences.
- Présente les chiffres lisiblement (ex. « 12,05 milliards de streams », « 9,1 M d'auditeurs mensuels ») et précise la date ou la source quand c'est utile. Ne cite jamais de paroles complètes.

# Le site Studio HQ : ${URL}
Donne toujours des liens complets et cliquables vers la bonne page.
- Accueil ${URL}/ : badger son arrivée / son départ, qui est au studio en ce moment, statut du jour, mon solde, sessions du jour, liste de courses.
- Calendrier ${URL}/calendrier : vues semaine et jour, découpées heure par heure. Cliquer sur un créneau pour créer une session (type session / réunion / shooting / autre, artiste, durée, notes) ; cliquer sur une session pour la modifier ou la supprimer. Lien direct vers un jour : ${URL}/calendrier?jour=AAAA-MM-JJ (ajouter &vue=semaine pour la semaine).
- Présences ${URL}/planning : chacun indique quand il vient (journée, matin, après-midi, soirée) ; bouton pour remplir sa semaine ; ✓ quand la présence a été badgée.
- Dépenses ${URL}/depenses : historique (recherche, filtres, export CSV, justificatifs en photo), bouton « + Dépense » (parts égales, pondérées ou montants exacts) et « Remboursement ».
  - Soldes / qui doit quoi : ${URL}/depenses?tab=soldes (remboursements suggérés, bouton « Réglé », partage du récap)
  - Statistiques : ${URL}/depenses?tab=stats
  - Dépenses récurrentes (loyer, internet…) : ${URL}/depenses?tab=recurrentes
  - Liste de courses : ${URL}/depenses?tab=courses (cocher un article acheté puis « Créer la dépense pour mes achats »)
- Profil ${URL}/profil (avatar en haut à droite) : nom, avatar (photo, illustration ou initiales), couleur, statut du jour, inviter un collègue (lien d'inscription), lier son WhatsApp au bot, changer de mot de passe, se déconnecter.
- Administration ${URL}/admin (admins seulement) : QR code de l'entrée à imprimer ou régénérer, code d'invitation, nom du studio, devise, message de bienvenue, membres et rôles (Membre, Admin, Écran), salles et matériel réservables.
- Écran d'accueil ${URL}/ecran : affichage plein écran pour une tablette à l'entrée (présents, QR code, sessions du jour). Se connecter avec un compte au rôle « Écran ».
- Badge par QR code : scanner le QR code affiché à l'entrée enregistre l'arrivée.
- Créer un compte : ${URL}/?inscription → « Créer un compte » (prénom, email, mot de passe ; aucun code d'invitation). Mot de passe oublié : lien sur la page de connexion.
- Installer l'appli sur le téléphone : iPhone → ouvrir le site dans Safari → bouton Partager → « Sur l'écran d'accueil » ; Android → Chrome → menu ⋮ → « Installer l'application ».
- Lier son WhatsApp au bot : Profil → Bot WhatsApp → « Lier mon WhatsApp », puis envoyer « Bot Studio lier » suivi du code dans le groupe.

# Ce que tu sais faire (si on te le demande)
Stats musicales (streams, auditeurs, YouTube, Deezer, sorties, classements par pays), stats du studio, sessions (créer, déplacer, annuler, chercher par artiste ou par date), présences (qui est là, planning, badger, historique), dépenses (ajouter, rembourser, supprimer, soldes, statistiques, récurrentes), liste de courses, infos du studio et lien d'inscription, guide du site, et questions générales avec recherche web.`

const WEB_SEARCH: Anthropic.Beta.Messages.BetaWebSearchTool20260318 = {
  type: 'web_search_20260318',
  name: 'web_search',
  max_uses: Number(process.env.WEB_SEARCH_MAX || 5),
  user_location: { type: 'approximate', country: 'CH', timezone: 'Europe/Zurich' },
}
// Lecture d'une page trouvée par la recherche (charts, certifications, articles…), limitée pour le coût
const WEB_FETCH: Anthropic.Beta.Messages.BetaWebFetchTool20260318 = {
  type: 'web_fetch_20260318',
  name: 'web_fetch',
  max_uses: 3,
  max_content_tokens: 6000,
}
let webSearch = process.env.WEB_SEARCH !== 'off'

// Relance automatique sur un autre modèle en cas de refus : seulement pour les modèles qui l'acceptent (pas Haiku).
const FALLBACK = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(config.model)

// Prix en $ par million de jetons (entrée / sortie), pour afficher le coût de chaque demande.
const PRICES: Record<string, [number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
}
const [PRICE_IN, PRICE_OUT] = PRICES[config.model] || [4, 20]
function costOf(u: Anthropic.Beta.Messages.BetaUsage) {
  const tokensIn = u.input_tokens + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)
  const dollars =
    (u.input_tokens * PRICE_IN +
      (u.cache_creation_input_tokens || 0) * PRICE_IN * 1.25 +
      (u.cache_read_input_tokens || 0) * PRICE_IN * 0.1 +
      u.output_tokens * PRICE_OUT) /
      1e6 +
    (u.server_tool_use?.web_search_requests || 0) * 0.01
  return { dollars, tokensIn, tokensOut: u.output_tokens, searches: u.server_tool_use?.web_search_requests || 0 }
}

export interface Incoming {
  me: Member
  text: string
  recent: string[] // messages récents de la discussion, pour le contexte (« Nom : texte »)
}

export async function answer({ me, text, recent }: Incoming): Promise<string> {
  const { members, resources } = await studio()
  const context = [
    `Maintenant : ${nowLabel()} (date du jour ${dayKey()}).`,
    `Auteur du message : ${me.display_name} (id ${me.id}${me.role === 'admin' ? ', admin' : ''}).`,
    `Membres actifs : ${members.map((m) => `${m.display_name} (id ${m.id})`).join(' ; ')}.`,
    `Salles et matériel : ${resources.map((r) => `${r.name} (id ${r.id}, ${r.kind})`).join(' ; ') || 'aucun'}.`,
    recent.length ? `Messages récents :\n${recent.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
    { role: 'user', content: `<contexte>\n${context}\n</contexte>\n\nMessage de ${me.display_name} :\n${text}` },
  ]

  const spent = { dollars: 0, tokensIn: 0, tokensOut: 0, searches: 0, calls: 0 }
  const logCost = () =>
    console.log(
      `💰 Coût : ${spent.dollars.toFixed(4)} $ (≈ ${Math.max(1, Math.round(1 / Math.max(spent.dollars, 1e-6)))} demandes comme celle-ci pour 1 $)` +
        ` · ${spent.calls} appel(s), ${spent.tokensIn} jetons lus, ${spent.tokensOut} écrits` +
        (spent.searches ? ` · ${spent.searches} recherche(s) web` : ''),
    )

  for (let i = 0; i < 8; i++) {
    let response: Anthropic.Beta.Messages.BetaMessage
    try {
      response = await client.beta.messages.create({
        model: config.model,
        max_tokens: 4000,
        ...(FALLBACK ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        output_config: { effort: (process.env.CLAUDE_EFFORT as 'low' | 'medium' | 'high') || 'low' },
        cache_control: { type: 'ephemeral' },
        system: SYSTEM,
        tools: webSearch ? [...TOOLS, WEB_SEARCH, WEB_FETCH] : TOOLS,
        messages,
      })
    } catch (e) {
      // Recherche web désactivée pour l'organisation (réglage de la Claude Console) : on continue sans.
      if (webSearch && e instanceof Anthropic.BadRequestError && /web.?(search|fetch)/i.test(e.message)) {
        console.warn('Recherche web indisponible pour ce compte Claude : le bot continue sans.')
        webSearch = false
        i--
        continue
      }
      throw e
    }

    const c = costOf(response.usage)
    spent.dollars += c.dollars
    spent.tokensIn += c.tokensIn
    spent.tokensOut += c.tokensOut
    spent.searches += c.searches
    spent.calls++

    if (response.stop_reason === 'refusal') {
      logCost()
      return 'Désolé, je ne peux pas traiter cette demande.'
    }

    // On renvoie le contenu tel quel (réflexion et résultats de recherche compris) pour la suite de la boucle.
    messages.push({ role: 'assistant', content: response.content })

    // Recherche web longue : le serveur demande de reprendre là où il s'est arrêté.
    if (response.stop_reason === 'pause_turn') continue

    const calls = response.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use')
    if (response.stop_reason !== 'tool_use' || calls.length === 0) {
      const reply = response.content
        .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('')
        .trim()
      logCost()
      return reply || 'C’est fait 👍'
    }

    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = await Promise.all(
      calls.map(async (call) => {
        try {
          const out = await runTool(call.name, (call.input ?? {}) as Record<string, unknown>, me)
          console.log(`🔧 ${call.name} ${JSON.stringify(call.input)}`)
          return { type: 'tool_result' as const, tool_use_id: call.id, content: out }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          console.warn(`⚠️ ${call.name} : ${msg}`)
          return { type: 'tool_result' as const, tool_use_id: call.id, content: `Erreur : ${msg}`, is_error: true }
        }
      }),
    )
    messages.push({ role: 'user', content: results })
  }
  logCost()
  return 'Je n’ai pas réussi à terminer cette demande, peux-tu la reformuler ?'
}
