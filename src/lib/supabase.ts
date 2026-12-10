import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost:54321', key || 'not-configured')

/** Message d'erreur lisible depuis une erreur Supabase / Postgres. */
export function errMsg(e: unknown): string {
  if (!e) return 'Erreur inconnue'
  const m = typeof e === 'string' ? e : (e as { message?: string }).message || String(e)
  if (m.includes('bookings_no_overlap')) return 'Ce créneau est déjà réservé'
  if (m.includes('Database error saving new user')) return 'Création du compte impossible, réessaie dans un instant'
  if (m.includes('Invalid login credentials')) return 'Email ou mot de passe incorrect'
  if (m.includes('Email not confirmed')) return "Confirme d'abord ton email (regarde ta boîte mail)"
  return m
}
