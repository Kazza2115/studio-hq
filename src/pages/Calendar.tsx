import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Clock, Plus, Trash2, User } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { fetchBookingsBetween, fetchPlans } from '../lib/data'
import { addDays, dayKey, fmtDay, fmtTime, startOfWeek, zurichMinutes, zurichToIso } from '../lib/format'
import { BOOKING_CATEGORIES, bookingCategoryLabel, bookingLabel, slotOf } from '../lib/constants'
import type { Booking, BookingCategory, Resource } from '../lib/types'
import { Avatar, Modal, Person, useToast } from '../components/ui'

const HOUR_PX = 52
const DAY_MIN = 24 * 60

function useIsMobile() {
  const q = '(max-width: 760px)'
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

interface Segment {
  b: Booking
  top: number // minutes depuis minuit
  bottom: number
  lane: number
  lanes: number
}

/** Morceaux d'événements visibles dans une journée, répartis en colonnes s'ils se chevauchent */
function layoutDay(day: string, bookings: Booking[]): Segment[] {
  const start = new Date(zurichToIso(day, '00:00')).getTime()
  const end = new Date(zurichToIso(addDays(day, 1), '00:00')).getTime()
  const segs = bookings
    .filter((b) => new Date(b.starts_at).getTime() < end && new Date(b.ends_at).getTime() > start)
    .map((b) => {
      const s = new Date(b.starts_at).getTime()
      const e = new Date(b.ends_at).getTime()
      return {
        b,
        top: s <= start ? 0 : zurichMinutes(b.starts_at),
        bottom: e >= end ? DAY_MIN : zurichMinutes(b.ends_at) || DAY_MIN,
        lane: 0,
        lanes: 1,
      }
    })
    .sort((a, z) => a.top - z.top || z.bottom - a.bottom)

  // Groupes d'événements qui se chevauchent → colonnes côte à côte
  let group: Segment[] = []
  let groupEnd = -1
  const flush = () => {
    const laneEnds: number[] = []
    for (const s of group) {
      let lane = laneEnds.findIndex((e) => e <= s.top)
      if (lane === -1) lane = laneEnds.push(0) - 1
      laneEnds[lane] = s.bottom
      s.lane = lane
    }
    group.forEach((s) => (s.lanes = laneEnds.length))
    group = []
  }
  for (const s of segs) {
    if (s.top >= groupEnd) flush()
    group.push(s)
    groupEnd = Math.max(groupEnd, s.bottom)
  }
  flush()
  return segs
}

export default function Calendar() {
  const { me, byId, isAdmin } = useStudio()
  const isMobile = useIsMobile()
  const today = dayKey()
  // Liens directs : /calendrier?jour=2026-12-11&vue=jour (utilisés par le bot WhatsApp)
  const [params] = useSearchParams()
  const linkedDay = /^\d{4}-\d{2}-\d{2}$/.test(params.get('jour') || '') ? params.get('jour')! : null
  const linkedView = params.get('vue') === 'semaine' || params.get('vue') === 'jour' ? (params.get('vue') as 'jour' | 'semaine') : null
  const [view, setView] = useState<'jour' | 'semaine'>(linkedView || (isMobile || linkedDay ? 'jour' : 'semaine'))
  const [day, setDay] = useState(linkedDay || today)
  const [form, setForm] = useState<{ booking?: Booking; day: string; start: string; end: string } | null>(null)
  const [detail, setDetail] = useState<Booking | null>(null)
  const [now, setNow] = useState(new Date())
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])

  const week = startOfWeek(day)
  const days = view === 'semaine' ? Array.from({ length: 7 }, (_, i) => addDays(week, i)) : [day]
  const first = days[0]
  const last = days[days.length - 1]

  const [data, reload] = useLoader(async () => {
    const [bookings, plans, resources] = await Promise.all([
      fetchBookingsBetween(zurichToIso(first, '00:00'), zurichToIso(addDays(last, 1), '00:00')),
      fetchPlans(first, last),
      supabase.from('resources').select('*').eq('active', true).order('kind').order('id').then((r) => (r.data || []) as Resource[]),
    ])
    return { bookings, plans, resources }
  }, [first, last])
  useRealtime(['bookings', 'presence_plans'], reload)

  const layouts = useMemo(() => Object.fromEntries(days.map((d) => [d, layoutDay(d, data?.bookings || [])])), [data, days.join()])
  const resById = Object.fromEntries((data?.resources || []).map((r) => [r.id, r]))
  const multiRes = (data?.resources.length || 0) > 1

  // Défilement initial (une fois par période affichée) : 9h, ou plus tôt si une session commence avant
  const scrolledFor = useRef('')
  useLayoutEffect(() => {
    const el = scroller.current
    const key = `${view}:${first}`
    if (!el || !data || scrolledFor.current === key) return
    scrolledFor.current = key
    const tops = days.flatMap((d) => (layouts[d] || []).filter((s) => s.top > 0).map((s) => s.top))
    const min = Math.max(0, Math.min(9 * 60, ...tops) - 30)
    el.scrollTop = (min / 60) * HOUR_PX
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, first, data])

  function openNew(d: string, minutes: number) {
    const start = Math.min(DAY_MIN - 30, Math.round(minutes / 30) * 30)
    setForm({ day: d, start: hhmm(start), end: hhmm((start + 120) % DAY_MIN) })
  }

  const step = view === 'semaine' ? 7 : 1
  const nowMin = zurichMinutes(now.toISOString())
  const title =
    view === 'semaine'
      ? `${fmtDay(first, { day: 'numeric', month: 'short' })} – ${fmtDay(last, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="page cal-page">
      <div className="page-head">
        <div>
          <h1>Calendrier</h1>
          <p className="muted subtitle">{title}</p>
        </div>
        <div className="row wrap">
          <div className="seg">
            <button className={view === 'jour' ? 'active' : ''} onClick={() => setView('jour')}>
              Jour
            </button>
            <button className={view === 'semaine' ? 'active' : ''} onClick={() => setView('semaine')}>
              Semaine
            </button>
          </div>
          <div className="week-nav">
            <button className="btn ghost" onClick={() => setDay(addDays(day, -step))} aria-label="Précédent">
              <ChevronLeft size={18} />
            </button>
            <button className="btn ghost" onClick={() => setDay(today)}>
              Aujourd’hui
            </button>
            <button className="btn ghost" onClick={() => setDay(addDays(day, step))} aria-label="Suivant">
              <ChevronRight size={18} />
            </button>
          </div>
          <button className="btn primary" onClick={() => openNew(day < today ? today : day, Math.max(9 * 60, nowMin + 30))}>
            <Plus size={16} /> Session
          </button>
        </div>
      </div>

      {view === 'jour' && (
        <div className="day-strip">
          {Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((d) => (
            <button key={d} className={(d === day ? 'sel ' : '') + (d === today ? 'today' : '')} onClick={() => setDay(d)}>
              <span>{fmtDay(d, { weekday: 'short' })}</span>
              <b>{fmtDay(d, { day: 'numeric' })}</b>
            </button>
          ))}
        </div>
      )}

      <div className={'card cal ' + view}>
        <div className="cal-head" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => (
            <button
              key={d}
              className={'cal-dayhead' + (d === today ? ' today' : '')}
              onClick={() => {
                setDay(d)
                setView('jour')
              }}
            >
              <span>{fmtDay(d, { weekday: 'short' })}</span>
              <b>{fmtDay(d, { day: 'numeric' })}</b>
            </button>
          ))}
          <div className="cal-allday-label">Présents</div>
          {days.map((d) => {
            const plans = (data?.plans || []).filter((p) => p.day === d)
            return (
              <div key={d} className="cal-allday">
                {plans.map((p) => (
                  <span key={p.user_id} className="mini-presence" title={`${byId[p.user_id]?.display_name} · ${slotOf(p.slot)?.label}`}>
                    <Avatar p={byId[p.user_id]} size={20} />
                    {view === 'jour' && (
                      <>
                        {byId[p.user_id]?.display_name} <span className="muted">· {slotOf(p.slot)?.label}</span>
                      </>
                    )}
                  </span>
                ))}
              </div>
            )
          })}
        </div>

        <div className="cal-scroll" ref={scroller}>
          <div className="cal-grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))`, height: 24 * HOUR_PX }}>
            <div className="cal-gutter">
              {Array.from({ length: 24 }, (_, h) => (
                <span key={h} style={{ top: h * HOUR_PX }}>
                  {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                </span>
              ))}
            </div>
            {days.map((d) => (
              <div
                key={d}
                className={'cal-col' + (d === today ? ' today' : '') + (d < today ? ' past' : '')}
                style={{ backgroundSize: `100% ${HOUR_PX}px` }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  openNew(d, ((e.clientY - rect.top) / HOUR_PX) * 60)
                }}
              >
                {layouts[d]?.map((s) => {
                  const p = byId[s.b.user_id]
                  const res = resById[s.b.resource_id]
                  const height = Math.max(22, ((s.bottom - s.top) / 60) * HOUR_PX - 2)
                  const color = p?.color || res?.color || '#4f46e5'
                  return (
                    <button
                      key={s.b.id}
                      className={'cal-event cat-' + s.b.category + (s.b.user_id === me!.id ? ' mine' : '')}
                      style={{
                        top: (s.top / 60) * HOUR_PX + 1,
                        height,
                        left: `calc(${(s.lane / s.lanes) * 100}% + 2px)`,
                        width: `calc(${100 / s.lanes}% - 4px)`,
                        ['--c' as string]: color,
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        setDetail(s.b)
                      }}
                    >
                      <span className="ev-time">
                        {fmtTime(s.b.starts_at)}–{fmtTime(s.b.ends_at)}
                      </span>
                      <span className="ev-title">{bookingLabel(s.b)}</span>
                      {height > 50 && (
                        <span className="ev-meta">
                          <Avatar p={p} size={16} /> {p?.display_name}
                          {multiRes && res ? ` · ${res.name}` : ''}
                        </span>
                      )}
                    </button>
                  )
                })}
                {d === today && <div className="now-line" style={{ top: (nowMin / 60) * HOUR_PX }} />}
              </div>
            ))}
          </div>
        </div>
      </div>

      {detail && (
        <Modal title={bookingLabel(detail)} onClose={() => setDetail(null)}>
          <div className="detail">
            <div className="with-icon">
              <Clock size={15} /> {fmtDay(dayKey(new Date(detail.starts_at)), { weekday: 'long', day: 'numeric', month: 'long' })}, {fmtTime(detail.starts_at)}–
              {fmtTime(detail.ends_at)}
            </div>
            <div className="with-icon">
              <User size={15} /> Organisé par <Person p={byId[detail.user_id]} />
            </div>
            {multiRes && <div className="muted">{resById[detail.resource_id]?.name}</div>}
            {detail.title && detail.artist && <p>{detail.title}</p>}
          </div>
          {(detail.user_id === me!.id || isAdmin) && (
            <div className="row between" style={{ marginTop: 16 }}>
              <button
                className="btn danger ghost"
                onClick={async () => {
                  if (!confirm('Supprimer cette session ?')) return
                  const { error } = await supabase.from('bookings').delete().eq('id', detail.id)
                  if (error) return alert(errMsg(error))
                  setDetail(null)
                  reload()
                }}
              >
                <Trash2 size={16} /> Supprimer
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const d = dayKey(new Date(detail.starts_at))
                  setForm({ booking: detail, day: d, start: fmtTime(detail.starts_at), end: fmtTime(detail.ends_at) })
                  setDetail(null)
                }}
              >
                Modifier
              </button>
            </div>
          )}
        </Modal>
      )}

      {form && data && (
        <SessionForm
          resources={data.resources}
          initial={form}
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

const DURATIONS = [60, 120, 180, 240, 360]

function SessionForm({
  resources,
  initial,
  onClose,
  onSaved,
}: {
  resources: Resource[]
  initial: { booking?: Booking; day: string; start: string; end: string }
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const b = initial.booking
  const [category, setCategory] = useState<BookingCategory>(b?.category || 'session')
  const [artist, setArtist] = useState(b?.artist || '')
  const [title, setTitle] = useState(b?.title || '')
  const [day, setDay] = useState(initial.day)
  const [start, setStart] = useState(initial.start)
  const [end, setEnd] = useState(initial.end)
  const [resourceId, setResourceId] = useState<number>(b?.resource_id || resources.find((r) => r.kind === 'salle')?.id || resources[0]?.id)
  const [artists, setArtists] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase
      .from('bookings')
      .select('artist')
      .not('artist', 'is', null)
      .order('starts_at', { ascending: false })
      .limit(300)
      .then(({ data }) => setArtists([...new Set((data || []).map((r) => r.artist as string))]))
  }, [])

  const duration = (((toMin(end) - toMin(start)) % DAY_MIN) + DAY_MIN) % DAY_MIN || DAY_MIN

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!resourceId) return toast('Aucune salle disponible : ajoute-en une dans l’Admin', 'err')
    const endDay = toMin(end) <= toMin(start) ? addDays(day, 1) : day // ex. 22:00 → 02:00
    const row = {
      resource_id: resourceId,
      starts_at: zurichToIso(day, start),
      ends_at: zurichToIso(endDay, end),
      title: title.trim() || null,
      artist: artist.trim() || null,
      category,
    }
    setBusy(true)
    const { error } = b ? await supabase.from('bookings').update(row).eq('id', b.id) : await supabase.from('bookings').insert(row)
    setBusy(false)
    if (error) return toast(errMsg(error), 'err')
    toast(b ? 'Session modifiée' : `${bookingCategoryLabel(category)} ajoutée au calendrier`)
    onSaved()
  }

  return (
    <Modal title={b ? 'Modifier la session' : 'Nouvelle session'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="seg full">
          {BOOKING_CATEGORIES.map((c) => (
            <button type="button" key={c.id} className={category === c.id ? 'active' : ''} onClick={() => setCategory(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <label>
          {category === 'session' ? 'Artiste' : 'Avec (artiste, client…)'} <small className="muted">(optionnel)</small>
          <input value={artist} onChange={(e) => setArtist(e.target.value)} list="artists" placeholder="Degzzy" maxLength={60} autoFocus={!b} />
          <datalist id="artists">
            {artists.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </label>
        <div className="row">
          <label className="grow">
            Jour
            <input type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label>
            Début
            <input type="time" required step={900} value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Fin
            <input type="time" required step={900} value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <div className="chips">
          {DURATIONS.map((m) => (
            <button type="button" key={m} className={'chip' + (duration === m ? ' sel' : '')} onClick={() => setEnd(hhmm((toMin(start) + m) % DAY_MIN))}>
              {m / 60} h
            </button>
          ))}
          {toMin(end) <= toMin(start) && <span className="muted small">Se termine le lendemain</span>}
        </div>
        {resources.length > 1 && (
          <div className="field">
            <span>Salle / matériel</span>
            <div className="chips">
              {resources.map((r) => (
                <button type="button" key={r.id} className={'chip' + (resourceId === r.id ? ' sel' : '')} onClick={() => setResourceId(r.id)}>
                  <span className="dot" style={{ background: r.color }} /> {r.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <label>
          Notes <small className="muted">(optionnel)</small>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Enregistrement voix, mix du single…" maxLength={80} />
        </label>
        <button className="btn primary big" disabled={busy}>
          {b ? 'Enregistrer' : 'Ajouter au calendrier'}
        </button>
      </form>
    </Modal>
  )
}
