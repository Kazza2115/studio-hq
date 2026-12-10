import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, CheckCircle2, Maximize, Trophy } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { addDays, dayKey, fmtDuration, fmtTime, minutesSince, monthKey, zurichToIso } from '../lib/format'
import { fetchBookingsBetween, fetchPlans, fetchTodayCheckins } from '../lib/data'
import { slotOf } from '../lib/constants'
import type { Checkin, Resource } from '../lib/types'
import { fetchLeaderboard } from './Leaderboard'
import QR, { badgeUrl } from '../components/QR'
import { Avatar } from '../components/ui'

/** Écran d'accueil plein écran pour la tablette / le mini écran de l'entrée */
export default function Screen() {
  const { me, byId, settings } = useStudio()
  const [now, setNow] = useState(new Date())
  const [token, setToken] = useState<string | null>(null)
  const [welcome, setWelcome] = useState<Checkin | null>(null)
  const known = useRef<Set<number> | null>(null)
  const today = dayKey(now)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 15)
    return () => clearInterval(t)
  }, [])

  // QR code affiché (comptes admin / écran) — relu toutes les 10 min au cas où il a été régénéré
  useEffect(() => {
    const load = () => supabase.rpc('get_qr_token').then(({ data, error }) => setToken(error ? null : (data as string)))
    load()
    const t = setInterval(load, 10 * 60 * 1000)
    return () => clearInterval(t)
  }, [])

  // Garde l'écran allumé
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    const req = () => nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined)
    req()
    const onVis = () => document.visibilityState === 'visible' && req()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      lock?.release()
    }
  }, [])

  const [data, reload] = useLoader(async () => {
    const [checkins, plans, bookings, resources, lb] = await Promise.all([
      fetchTodayCheckins(),
      fetchPlans(today, today),
      fetchBookingsBetween(zurichToIso(today, '00:00'), zurichToIso(addDays(today, 1), '00:00')),
      supabase.from('resources').select('*').then((r) => (r.data || []) as Resource[]),
      fetchLeaderboard(monthKey(today)),
    ])
    return { checkins, plans, bookings, resources, lb }
  }, [today])
  useRealtime(['checkins', 'presence_plans', 'bookings', 'profiles'], reload)

  // Nouvelle arrivée → message de bienvenue
  useEffect(() => {
    if (!data) return
    const ids = new Set(data.checkins.map((c) => c.id))
    if (known.current) {
      const fresh = data.checkins.filter((c) => !known.current!.has(c.id) && !c.checked_out_at)
      const c = fresh[fresh.length - 1]
      if (c) {
        setWelcome(c)
        setTimeout(() => setWelcome(null), 6000)
      }
    }
    known.current = ids
  }, [data])

  const present = (data?.checkins || []).filter((c) => !c.checked_out_at)
  const planned = (data?.plans || []).filter((p) => !present.some((c) => c.user_id === p.user_id))
  const resById = Object.fromEntries((data?.resources || []).map((r) => [r.id, r]))
  const upcoming = (data?.bookings || []).filter((b) => new Date(b.ends_at) > now)
  const clock = new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).format(now)
  const date = new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', weekday: 'long', day: 'numeric', month: 'long' }).format(now)

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <div className="screen-studio">{settings.studio_name}</div>
          <div className="screen-date">{date}</div>
        </div>
        <div className="screen-clock">{clock}</div>
      </header>

      <div className="screen-grid">
        <section className="screen-present">
          <div className="screen-section-title">
            Au studio <span className="count">{present.length}</span>
          </div>
          {present.length === 0 ? (
            <div className="screen-empty">Personne pour l’instant.</div>
          ) : (
            <div className="screen-people">
              {present.map((c) => {
                const p = byId[c.user_id]
                return (
                  <div key={c.id} className="screen-person">
                    <Avatar p={p} size={64} />
                    <div className="sp-body">
                      <div className="sp-name">{p?.display_name}</div>
                      <div className="sp-since">
                        depuis {fmtTime(c.checked_in_at)} · {fmtDuration(minutesSince(c.checked_in_at))}
                      </div>
                      {p?.mood_text && (
                        <div className="sp-status">
                          {p.mood_emoji} {p.mood_text}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {planned.length > 0 && (
            <div className="screen-planned">
              <span className="screen-label">Attendus aujourd’hui</span>
              {planned.map((pl) => (
                <span key={pl.user_id} className="person-chip dark">
                  <Avatar p={byId[pl.user_id]} size={24} /> {byId[pl.user_id]?.display_name}
                  <span className="dim">· {slotOf(pl.slot)?.label}</span>
                </span>
              ))}
            </div>
          )}
        </section>

        <aside className="screen-side">
          {token ? (
            <div className="screen-qr">
              <QR value={badgeUrl(token)} size={180} />
              <div>
                <b>Scannez pour badger</b>
                <div className="small muted">Présence certifiée · +10 pts</div>
              </div>
            </div>
          ) : (
            <div className="screen-card dim">Connectez un compte administrateur ou « Écran » pour afficher le QR code.</div>
          )}

          <div className="screen-card">
            <h3>
              <CalendarClock size={16} /> Réservations du jour
            </h3>
            {upcoming.length === 0 ? (
              <p className="dim">Aucune réservation à venir</p>
            ) : (
              <ul>
                {upcoming.slice(0, 5).map((b) => (
                  <li key={b.id}>
                    <span className="dot" style={{ background: resById[b.resource_id]?.color }} />
                    <b className="tnum">
                      {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)}
                    </b>
                    <span className="dim ellipsis">{resById[b.resource_id]?.name}</span>
                    <Avatar p={byId[b.user_id]} size={20} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="screen-card">
            <h3>
              <Trophy size={16} /> Classement du mois
            </h3>
            <ol className="screen-top">
              {(data?.lb || [])
                .filter((r) => r.points > 0)
                .slice(0, 3)
                .map((r, i) => (
                  <li key={r.user_id}>
                    <span className="dim tnum">{i + 1}</span>
                    <Avatar p={byId[r.user_id]} size={24} /> {byId[r.user_id]?.display_name}
                    <b className="tnum">{r.points} pts</b>
                  </li>
                ))}
            </ol>
          </div>
        </aside>
      </div>

      {welcome && (
        <div className="welcome-banner" key={welcome.id}>
          <CheckCircle2 size={28} />
          <Avatar p={byId[welcome.user_id]} size={48} />
          <div>
            <div className="wb-title">Bienvenue, {byId[welcome.user_id]?.display_name}</div>
            <div className="wb-sub">
              {settings.welcome_msg}
              {welcome.points > 0 && ` · +${welcome.points} pts`}
              {welcome.bonuses.length > 0 && ` · ${welcome.bonuses.join(', ')}`}
            </div>
          </div>
        </div>
      )}

      <div className="screen-tools">
        <button onClick={() => document.documentElement.requestFullscreen?.()}>
          <Maximize size={13} /> Plein écran
        </button>
        {me?.role !== 'kiosk' && <Link to="/">Retour à l’appli</Link>}
        {me?.role === 'kiosk' && <button onClick={() => supabase.auth.signOut()}>Déconnexion</button>}
      </div>
    </div>
  )
}
