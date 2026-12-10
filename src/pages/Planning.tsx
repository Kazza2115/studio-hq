import { useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { fetchPlans } from '../lib/data'
import { addDays, dayKey, fmtDay, startOfWeek } from '../lib/format'
import { SLOTS, slotOf } from '../lib/constants'
import type { Checkin, Plan, Slot } from '../lib/types'
import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Avatar, useToast } from '../components/ui'

const CYCLE: (Slot | null)[] = [null, 'journee', 'matin', 'aprem', 'soir']

export default function Planning() {
  const { me, members } = useStudio()
  const toast = useToast()
  const today = dayKey()
  const [week, setWeek] = useState(() => startOfWeek(today))
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))

  const [data, reload] = useLoader(async () => {
    const [plans, checkins] = await Promise.all([
      fetchPlans(days[0], days[6]),
      supabase
        .from('checkins')
        .select('user_id, day')
        .gte('day', days[0])
        .lte('day', days[6])
        .then((r) => (r.data || []) as Pick<Checkin, 'user_id' | 'day'>[]),
    ])
    return { plans, checkins }
  }, [week])
  useRealtime(['presence_plans', 'checkins'], reload)

  const planOf = (uid: string, day: string) => data?.plans.find((p) => p.user_id === uid && p.day === day)
  const wasThere = (uid: string, day: string) => data?.checkins.some((c) => c.user_id === uid && c.day === day)

  async function cycle(day: string, current?: Plan) {
    const idx = CYCLE.indexOf(current?.slot ?? null)
    const next = CYCLE[(idx + 1) % CYCLE.length]
    const q = next
      ? supabase.from('presence_plans').upsert({ user_id: me!.id, day, slot: next })
      : supabase.from('presence_plans').delete().eq('user_id', me!.id).eq('day', day)
    const { error } = await q
    if (error) toast(errMsg(error), 'err')
    reload()
  }

  async function fillWeek(slot: Slot | null) {
    const workdays = days.slice(0, 5).filter((d) => d >= today)
    const { error } = slot
      ? await supabase.from('presence_plans').upsert(workdays.map((day) => ({ user_id: me!.id, day, slot })))
      : await supabase.from('presence_plans').delete().eq('user_id', me!.id).in('day', workdays)
    if (error) toast(errMsg(error), 'err')
    reload()
  }

  const ordered = [me!, ...members.filter((m) => m.id !== me!.id)]

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Présences</h1>
          <p className="muted subtitle">Qui vient au studio cette semaine</p>
        </div>
        <div className="week-nav">
          <button className="btn ghost" onClick={() => setWeek(addDays(week, -7))}>
            <ChevronLeft size={18} />
          </button>
          <button className="btn ghost" onClick={() => setWeek(startOfWeek(today))}>
            Cette semaine
          </button>
          <button className="btn ghost" onClick={() => setWeek(addDays(week, 7))}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <p className="muted small legend">
        Clique sur une case de ta ligne pour indiquer ta venue (journée, matin, après-midi, soirée).
        <span className="with-icon">
          <Check size={13} className="pos" /> = présence badgée
        </span>
      </p>

      <div className="card planning-wrap">
        <table className="planning">
          <thead>
            <tr>
              <th />
              {days.map((d) => {
                const count = data?.plans.filter((p) => p.day === d).length || 0
                return (
                  <th key={d} className={d === today ? 'today' : ''}>
                    <div>{fmtDay(d, { weekday: 'short' })}</div>
                    <div className="daynum">{fmtDay(d, { day: 'numeric' })}</div>
                    <div className="headcount">{count > 0 ? `${count} prévu${count > 1 ? 's' : ''}` : '—'}</div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {ordered.map((m) => (
              <tr key={m.id} className={m.id === me!.id ? 'mine' : ''}>
                <th>
                  <Avatar p={m} size={28} /> <span className="pl-name">{m.id === me!.id ? 'Moi' : m.display_name}</span>
                </th>
                {days.map((d) => {
                  const p = planOf(m.id, d)
                  const there = wasThere(m.id, d)
                  const mine = m.id === me!.id
                  const past = d < today
                  return (
                    <td key={d} className={(d === today ? 'today ' : '') + (p ? 'is-planned' : '')} style={p ? { ['--c' as string]: m.color } : undefined}>
                      {mine && !past ? (
                        <button className="cell-btn" onClick={() => cycle(d, p)} aria-label={`Ma présence ${d}`}>
                          {p ? <span className="slot">{slotOf(p.slot)?.short}</span> : <Plus size={16} className="plus" />}
                          {there && <Check size={13} className="tick" />}
                        </button>
                      ) : (
                        <span className="cell">
                          {p ? <span className="slot">{slotOf(p.slot)?.short}</span> : ''}
                          {there && <Check size={13} className="tick" />}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row wrap">
        <span className="muted small">Remplir ma semaine (lun.–ven.) :</span>
        {SLOTS.map((s) => (
          <button key={s.id} className="btn small" onClick={() => fillWeek(s.id)}>
            {s.label}
          </button>
        ))}
        <button className="btn small ghost" onClick={() => fillWeek(null)}>
          Tout effacer
        </button>
      </div>
    </div>
  )
}
