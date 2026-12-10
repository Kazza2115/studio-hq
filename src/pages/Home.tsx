import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock, ShoppingCart, Users, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { fetchBookingsBetween, fetchPlans, fetchTodayCheckins } from '../lib/data'
import { addDays, dayKey, fmtDay, fmtDuration, fmtTime, greeting, minutesSince, money, zurichToIso } from '../lib/format'
import { slotOf } from '../lib/constants'
import type { Resource, ShoppingItem } from '../lib/types'
import BadgeCard from '../components/BadgeCard'
import MoodPicker from '../components/MoodPicker'
import { Avatar, Empty } from '../components/ui'

export default function Home() {
  const { me, byId, members, settings } = useStudio()
  const today = dayKey()

  const [data, reload] = useLoader(async () => {
    const [checkins, plans, bookings, resources, balance, shopping] = await Promise.all([
      fetchTodayCheckins(),
      fetchPlans(today, today),
      fetchBookingsBetween(zurichToIso(today, '00:00'), zurichToIso(addDays(today, 1), '00:00')),
      supabase.from('resources').select('*').then((r) => (r.data || []) as Resource[]),
      supabase.from('balances').select('balance_cents').eq('user_id', me!.id).maybeSingle().then((r) => (r.data?.balance_cents as number) ?? 0),
      supabase.from('shopping_items').select('*').is('done_at', null).then((r) => (r.data || []) as ShoppingItem[]),
    ])
    return { checkins, plans, bookings, resources, balance, shopping }
  }, [today])
  useRealtime(['checkins', 'presence_plans', 'bookings', 'expenses', 'shopping_items'], reload)

  const checkins = data?.checkins || []
  const present = checkins.filter((c) => !c.checked_out_at)
  const mine = present.find((c) => c.user_id === me!.id) || null
  const left = [...new Set(checkins.filter((c) => c.checked_out_at && !present.some((p) => p.user_id === c.user_id)).map((c) => c.user_id))]
  const planned = (data?.plans || []).filter((p) => !present.some((c) => c.user_id === p.user_id))
  const resById = Object.fromEntries((data?.resources || []).map((r) => [r.id, r]))
  const balance = data?.balance || 0
  const statuses = members.filter((m) => m.mood_text && m.mood_updated_at && dayKey(new Date(m.mood_updated_at)) === today)

  return (
    <div className="page home">
      <section className="page-head">
        <div>
          <h1>
            {greeting()}, {me!.display_name}
          </h1>
          <p className="muted subtitle">{fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
      </section>

      <BadgeCard open={mine} onChange={reload} />

      <div className="grid-3">
        <Link to="/depenses?tab=soldes" className="card stat-card">
          <div className="stat-label">
            <Wallet size={16} /> Mon solde
          </div>
          <div className={'stat-value ' + (balance > 0 ? 'pos' : balance < 0 ? 'neg' : '')}>{money(balance, settings.currency, true)}</div>
          <div className="muted small">{balance > 0 ? 'On te doit de l’argent' : balance < 0 ? 'Tu dois rembourser' : 'Tout est à jour'}</div>
        </Link>
        <Link to="/reservations" className="card stat-card">
          <div className="stat-label">
            <CalendarClock size={16} /> Réservations du jour
          </div>
          {(data?.bookings || []).length === 0 ? (
            <div className="muted">Aucune réservation</div>
          ) : (
            <ul className="mini-list">
              {data!.bookings.slice(0, 4).map((b) => (
                <li key={b.id}>
                  <span className="dot" style={{ background: resById[b.resource_id]?.color }} />
                  <b className="tnum">
                    {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)}
                  </b>
                  <span className="muted ellipsis">{resById[b.resource_id]?.name}</span>
                  <Avatar p={byId[b.user_id]} size={20} />
                </li>
              ))}
            </ul>
          )}
        </Link>
        <Link to="/depenses?tab=courses" className="card stat-card">
          <div className="stat-label">
            <ShoppingCart size={16} /> Liste de courses
          </div>
          <div className="stat-value">{data?.shopping.length || 0}</div>
          <div className="muted small ellipsis">{data?.shopping.slice(0, 3).map((s) => s.label).join(', ') || 'Rien à acheter'}</div>
        </Link>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>
              <Users size={18} /> Au studio maintenant
            </h2>
            <span className="count">{present.length}</span>
          </div>
          {present.length === 0 ? (
            <Empty>Personne pour l’instant.</Empty>
          ) : (
            <ul className="people">
              {present.map((c) => {
                const p = byId[c.user_id]
                return (
                  <li key={c.id}>
                    <Avatar p={p} size={40} />
                    <div className="grow">
                      <b>{p?.display_name}</b>
                      <div className="muted small">
                        Arrivé·e à {fmtTime(c.checked_in_at)} · {fmtDuration(minutesSince(c.checked_in_at))}
                      </div>
                    </div>
                    {p?.mood_text && (
                      <span className="status-chip">
                        {p.mood_emoji} {p.mood_text}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {planned.length > 0 && (
            <div className="subsection">
              <div className="label">Prévu·es aujourd’hui</div>
              <div className="avatars-row">
                {planned.map((pl) => (
                  <span key={pl.user_id} className="person-chip">
                    <Avatar p={byId[pl.user_id]} size={22} /> {byId[pl.user_id]?.display_name} <span className="muted">· {slotOf(pl.slot)?.label}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {left.length > 0 && (
            <p className="muted small">
              Déjà parti·es : {left.map((id) => byId[id]?.display_name).filter(Boolean).join(', ')}
            </p>
          )}
          <Link to="/planning" className="link-arrow">
            Voir le planning de la semaine <ArrowRight size={14} />
          </Link>
        </section>

        <section className="card">
          <h2>Mon statut du jour</h2>
          <MoodPicker />
          {statuses.length > 0 && (
            <div className="subsection">
              <div className="label">Statuts de l’équipe</div>
              <ul className="moods">
                {statuses.map((m) => (
                  <li key={m.id}>
                    <Avatar p={m} size={24} /> <b>{m.display_name}</b>
                    <span className="muted">
                      {m.mood_emoji} {m.mood_text}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
