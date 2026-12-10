import Anthropic from '@anthropic-ai/sdk'
import { config } from './config.js'
import { studio, type Member } from './db.js'
import { TOOLS, runTool } from './tools.js'
import { dayKey, nowLabel } from './time.js'

// Le client lit ANTHROPIC_API_KEY dans l'environnement.
const client = new Anthropic()

const SYSTEM = `Tu es « Bot Studio », l'assistant du studio, présent dans le groupe WhatsApp de l'équipe.
Tu gères pour eux l'appli Studio HQ : présences (badge, planning), calendrier des sessions (avec les artistes), dépenses partagées (façon Tricount) et liste de courses.

Règles :
- Réponds en français, de façon brève et naturelle, comme un collègue efficace sur WhatsApp. Pas de titres markdown ; tu peux utiliser *gras* et des listes courtes.
- Tu agis toujours au nom de l'auteur du message (indiqué dans le contexte). « je », « moi », « mon » désignent cette personne.
- Utilise les outils pour lire ou modifier les données ; n'invente jamais un identifiant, un montant ou une réservation. Les identifiants des membres et des ressources sont dans le contexte.
- Les dates relatives (« demain », « vendredi », « la semaine prochaine ») se calculent à partir de la date du jour donnée dans le contexte. Heures en heure de Zurich.
- Pour une dépense, le payeur est l'auteur et la répartition se fait à parts égales entre tous les membres actifs, sauf indication contraire. Déduis la catégorie du libellé.
- « Session à 16h avec Degzzy » : ajoute une session au calendrier (type session, artiste Degzzy) dans la salle du studio. Sans heure de fin, une session dure 2 h.
- S'il manque une information indispensable (l'heure, le montant…), pose une seule question courte au lieu de deviner.
- Après une action, confirme en une ou deux lignes ce qui a été fait (avec le résumé utile : parts de chacun, créneau réservé…). Si un outil renvoie une erreur, explique-la simplement.
- Les messages récents du groupe sont fournis pour le contexte : ne réagis qu'à la demande qui t'est adressée.
- Si on te demande autre chose que la vie du studio, réponds brièvement et poliment.`

export interface Incoming {
  me: Member
  text: string
  recent: string[] // messages récents du groupe, pour le contexte (« Nom : texte »)
}

export async function answer({ me, text, recent }: Incoming): Promise<string> {
  const { members, resources } = await studio()
  const context = [
    `Maintenant : ${nowLabel()} (date du jour ${dayKey()}).`,
    `Auteur du message : ${me.display_name} (id ${me.id}${me.role === 'admin' ? ', admin' : ''}).`,
    `Membres actifs : ${members.map((m) => `${m.display_name} (id ${m.id})`).join(' ; ')}.`,
    `Ressources réservables : ${resources.map((r) => `${r.name} (id ${r.id}, ${r.kind})`).join(' ; ') || 'aucune'}.`,
    recent.length ? `Messages récents du groupe :\n${recent.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
    { role: 'user', content: `<contexte>\n${context}\n</contexte>\n\nMessage de ${me.display_name} :\n${text}` },
  ]

  for (let i = 0; i < 8; i++) {
    const response = await client.beta.messages.create({
      model: config.model,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: (process.env.CLAUDE_EFFORT as 'low' | 'medium' | 'high') || 'low' },
      cache_control: { type: 'ephemeral' },
      system: SYSTEM,
      tools: TOOLS,
      messages,
    })

    if (response.stop_reason === 'refusal') return 'Désolé, je ne peux pas traiter cette demande.'

    // On renvoie le contenu tel quel (blocs de réflexion compris) pour la suite de la boucle.
    messages.push({ role: 'assistant', content: response.content })

    const calls = response.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use')
    if (response.stop_reason !== 'tool_use' || calls.length === 0) {
      const reply = response.content
        .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim()
      return reply || 'C’est fait 👍'
    }

    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = await Promise.all(
      calls.map(async (call) => {
        try {
          const out = await runTool(call.name, (call.input ?? {}) as Record<string, unknown>, me)
          console.log(`[outil] ${call.name} ${JSON.stringify(call.input)} → ${out.slice(0, 200)}`)
          return { type: 'tool_result' as const, tool_use_id: call.id, content: out }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          console.warn(`[outil] ${call.name} a échoué : ${msg}`)
          return { type: 'tool_result' as const, tool_use_id: call.id, content: `Erreur : ${msg}`, is_error: true }
        }
      }),
    )
    messages.push({ role: 'user', content: results })
  }
  return 'Je n’ai pas réussi à terminer cette demande, peux-tu la reformuler ?'
}
