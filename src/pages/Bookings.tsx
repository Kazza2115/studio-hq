import { useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { fetchBookingsBetween } from '../lib/data'
import { addDays, dayKey, fmtDay, fmtTime, zurichMinutes, zurichToIso } from '../lib/format'
import type { Booking, Resource } from '../lib/types'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Avatar, Empty, Modal, useToast } from '../components/ui'

const START_H = 7
const END_H = 24

export default function Bookings() {
  const { me, byId, isAdmin } = useStudio()
  const toast = useToast()
  const [day, setDay] = useState(dayKey())
  const [form, setForm] = useState<{ resource_id: number; start: string; end: string } | null>(null)

  const [data, reload] = useLoader(async () => {
    const [resources, bookings] = await Promise.all([
      supabase.from('resources').select('*').eq('active', true).order('kind').order('name').then((r) => (r.data || []) as Resource[]),
      fetchBookingsBetween(zurichToIso(day, '00:00'), zurichToIso(addDays(day, 1), '00:00')),
    ])
    const upcoming = await supabase
      .from('bookings')
      .select('*')
      .eq('user_id', me!.id)
      .gte('ends_at', new Date().toISOString())
      .order('starts_at')
      .limit(8)
    return { resources, bookings, mine: (upcoming.data || []) as Booking[] }
  }, [day])
  useRealtime(['bookings'], reload)

  const resById = Object.fromEntries((data?.resources || []).map((r) => [r.id, r]))
  const hours = Array.from({ length: END_H - START_H }, (_, i) => START_H + i)
  const pct = (iso: string, isEnd = false) => {
    let m = zurichMinutes(iso)
    if (isEnd && m === 0) m = 24 * 60
    return Math.min(100, Math.max(0, ((m - START_H * 60) / ((END_H - START_H) * 60)) * 100))
  }

  async function remove(b: Booking) {
    if (!confirm('Annuler cette réservation ?')) return
    const { error } = await supabase.from('bookings').delete().eq('id', b.id)
    if (error) toast(errMsg(error), 'err')
    else toast('Réservation annulée', 'info')
    reload()
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Réservations</h1>
          <p className="muted subtitle">{fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' })} · clique sur une ligne pour réserver</p>
        </div>
        <div className="week-nav">
          <button className="btn ghost" onClick={() => setDay(addDays(day, -1))}>
            <ChevronLeft size={18} />
          </button>
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button className="btn ghost" onClick={() => setDay(addDays(day, 1))}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {data && data.resources.length === 0 && <Empty>Aucune salle ni matériel pour l’instant. Un admin peut en ajouter dans Profil → Administration.</Empty>}

      <div className="card timeline">
        <div className="tl-hours">
          <span className="tl-label" />
          <div className="tl-track">
            {hours.map((h) => (
              <span key={h} style={{ left: `${((h - START_H) / (END_H - START_H)) * 100}%` }}>
                {h}h
              </span>
            ))}
          </div>
        </div>
        {data?.resources.map((r) => (
          <div key={r.id} className="tl-row">
            <span className="tl-label">
              <span className="dot lg" style={{ background: r.color }} />
              <span className="ellipsis">{r.name}</span>
            </span>
            <div
              className="tl-track clickable"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                const h = Math.floor(START_H + ((e.clientX - rect.left) / rect.width) * (END_H - START_H))
                const s = Math.min(22, Math.max(START_H, h))
                setForm({ resource_id: r.id, start: `${String(s).padStart(2, '0')}:00`, end: `${String(s + 2).padStart(2, '0')}:00` })
              }}
            >
              {hours.map((h) => (
                <i key={h} className="tl-grid" style={{ left: `${((h - START_H) / (END_H - START_H)) * 100}%` }} />
              ))}
              {data.bookings
                .filter((b) => b.resource_id === r.id)
                .map((b) => {
                  const left = pct(b.starts_at)
                  const right = pct(b.ends_at, true)
                  const p = byId[b.user_id]
                  return (
                    <div
                      key={b.id}
                      className={'tl-block' + (b.user_id === me!.id ? ' mine' : '')}
                      style={{ left: `${left}%`, width: `${Math.max(2, right - left)}%`, background: r.color + '22', borderColor: r.color, color: r.color }}
                      title={`${p?.display_name} · ${fmtTime(b.starts_at)}–${fmtTime(b.ends_at)} ${b.title || ''}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (b.user_id === me!.id || isAdmin) remove(b)
                      }}
                    >
                      <span className="tl-txt">{p?.display_name}{b.title ? ` · ${b.title}` : ''}</span>
                    </div>
                  )
                })}
            </div>
          </div>
        ))}
      </div>

      <div className="grid-2">
        <section className="card">
          <h2>Ce jour-là</h2>
          {data?.bookings.length ? (
            <ul className="list">
              {data.bookings.map((b) => (
                <li key={b.id}>
                  <span className="dot lg" style={{ background: resById[b.resource_id]?.color }} />
                  <div className="grow">
                    <b>
                      {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)}
                    </b>{' '}
                    {resById[b.resource_id]?.name}
                    <div className="muted small">
                      <Avatar p={byId[b.user_id]} size={16} /> {byId[b.user_id]?.display_name} {b.title && `· ${b.title}`}
                    </div>
                  </div>
                  {(b.user_id === me!.id || isAdmin) && (
                    <button className="icon-btn" onClick={() => remove(b)} aria-label="Annuler">
                      <Trash2 size={16} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Rien de réservé, tout est libre.</Empty>
          )}
          <button className="btn primary" onClick={() => data?.resources[0] && setForm({ resource_id: data.resources[0].id, start: '10:00', end: '12:00' })}>
            <Plus size={16} /> Réserver
          </button>
        </section>
        <section className="card">
          <h2>Mes prochaines réservations</h2>
          {data?.mine.length ? (
            <ul className="list">
              {data.mine.map((b) => (
                <li key={b.id}>
                  <span className="dot lg" style={{ background: resById[b.resource_id]?.color }} />
                  <div className="grow">
                    <b>{fmtDay(dayKey(new Date(b.starts_at)))}</b> {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)}
                    <div className="muted small">
                      {resById[b.resource_id]?.name} {b.title && `· ${b.title}`}
                    </div>
                  </div>
                  <button className="icon-btn" onClick={() => remove(b)} aria-label="Annuler">
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Aucune réservation à venir.</Empty>
          )}
        </section>
      </div>

      {form && data && (
        <BookingForm
          resources={data.resources}
          initial={{ ...form, day }}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

function BookingForm({
  resources,
  initial,
  onClose,
  onSaved,
}: {
  resources: Resource[]
  initial: { resource_id: number; start: string; end: string; day: string }
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const [f, setF] = useState({ ...initial, title: '' })
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const endDay = f.end <= f.start ? addDays(f.day, 1) : f.day // ex : 22:00 → 01:00
    setBusy(true)
    const { error } = await supabase.from('bookings').insert({
      resource_id: f.resource_id,
      starts_at: zurichToIso(f.day, f.start),
      ends_at: zurichToIso(endDay, f.end),
      title: f.title.trim() || null,
    })
    setBusy(false)
    if (error) return toast(errMsg(error), 'err')
    toast('Réservation enregistrée')
    onSaved()
  }

  return (
    <Modal title="Nouvelle réservation" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span>Quoi ?</span>
          <div className="chips">
            {resources.map((r) => (
              <button type="button" key={r.id} className={'chip' + (f.resource_id === r.id ? ' sel' : '')} onClick={() => setF({ ...f, resource_id: r.id })}>
                <span className="dot" style={{ background: r.color }} /> {r.name}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <label>
            Jour
            <input type="date" required value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
          </label>
          <label>
            De
            <input type="time" required step={900} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          </label>
          <label>
            À
            <input type="time" required step={900} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          </label>
        </div>
        <label>
          Pour quoi ? <small className="muted">(optionnel)</small>
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Enregistrement, shooting, réunion…" maxLength={60} />
        </label>
        <button className="btn primary big" disabled={busy}>
          Réserver
        </button>
      </form>
    </Modal>
  )
}
