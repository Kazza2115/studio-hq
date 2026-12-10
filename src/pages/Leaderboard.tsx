import { useState } from 'react'
import { CalendarCheck, ChevronLeft, ChevronRight, Clock, QrCode, Sunrise } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { addDays, dayKey, fmtDuration, fmtMonth, monthKey } from '../lib/format'
import type { LeaderRow } from '../lib/types'
import { Avatar, Empty } from '../components/ui'

export async function fetchLeaderboard(month: string): Promise<LeaderRow[]> {
  const { data, error } = await supabase.rpc('leaderboard', { p_month: month + '-01' })
  if (error) throw error
  return ((data || []) as LeaderRow[]).map((r) => ({
    ...r,
    points: Number(r.points),
    days: Number(r.days),
    minutes: Number(r.minutes),
    qr_days: Number(r.qr_days),
    first_arrivals: Number(r.first_arrivals),
  }))
}

/** Distinctions du mois */
function awards(rows: LeaderRow[]) {
  const active = rows.filter((r) => r.days > 0)
  const best = (f: (r: LeaderRow) => number) => {
    const top = [...active].sort((a, b) => f(b) - f(a))[0]
    return top && f(top) > 0 ? top : undefined
  }
  return [
    { icon: Sunrise, name: 'Premier arrivé', desc: 'Le plus souvent premier au studio', who: best((r) => r.first_arrivals), val: (r: LeaderRow) => `${r.first_arrivals} fois` },
    { icon: Clock, name: 'Le plus d’heures', desc: 'Temps total au studio', who: best((r) => r.minutes), val: (r: LeaderRow) => fmtDuration(r.minutes) },
    { icon: CalendarCheck, name: 'Le plus assidu', desc: 'Nombre de jours présents', who: best((r) => r.days), val: (r: LeaderRow) => `${r.days} jours` },
    { icon: QrCode, name: 'Présences certifiées', desc: 'Jours badgés avec le QR code', who: best((r) => r.qr_days), val: (r: LeaderRow) => `${r.qr_days} jours` },
  ]
}

const MEDALS = ['gold', 'silver', 'bronze']

export default function Leaderboard() {
  const { byId, me } = useStudio()
  const [month, setMonth] = useState(monthKey(dayKey()))
  const [rows, reload] = useLoader(() => fetchLeaderboard(month), [month])
  useRealtime(['checkins'], reload)
  const list = rows || []
  const top = list.slice(0, 3)
  const isCurrent = month === monthKey(dayKey())
  const empty = list.every((r) => r.points === 0)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Classement</h1>
          <p className="muted subtitle">Points de présence du mois</p>
        </div>
        <div className="week-nav">
          <button className="btn ghost" onClick={() => setMonth(monthKey(addDays(month + '-01', -1)))} aria-label="Mois précédent">
            <ChevronLeft size={18} />
          </button>
          <b className="month-label">{fmtMonth(month)}</b>
          <button className="btn ghost" onClick={() => setMonth(monthKey(addDays(month + '-28', 7)))} disabled={isCurrent} aria-label="Mois suivant">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {empty ? (
        <Empty>Aucun badge enregistré sur ce mois.</Empty>
      ) : (
        <div className="top3">
          {top.map((r, i) => (
            <div key={r.user_id} className={'card top-card ' + MEDALS[i]}>
              <span className={'rank-badge ' + MEDALS[i]}>{i + 1}</span>
              <Avatar p={byId[r.user_id]} size={48} />
              <div className="grow">
                <div className="top-name">{byId[r.user_id]?.display_name}</div>
                <div className="muted small">
                  {r.days} jours · {fmtDuration(r.minutes)}
                </div>
              </div>
              <div className="top-pts">
                {r.points}
                <span>pts</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <h2>Tableau complet</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Membre</th>
                  <th className="num">Points</th>
                  <th className="num">Jours</th>
                  <th className="num">Temps</th>
                  <th className="num" title="Premier arrivé">1er</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r, i) => (
                  <tr key={r.user_id} className={r.user_id === me!.id ? 'mine' : ''}>
                    <td className="muted">{i + 1}</td>
                    <td>
                      <span className="person">
                        <Avatar p={byId[r.user_id]} size={24} /> {byId[r.user_id]?.display_name}
                      </span>
                    </td>
                    <td className="num">
                      <b>{r.points}</b>
                    </td>
                    <td className="num">{r.days}</td>
                    <td className="num">{fmtDuration(r.minutes)}</td>
                    <td className="num">{r.first_arrivals}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <h2>Distinctions du mois</h2>
          <ul className="awards">
            {awards(list).map((t) => (
              <li key={t.name}>
                <span className="award-icon">
                  <t.icon size={18} />
                </span>
                <div className="grow">
                  <b>{t.name}</b>
                  <div className="muted small">{t.desc}</div>
                </div>
                {t.who ? (
                  <span className="person small">
                    <Avatar p={byId[t.who.user_id]} size={22} /> {byId[t.who.user_id]?.display_name}
                    <span className="muted">· {t.val(t.who)}</span>
                  </span>
                ) : (
                  <span className="muted">—</span>
                )}
              </li>
            ))}
          </ul>
          <div className="subsection">
            <div className="label">Barème</div>
            <table className="table rules">
              <tbody>
                <tr>
                  <td>Badge avec le QR code de l’entrée</td>
                  <td className="num">+10</td>
                </tr>
                <tr>
                  <td>Badge depuis l’appli (certifiable ensuite par QR : +5)</td>
                  <td className="num">+5</td>
                </tr>
                <tr>
                  <td>Premier arrivé de la journée</td>
                  <td className="num">+5</td>
                </tr>
                <tr>
                  <td>Arrivée avant 9h</td>
                  <td className="num">+3</td>
                </tr>
              </tbody>
            </table>
            <p className="muted small">Seul le premier badge de la journée rapporte des points.</p>
          </div>
        </section>
      </div>
    </div>
  )
}
