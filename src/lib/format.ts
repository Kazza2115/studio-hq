const TZ = 'Europe/Zurich'

/** Date du jour (ou d'une date) au format YYYY-MM-DD, heure de Zurich. */
export function dayKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function addDays(key: string, n: number): string {
  const d = parseDay(key)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function startOfWeek(key: string): string {
  const d = parseDay(key)
  const dow = (d.getDay() + 6) % 7 // lundi = 0
  return addDays(key, -dow)
}

export function monthKey(key: string): string {
  return key.slice(0, 7)
}

export function fmtDay(key: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat('fr-CH', opts).format(parseDay(key))
}

export function fmtMonth(key: string) {
  const s = new Intl.DateTimeFormat('fr-CH', { month: 'long', year: 'numeric' }).format(parseDay(key.length === 7 ? key + '-01' : key))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function fmtTime(iso: string) {
  return new Intl.DateTimeFormat('fr-CH', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

export function fmtDuration(minutes: number) {
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  return h > 0 ? `${h}h${String(m % 60).padStart(2, '0')}` : `${m} min`
}

export function minutesSince(iso: string, until?: string | null) {
  return ((until ? new Date(until) : new Date()).getTime() - new Date(iso).getTime()) / 60000
}

export function money(cents: number, currency = 'CHF', signed = false) {
  const s = new Intl.NumberFormat('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100)
  const sign = cents < 0 ? '−' : signed && cents > 0 ? '+' : ''
  return `${sign}${s} ${currency}`
}

/** "12,50" / "12.5" / "12" → 1250 centimes (NaN si invalide) */
export function parseMoney(input: string): number {
  const clean = input.replace(/[\s'’]/g, '').replace(',', '.')
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return NaN
  return Math.round(parseFloat(clean) * 100)
}

export function centsToInput(cents: number) {
  return (cents / 100).toFixed(2)
}

/** Heure locale Zurich "HH:MM" + jour → ISO */
export function zurichToIso(day: string, hhmm: string): string {
  // On calcule le décalage de Zurich à cette date pour produire un instant exact.
  const [h, mi] = hhmm.split(':').map(Number)
  const [y, m, d] = day.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(guess))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asZurich = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'))
  return new Date(guess - (asZurich - guess)).toISOString()
}

/** Minutes depuis minuit (heure de Zurich) */
export function zurichMinutes(iso: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso))
  const h = Number(parts.find((p) => p.type === 'hour')?.value) % 24
  const m = Number(parts.find((p) => p.type === 'minute')?.value)
  return h * 60 + m
}

export function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date())) % 24
  if (h < 5) return 'Encore debout'
  if (h < 12) return 'Bonjour'
  if (h < 18) return 'Salut'
  return 'Bonsoir'
}
