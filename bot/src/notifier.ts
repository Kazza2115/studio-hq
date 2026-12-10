import { config } from './config.js'
import { db, studio } from './db.js'
import { chf, dayKey, fmt } from './time.js'

// Publie dans le groupe WhatsApp les événements faits depuis le site (file « bot_outbox »).
// Messages préparés sans IA : aucun coût Claude.

const MAX_AGE_MS = 6 * 3600_000 // au-delà (bot éteint longtemps), on n'annonce plus
const CATEGORY: Record<string, string> = { session: 'Session', reunion: 'Réunion', shooting: 'Shooting', autre: 'Créneau' }

interface Row {
  id: number
  kind: string
  payload: any
  actor: string | null
  created_at: string
}

export async function getAnnounceGroup(): Promise<string | null> {
  const { data } = await db.from('studio_settings').select('whatsapp_group').eq('id', 1).maybeSingle()
  return (data?.whatsapp_group as string) || null
}

export async function setAnnounceGroup(jid: string | null) {
  const { error } = await db.from('studio_settings').update({ whatsapp_group: jid }).eq('id', 1)
  if (error) throw error
}

const time = (iso: string) => fmt(iso, { hour: '2-digit', minute: '2-digit' })
const when = (b: any) => `${fmt(b.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(b.starts_at)}–${time(b.ends_at)}`
const label = (b: any) => (b.artist ? `${CATEGORY[b.category] || 'Session'} avec ${b.artist}` : b.title || CATEGORY[b.category] || 'Session')
const dayLink = (iso: string) => `${config.appUrl}/calendrier?jour=${dayKey(new Date(iso))}`

async function format(r: Row): Promise<string | null> {
  const { members } = await studio()
  const nameOf = (id?: string | null) => members.find((m) => m.id === id)?.display_name || 'Quelqu’un'
  const p = r.payload
  const by = nameOf(r.actor || p.created_by || p.user_id || p.new?.user_id)

  switch (r.kind) {
    case 'booking_created':
      return `📅 *${label(p)}* ajoutée au calendrier par ${by}\n${when(p)}\n${dayLink(p.starts_at)}`
    case 'booking_updated':
      return `🔁 *${label(p.new)}* modifiée par ${by}\nAvant : ${when(p.old)}\nMaintenant : ${when(p.new)}\n${dayLink(p.new.starts_at)}`
    case 'booking_deleted':
      return `❌ *${label(p)}* annulée par ${by}\n(c’était ${when(p)})`
    case 'expense_created':
    case 'recurring_created': {
      const { data: shares } = await db.from('expense_shares').select('user_id, amount_cents').eq('expense_id', p.id)
      const n = shares?.length || 0
      const equal = n > 1 && shares!.every((s) => Math.abs(s.amount_cents - shares![0].amount_cents) <= 1)
      const split = n === 0 ? '' : equal ? ` · ${n} pers., ${chf(shares![0].amount_cents)} chacun` : ` · partagée entre ${n} pers.`
      const head = r.kind === 'recurring_created' ? '🔁 *Dépense récurrente ajoutée*' : '💸 *Nouvelle dépense*'
      return `${head} : ${p.title} — *${chf(p.amount_cents)}*\nPayée par ${nameOf(p.paid_by)}${split}\nSoldes : ${config.appUrl}/depenses?tab=soldes`
    }
    case 'expense_updated':
      return `✏️ *Dépense modifiée* par ${by} : ${p.new.title} — ${chf(p.new.amount_cents)} (avant : ${chf(p.old.amount_cents)})\n${config.appUrl}/depenses?tab=soldes`
    case 'expense_deleted':
      return `🗑️ *Dépense supprimée* par ${by} : ${p.title} — ${chf(p.amount_cents)}`
    case 'transfer_created': {
      const { data: shares } = await db.from('expense_shares').select('user_id').eq('expense_id', p.id)
      return `🤝 *Remboursement* : ${nameOf(p.paid_by)} → ${nameOf(shares?.[0]?.user_id)}, ${chf(p.amount_cents)}\n${config.appUrl}/depenses?tab=soldes`
    }
    case 'transfer_deleted':
      return `🗑️ Remboursement de ${chf(p.amount_cents)} supprimé par ${by}`
    default:
      return null
  }
}

/** Vérifie la file toutes les 15 s et publie les annonces dans le groupe configuré. */
export function startNotifier(send: (jid: string, text: string) => Promise<unknown>) {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      const { data, error } = await db.from('bot_outbox').select('id, kind, payload, actor, created_at').is('sent_at', null).order('id').limit(20)
      if (error) throw error
      const rows = (data || []) as Row[]
      if (!rows.length) return
      const group = await getAnnounceGroup()
      const fresh = group ? rows.filter((r) => Date.now() - new Date(r.created_at).getTime() < MAX_AGE_MS) : []
      const texts = (await Promise.all(fresh.map((r) => format(r).catch(() => null)))).filter(Boolean) as string[]
      if (group && texts.length) {
        await send(group, texts.join('\n\n'))
        console.log(`📣 ${texts.length} annonce(s) publiée(s) dans le groupe`)
      }
      // Marquées comme traitées (y compris trop anciennes, ou sans groupe configuré)
      await db.from('bot_outbox').update({ sent_at: new Date().toISOString() }).in('id', rows.map((r) => r.id))
    } catch (e) {
      console.warn(`Annonces : ${e instanceof Error ? e.message : e}`)
    } finally {
      running = false
    }
  }
  return setInterval(tick, 15_000)
}
