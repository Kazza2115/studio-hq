import {
  ArrowLeftRight,
  Building2,
  Car,
  Coffee,
  Package,
  PartyPopper,
  ShoppingCart,
  Sofa,
  Sparkles,
  UtensilsCrossed,
  Wifi,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { Slot } from './types'

export const CATEGORIES: { id: string; label: string; icon: LucideIcon; color: string }[] = [
  { id: 'courses', label: 'Courses', icon: ShoppingCart, color: '#0f9d75' },
  { id: 'bouffe', label: 'Repas', icon: UtensilsCrossed, color: '#d97706' },
  { id: 'boissons', label: 'Café & boissons', icon: Coffee, color: '#92400e' },
  { id: 'loyer', label: 'Loyer & charges', icon: Building2, color: '#4f46e5' },
  { id: 'abos', label: 'Internet & abonnements', icon: Wifi, color: '#0369a1' },
  { id: 'matos', label: 'Matériel', icon: Wrench, color: '#be123c' },
  { id: 'deco', label: 'Mobilier & déco', icon: Sofa, color: '#15803d' },
  { id: 'menage', label: 'Entretien', icon: Sparkles, color: '#0891b2' },
  { id: 'transport', label: 'Transport', icon: Car, color: '#475569' },
  { id: 'fete', label: 'Événements', icon: PartyPopper, color: '#a21caf' },
  { id: 'autre', label: 'Autre', icon: Package, color: '#64748b' },
  { id: 'remboursement', label: 'Remboursement', icon: ArrowLeftRight, color: '#0f766e' },
]
export const categoryOf = (id: string) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 2]

export const SLOTS: { id: Slot; label: string; short: string }[] = [
  { id: 'journee', label: 'Journée', short: 'Jour' },
  { id: 'matin', label: 'Matin', short: 'Mat.' },
  { id: 'aprem', label: 'Après-midi', short: 'A-m' },
  { id: 'soir', label: 'Soirée', short: 'Soir' },
]
export const slotOf = (id: string) => SLOTS.find((s) => s.id === id)

export const COLORS = ['#4f46e5', '#0891b2', '#0f9d75', '#65a30d', '#d97706', '#dc2626', '#db2777', '#9333ea', '#475569', '#0369a1']

/** Statuts du jour (façon Slack / Teams) */
export const STATUSES: { emoji: string; text: string }[] = [
  { emoji: '🎯', text: 'Concentré·e, ne pas déranger' },
  { emoji: '🎧', text: 'En session' },
  { emoji: '📞', text: 'En call' },
  { emoji: '☕', text: 'Dispo pour une pause' },
  { emoji: '🍽️', text: 'En pause déjeuner' },
  { emoji: '🤝', text: 'Besoin d’un coup de main' },
]

export const BOOKING_CATEGORIES: { id: 'session' | 'reunion' | 'shooting' | 'autre'; label: string }[] = [
  { id: 'session', label: 'Session' },
  { id: 'reunion', label: 'Réunion' },
  { id: 'shooting', label: 'Shooting' },
  { id: 'autre', label: 'Autre' },
]
export const bookingCategoryLabel = (id: string) => BOOKING_CATEGORIES.find((c) => c.id === id)?.label || 'Session'

/** « Session · Degzzy », « Réunion », « Mix album »… */
export function bookingLabel(b: { category: string; artist: string | null; title: string | null }) {
  const head = b.artist ? `${bookingCategoryLabel(b.category)} · ${b.artist}` : b.title || bookingCategoryLabel(b.category)
  return b.artist && b.title ? `${head} — ${b.title}` : head
}
