import { createClient } from '@supabase/supabase-js'
import { config } from './config.js'

// Clé service_role : contourne la sécurité ligne à ligne → uniquement côté serveur.
export const db = createClient(config.supabaseUrl, config.supabaseServiceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

export interface Member {
  id: string
  display_name: string
  role: string
}
export interface Resource {
  id: number
  name: string
  kind: string
}

let cache: { at: number; members: Member[]; resources: Resource[]; currency: string } | null = null

/** Membres actifs, ressources et devise (cache 60 s) */
export async function studio() {
  if (cache && Date.now() - cache.at < 60_000) return cache
  const [m, r, s] = await Promise.all([
    db.from('profiles').select('id, display_name, role').eq('active', true).neq('role', 'kiosk').order('display_name'),
    db.from('resources').select('id, name, kind').eq('active', true).order('id'),
    db.from('studio_settings').select('currency').eq('id', 1).maybeSingle(),
  ])
  if (m.error) throw m.error
  if (r.error) throw r.error
  cache = { at: Date.now(), members: m.data as Member[], resources: r.data as Resource[], currency: (s.data?.currency as string) || 'CHF' }
  return cache
}

/** Membre lié à l'un de ces identifiants WhatsApp */
export async function memberForJids(jids: string[]): Promise<Member | null> {
  const ids = jids.filter(Boolean)
  if (!ids.length) return null
  const { data, error } = await db.from('whatsapp_links').select('user_id').in('jid', ids).limit(1)
  if (error) throw error
  if (!data?.length) return null
  const { members } = await studio()
  return members.find((m) => m.id === data[0].user_id) || null
}

export async function linkWhatsapp(jids: string[], code: string): Promise<{ user_id: string; display_name: string }> {
  const { data, error } = await db.rpc('bot_link_whatsapp', { p_jids: jids, p_code: code })
  if (error) throw new Error(error.message)
  cache = null
  return data as { user_id: string; display_name: string }
}

/** Action exécutée au nom d'un membre (mêmes règles que dans l'appli) */
export async function act<T = Record<string, unknown>>(userId: string, action: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc('bot_exec', { p_user: userId, p_action: action, p_args: args })
  if (error) {
    if (error.message.includes('bookings_no_overlap')) throw new Error('Ce créneau est déjà réservé.')
    throw new Error(error.message)
  }
  return data as T
}
