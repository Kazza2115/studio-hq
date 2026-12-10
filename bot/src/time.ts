export const TZ = 'Europe/Zurich'

/** YYYY-MM-DD (heure de Zurich) */
export function dayKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

export function addDays(key: string, n: number): string {
  const d = new Date(key + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** "YYYY-MM-DDTHH:MM" heure locale de Zurich → instant ISO exact */
export function zurichToIso(local: string): string {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/)
  if (!m) throw new Error(`Date/heure invalide : ${local} (attendu AAAA-MM-JJTHH:MM)`)
  const [y, mo, d, h, mi] = m.slice(1).map(Number)
  const guess = Date.UTC(y, mo - 1, d, h, mi)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(guess))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asZurich = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'))
  return new Date(guess - (asZurich - guess)).toISOString()
}

/** Instant ISO → "ven. 12 déc. 14:00" (heure de Zurich) */
export function fmt(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) {
  return new Intl.DateTimeFormat('fr-CH', { timeZone: TZ, ...opts }).format(new Date(iso))
}

export function nowLabel() {
  return new Intl.DateTimeFormat('fr-CH', { timeZone: TZ, dateStyle: 'full', timeStyle: 'short' }).format(new Date())
}

export function chf(cents: number) {
  return (cents / 100).toFixed(2) + ' CHF'
}
