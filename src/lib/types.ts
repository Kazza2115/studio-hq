export type Role = 'member' | 'admin' | 'kiosk'

export interface Profile {
  id: string
  display_name: string
  avatar: string
  color: string
  mood_emoji: string | null
  mood_text: string | null
  mood_updated_at: string | null
  role: Role
  active: boolean
  created_at: string
}

export interface Settings {
  studio_name: string
  currency: string
  welcome_msg: string
}

export interface Checkin {
  id: number
  user_id: string
  day: string
  checked_in_at: string
  checked_out_at: string | null
  method: 'qr' | 'app'
  points: number
  bonuses: string[]
}

export type Slot = 'journee' | 'matin' | 'aprem' | 'soir'
export interface Plan {
  user_id: string
  day: string
  slot: Slot
  note: string | null
}

export interface Resource {
  id: number
  name: string
  kind: 'salle' | 'matos'
  emoji: string
  color: string
  active: boolean
}

export interface Booking {
  id: number
  resource_id: number
  user_id: string
  starts_at: string
  ends_at: string
  title: string | null
  artist: string | null
  category: BookingCategory
}
export type BookingCategory = 'session' | 'reunion' | 'shooting' | 'autre'

export type SplitMode = 'equal' | 'shares' | 'amounts'
export interface Share {
  expense_id: string
  user_id: string
  weight: number
  amount_cents: number
}
export interface Expense {
  id: string
  kind: 'expense' | 'transfer'
  title: string
  amount_cents: number
  paid_by: string
  spent_on: string
  category: string
  note: string | null
  receipt_path: string | null
  split_mode: SplitMode
  recurring_id: string | null
  created_by: string | null
  created_at: string
  expense_shares: Share[]
}

export interface Participant {
  user_id: string
  weight?: number
  amount_cents?: number
}

export interface Recurring {
  id: string
  title: string
  amount_cents: number
  paid_by: string
  category: string
  split_mode: SplitMode
  participants: Participant[]
  day_of_month: number
  next_date: string
  active: boolean
}

export interface ShoppingItem {
  id: number
  label: string
  qty: string | null
  added_by: string | null
  done_by: string | null
  done_at: string | null
  created_at: string
}

export interface LeaderRow {
  user_id: string
  points: number
  days: number
  minutes: number
  qr_days: number
  first_arrivals: number
}
