import { supabase } from './supabase'
import { dayKey } from './format'
import type { Booking, Checkin, Plan } from './types'

/** Sessions ouvertes aujourd'hui = personnes présentes au studio */
export async function fetchPresentNow(): Promise<Checkin[]> {
  const { data, error } = await supabase
    .from('checkins')
    .select('*')
    .is('checked_out_at', null)
    .eq('day', dayKey())
    .order('checked_in_at')
  if (error) throw error
  return data as Checkin[]
}

export async function fetchTodayCheckins(): Promise<Checkin[]> {
  const { data, error } = await supabase.from('checkins').select('*').eq('day', dayKey()).order('checked_in_at')
  if (error) throw error
  return data as Checkin[]
}

export async function fetchPlans(from: string, to: string): Promise<Plan[]> {
  const { data, error } = await supabase.from('presence_plans').select('*').gte('day', from).lte('day', to)
  if (error) throw error
  return data as Plan[]
}

export async function fetchBookingsBetween(fromIso: string, toIso: string): Promise<Booking[]> {
  const { data, error } = await supabase.from('bookings').select('*').lt('starts_at', toIso).gt('ends_at', fromIso).order('starts_at')
  if (error) throw error
  return data as Booking[]
}

export interface BadgeResult {
  status: 'in' | 'already' | 'upgraded' | 'out' | 'not_in'
  points?: number
  bonuses?: string[]
  method?: 'qr' | 'app'
  since?: string
  minutes?: number
}

export async function badgeIn(token?: string): Promise<BadgeResult> {
  const { data, error } = await supabase.rpc('badge_in', { p_token: token ?? null })
  if (error) throw error
  return data as BadgeResult
}

export async function badgeOut(): Promise<BadgeResult> {
  const { data, error } = await supabase.rpc('badge_out')
  if (error) throw error
  return data as BadgeResult
}
