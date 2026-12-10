import { useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { useLoader, useRealtime, useStudio } from '../lib/studio'
import { CATEGORIES, categoryOf } from '../lib/constants'
import { addDays, dayKey, fmtDay, fmtMonth, money, monthKey, parseMoney } from '../lib/format'
import { settle } from '../lib/settle'
import type { Expense, Recurring, ShoppingItem } from '../lib/types'
import ExpenseForm, { type ExpenseDraft } from '../components/ExpenseForm'
import { ArrowLeftRight, BarChart3, Check, Download, List, Pause, Paperclip, Play, Plus, Receipt, Repeat, Scale, Share2, ShoppingCart, Trash2 } from 'lucide-react'
import { Avatar, CategoryIcon, Empty, Modal, Tabs, useToast } from '../components/ui'

type Tab = 'liste' | 'soldes' | 'stats' | 'recurrentes' | 'courses'

export default function Expenses() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'liste'
  const setTab = (t: Tab) => setParams(t === 'liste' ? {} : { tab: t }, { replace: true })
  const { me, settings } = useStudio()
  const [form, setForm] = useState<{ expense?: Expense; draft?: ExpenseDraft } | null>(null)

  const [data, reload] = useLoader(async () => {
    const [ex, bal] = await Promise.all([
      supabase.from('expenses').select('*, expense_shares(*)').order('spent_on', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('balances').select('*'),
    ])
    if (ex.error) throw ex.error
    return {
      expenses: (ex.data || []) as Expense[],
      balances: (bal.data || []) as { user_id: string; paid_cents: number; owed_cents: number; balance_cents: number }[],
    }
  }, [])
  useRealtime(['expenses'], reload)

  const myBalance = data?.balances.find((b) => b.user_id === me!.id)?.balance_cents || 0
  const month = monthKey(dayKey())
  const monthTotal = (data?.expenses || []).filter((e) => e.kind === 'expense' && monthKey(e.spent_on) === month).reduce((s, e) => s + e.amount_cents, 0)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Dépenses</h1>
          <p className="muted subtitle">Comptes partagés du studio</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setForm({ draft: { kind: 'transfer' } })}>
            <ArrowLeftRight size={16} /> Remboursement
          </button>
          <button className="btn primary" onClick={() => setForm({})}>
            <Plus size={16} /> Dépense
          </button>
        </div>
      </div>

      <div className="grid-3 compact">
        <div className="card stat-card">
          <div className="stat-label">Mon solde</div>
          <div className={'stat-value ' + (myBalance >= 0 ? 'pos' : 'neg')}>{money(myBalance, settings.currency, true)}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Dépensé en {fmtMonth(month).split(' ')[0].toLowerCase()}</div>
          <div className="stat-value">{money(monthTotal, settings.currency)}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Total depuis le début</div>
          <div className="stat-value">
            {money(
              (data?.expenses || []).filter((e) => e.kind === 'expense').reduce((s, e) => s + e.amount_cents, 0),
              settings.currency,
            )}
          </div>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'liste', label: 'Historique', icon: <List size={15} /> },
          { id: 'soldes', label: 'Soldes', icon: <Scale size={15} /> },
          { id: 'stats', label: 'Statistiques', icon: <BarChart3 size={15} /> },
          { id: 'recurrentes', label: 'Récurrentes', icon: <Repeat size={15} /> },
          { id: 'courses', label: 'Courses', icon: <ShoppingCart size={15} /> },
        ]}
      />

      {tab === 'liste' && <ExpenseList expenses={data?.expenses || []} onOpen={(e) => setForm({ expense: e })} />}
      {tab === 'soldes' && <Balances balances={data?.balances || []} onDone={reload} />}
      {tab === 'stats' && <Stats expenses={data?.expenses || []} />}
      {tab === 'recurrentes' && <RecurringTab onChange={reload} />}
      {tab === 'courses' && <Shopping onBought={(draft) => setForm({ draft })} />}

      {form && (
        <ExpenseForm
          expense={form.expense}
          draft={form.draft}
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

/* ------------------------------------------------------------------ */
function ExpenseList({ expenses, onOpen }: { expenses: Expense[]; onOpen: (e: Expense) => void }) {
  const { me, byId, settings } = useStudio()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [who, setWho] = useState('')

  const filtered = expenses.filter(
    (e) =>
      (!q || (e.title + ' ' + (e.note || '')).toLowerCase().includes(q.toLowerCase())) &&
      (!cat || e.category === cat) &&
      (!who || e.paid_by === who || e.expense_shares.some((s) => s.user_id === who)),
  )
  const groups = useMemo(() => {
    const g: Record<string, Expense[]> = {}
    filtered.forEach((e) => (g[monthKey(e.spent_on)] ||= []).push(e))
    return Object.entries(g)
  }, [filtered])

  async function openReceipt(path: string) {
    const { data } = await supabase.storage.from('receipts').createSignedUrl(path, 300)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  function exportCsv() {
    const rows = [['Date', 'Type', 'Titre', 'Catégorie', 'Montant', 'Payé par', 'Participants', 'Note']]
    filtered.forEach((e) =>
      rows.push([
        e.spent_on,
        e.kind === 'transfer' ? 'Remboursement' : 'Dépense',
        e.title,
        categoryOf(e.category).label,
        (e.amount_cents / 100).toFixed(2),
        byId[e.paid_by]?.display_name || '?',
        e.expense_shares.map((s) => `${byId[s.user_id]?.display_name || '?'}: ${(s.amount_cents / 100).toFixed(2)}`).join(' | '),
        e.note || '',
      ]),
    )
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `depenses-studio-${dayKey()}.csv`
    a.click()
  }

  return (
    <>
      <div className="filters">
        <input placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Toutes catégories</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Tout le monde</option>
          {Object.values(byId)
            .filter((p) => p.role !== 'kiosk')
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.display_name}
              </option>
            ))}
        </select>
        <button className="btn ghost" onClick={exportCsv} title="Exporter en CSV (Excel)">
          <Download size={16} /> CSV
        </button>
      </div>

      {groups.length === 0 && <Empty>Aucune dépense pour l’instant.</Empty>}
      {groups.map(([m, list]) => (
        <section key={m} className="card month-group">
          <h3 className="row between">
            <span>{fmtMonth(m)}</span>
            <span className="muted">
              {money(
                list.filter((e) => e.kind === 'expense').reduce((s, e) => s + e.amount_cents, 0),
                settings.currency,
              )}
            </span>
          </h3>
          <ul className="expense-list">
            {list.map((e) => {
              const myShare = e.expense_shares.find((s) => s.user_id === me!.id)?.amount_cents || 0
              const impact = (e.paid_by === me!.id ? e.amount_cents : 0) - myShare
              const transfer = e.kind === 'transfer'
              return (
                <li key={e.id} onClick={() => onOpen(e)} className={transfer ? 'transfer' : ''}>
                  <CategoryIcon id={e.category} />
                  <div className="grow">
                    <div className="ex-title">
                      {transfer ? (
                        <>
                          {byId[e.paid_by]?.display_name} → {byId[e.expense_shares[0]?.user_id]?.display_name}
                        </>
                      ) : (
                        e.title
                      )}
                      {e.recurring_id && <Repeat size={13} className="muted" aria-label="Récurrente" />}
                      {e.receipt_path && (
                        <button
                          className="link-btn"
                          onClick={(ev) => {
                            ev.stopPropagation()
                            openReceipt(e.receipt_path!)
                          }}
                        >
                          <Paperclip size={14} />
                        </button>
                      )}
                    </div>
                    <div className="muted small">
                      {fmtDay(e.spent_on)} · {transfer ? 'remboursement' : <>payé par {e.paid_by === me!.id ? 'toi' : byId[e.paid_by]?.display_name}</>}
                      {!transfer && ` · ${e.expense_shares.length} pers.`}
                    </div>
                  </div>
                  <div className="right">
                    <div className="ex-amount">{money(e.amount_cents, settings.currency)}</div>
                    {impact !== 0 && <div className={'small ' + (impact > 0 ? 'pos' : 'neg')}>{money(impact, settings.currency, true)}</div>}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}

/* ------------------------------------------------------------------ */
function Balances({ balances, onDone }: { balances: { user_id: string; paid_cents: number; owed_cents: number; balance_cents: number }[]; onDone: () => void }) {
  const { me, byId, settings } = useStudio()
  const toast = useToast()
  const visible = balances.filter((b) => byId[b.user_id] && (byId[b.user_id].active || b.balance_cents !== 0))
  const max = Math.max(1, ...visible.map((b) => Math.abs(b.balance_cents)))
  const transfers = settle(visible)
  const [busy, setBusy] = useState<string | null>(null)

  async function markPaid(t: { from: string; to: string; cents: number }) {
    const key = t.from + t.to
    if (!confirm(`Confirmer que ${byId[t.from]?.display_name} a remboursé ${money(t.cents, settings.currency)} à ${byId[t.to]?.display_name} ?`)) return
    setBusy(key)
    const { error } = await supabase.rpc('save_expense', {
      p: { kind: 'transfer', title: 'Remboursement', amount_cents: t.cents, paid_by: t.from, participants: [{ user_id: t.to }] },
    })
    setBusy(null)
    if (error) return toast(errMsg(error), 'err')
    toast('Remboursement enregistré')
    onDone()
  }

  function shareText() {
    const lines = [
      `Comptes ${settings.studio_name} (${fmtDay(dayKey(), { day: 'numeric', month: 'long' })})`,
      ...visible.map((b) => `${byId[b.user_id]?.display_name} : ${money(b.balance_cents, settings.currency, true)}`),
      '',
      transfers.length ? 'Pour équilibrer :' : 'Tout est équilibré.',
      ...transfers.map((t) => `• ${byId[t.from]?.display_name} → ${byId[t.to]?.display_name} : ${money(t.cents, settings.currency)}`),
    ].join('\n')
    if (navigator.share) navigator.share({ text: lines }).catch(() => undefined)
    else navigator.clipboard.writeText(lines).then(() => toast('Récapitulatif copié', 'info'))
  }

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Soldes</h2>
        <ul className="balance-bars">
          {visible
            .sort((a, b) => b.balance_cents - a.balance_cents)
            .map((b) => {
              const p = byId[b.user_id]
              const w = (Math.abs(b.balance_cents) / max) * 50
              return (
                <li key={b.user_id} className={b.user_id === me!.id ? 'mine' : ''}>
                  <div className="bb-name">
                    <Avatar p={p} size={26} /> {p?.display_name}
                  </div>
                  <div className="bb-track">
                    <div
                      className={'bb-bar ' + (b.balance_cents >= 0 ? 'pos' : 'neg')}
                      style={b.balance_cents >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                    />
                  </div>
                  <div className={'bb-val ' + (b.balance_cents >= 0 ? 'pos' : 'neg')}>{money(b.balance_cents, settings.currency, true)}</div>
                </li>
              )
            })}
        </ul>
        <p className="muted small">Positif = on lui doit de l’argent · Négatif = doit rembourser. Payé − part de chaque dépense.</p>
      </section>
      <section className="card">
        <h2>Remboursements suggérés</h2>
        {transfers.length === 0 ? (
          <Empty icon={<Check size={22} />}>Tous les comptes sont équilibrés.</Empty>
        ) : (
          <ul className="list transfers">
            {transfers.map((t) => (
              <li key={t.from + t.to} className={t.from === me!.id || t.to === me!.id ? 'mine' : ''}>
                <Avatar p={byId[t.from]} size={30} />
                <div className="grow">
                  <b>{t.from === me!.id ? 'Tu dois' : `${byId[t.from]?.display_name} doit`}</b> {money(t.cents, settings.currency)}{' '}
                  {t.to === me!.id ? 'à toi' : `à ${byId[t.to]?.display_name}`}
                </div>
                <Avatar p={byId[t.to]} size={30} />
                <button className="btn small" disabled={busy === t.from + t.to} onClick={() => markPaid(t)}>
                  <Check size={14} /> Réglé
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="btn ghost" onClick={shareText}>
          <Share2 size={16} /> Partager le récapitulatif
        </button>
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
function Stats({ expenses }: { expenses: Expense[] }) {
  const { byId, settings } = useStudio()
  const months = useMemo(() => {
    const out: string[] = []
    let d = dayKey()
    for (let i = 0; i < 6; i++) {
      const m = monthKey(d)
      out.unshift(m)
      d = addDays(m + '-01', -1)
    }
    return out
  }, [])
  const [month, setMonth] = useState(months[months.length - 1])
  const real = expenses.filter((e) => e.kind === 'expense')
  const inMonth = real.filter((e) => monthKey(e.spent_on) === month)
  const total = inMonth.reduce((s, e) => s + e.amount_cents, 0)

  const byCat = CATEGORIES.map((c) => ({ c, v: inMonth.filter((e) => e.category === c.id).reduce((s, e) => s + e.amount_cents, 0) }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
  const byPayer = Object.entries(
    inMonth.reduce<Record<string, number>>((acc, e) => ((acc[e.paid_by] = (acc[e.paid_by] || 0) + e.amount_cents), acc), {}),
  ).sort((a, b) => b[1] - a[1])
  const byConsumer = Object.entries(
    inMonth.reduce<Record<string, number>>((acc, e) => {
      e.expense_shares.forEach((s) => (acc[s.user_id] = (acc[s.user_id] || 0) + s.amount_cents))
      return acc
    }, {}),
  ).sort((a, b) => b[1] - a[1])
  const perMonth = months.map((m) => ({ m, v: real.filter((e) => monthKey(e.spent_on) === m).reduce((s, e) => s + e.amount_cents, 0) }))
  const maxMonth = Math.max(1, ...perMonth.map((x) => x.v))
  const biggest = [...inMonth].sort((a, b) => b.amount_cents - a.amount_cents)[0]

  return (
    <>
      <section className="card">
        <h2>6 derniers mois</h2>
        <div className="month-bars">
          {perMonth.map((x) => (
            <button key={x.m} className={'mb' + (x.m === month ? ' sel' : '')} onClick={() => setMonth(x.m)}>
              <span className="mb-val">{x.v ? Math.round(x.v / 100) : ''}</span>
              <span className="mb-bar" style={{ height: `${(x.v / maxMonth) * 100}%` }} />
              <span className="mb-label">{fmtMonth(x.m).slice(0, 4)}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="grid-2">
        <section className="card">
          <h2>
            {fmtMonth(month)} · {money(total, settings.currency)}
          </h2>
          {byCat.length === 0 ? (
            <Empty>Aucune dépense ce mois-ci.</Empty>
          ) : (
            <ul className="hbars">
              {byCat.map(({ c, v }) => (
                <li key={c.id}>
                  <span className="hb-label">
                    <c.icon size={14} style={{ color: c.color }} /> {c.label}
                  </span>
                  <span className="hb-track">
                    <span className="hb-bar" style={{ width: `${(v / total) * 100}%`, background: c.color }} />
                  </span>
                  <span className="hb-val">{money(v, settings.currency)}</span>
                </li>
              ))}
            </ul>
          )}
          {biggest && (
            <p className="muted small">
              Plus grosse dépense : <b>{biggest.title}</b> ({money(biggest.amount_cents, settings.currency)})
            </p>
          )}
        </section>
        <section className="card">
          <h2>Payé / consommé</h2>
          <table className="table">
            <thead>
              <tr>
                <th />
                <th>A payé</th>
                <th>Sa part</th>
              </tr>
            </thead>
            <tbody>
              {[...new Set([...byPayer.map((x) => x[0]), ...byConsumer.map((x) => x[0])])].map((id) => (
                <tr key={id}>
                  <td>
                    <Avatar p={byId[id]} size={22} /> {byId[id]?.display_name}
                  </td>
                  <td>{money(byPayer.find((x) => x[0] === id)?.[1] || 0, settings.currency)}</td>
                  <td>{money(byConsumer.find((x) => x[0] === id)?.[1] || 0, settings.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
function RecurringTab({ onChange }: { onChange: () => void }) {
  const { me, members, byId, settings, isAdmin } = useStudio()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [list, reload] = useLoader(async () => {
    const { data } = await supabase.from('recurring_expenses').select('*').order('title')
    return (data || []) as Recurring[]
  }, [])
  const [f, setF] = useState({ title: '', amount: '', paid_by: me!.id, category: 'loyer', day: 1, who: members.map((m) => m.id) })

  async function create(e: FormEvent) {
    e.preventDefault()
    const cents = parseMoney(f.amount)
    if (!cents || isNaN(cents)) return toast('Montant invalide', 'err')
    if (f.who.length === 0) return toast('Choisis au moins une personne', 'err')
    const today = dayKey()
    const thisMonth = `${today.slice(0, 7)}-${String(f.day).padStart(2, '0')}`
    const next = thisMonth >= today ? thisMonth : `${monthKey(addDays(today.slice(0, 7) + '-28', 7))}-${String(f.day).padStart(2, '0')}`
    const { error } = await supabase.from('recurring_expenses').insert({
      title: f.title,
      amount_cents: cents,
      paid_by: f.paid_by,
      category: f.category,
      split_mode: 'equal',
      participants: f.who.map((user_id) => ({ user_id })),
      day_of_month: f.day,
      next_date: next,
    })
    if (error) return toast(errMsg(error), 'err')
    toast('Dépense récurrente créée')
    setOpen(false)
    reload()
    await supabase.rpc('generate_recurring')
    onChange()
  }

  async function toggle(r: Recurring) {
    const { error } = await supabase.from('recurring_expenses').update({ active: !r.active }).eq('id', r.id)
    if (error) toast(errMsg(error), 'err')
    reload()
  }
  async function remove(r: Recurring) {
    if (!confirm(`Supprimer « ${r.title} » ? (les dépenses déjà créées restent)`)) return
    const { error } = await supabase.from('recurring_expenses').delete().eq('id', r.id)
    if (error) toast(errMsg(error), 'err')
    reload()
  }

  return (
    <section className="card">
      <div className="row between">
        <h2>Dépenses récurrentes</h2>
        <button className="btn primary" onClick={() => setOpen(true)}>
          <Plus size={16} /> Ajouter
        </button>
      </div>
      <p className="muted small">Loyer, internet, abonnements, assurances : elles sont ajoutées automatiquement chaque mois, à parts égales.</p>
      {list?.length === 0 && <Empty>Aucune dépense récurrente.</Empty>}
      <ul className="list">
        {list?.map((r) => (
          <li key={r.id} className={r.active ? '' : 'off'}>
            <CategoryIcon id={r.category} />
            <div className="grow">
              <b>{r.title}</b> · {money(r.amount_cents, settings.currency)} / mois
              <div className="muted small">
                Le {r.day_of_month} du mois · payé par {byId[r.paid_by]?.display_name} · {r.participants.length} pers. · prochaine : {fmtDay(r.next_date)}
              </div>
            </div>
            {(isAdmin || r.paid_by === me!.id) && (
              <>
                <button className="btn small ghost" onClick={() => toggle(r)}>
                  {r.active ? <Pause size={14} /> : <Play size={14} />} {r.active ? 'Suspendre' : 'Reprendre'}
                </button>
                <button className="icon-btn" onClick={() => remove(r)} aria-label="Supprimer">
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {open && (
        <Modal title="Nouvelle dépense récurrente" onClose={() => setOpen(false)}>
          <form className="form" onSubmit={create}>
            <div className="row">
              <label className="grow">
                Quoi ?
                <input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Loyer, Internet…" />
              </label>
              <label style={{ maxWidth: 150 }}>
                Montant / mois
                <input required inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0.00" />
              </label>
            </div>
            <div className="row">
              <label className="grow">
                Payé par
                <select value={f.paid_by} onChange={(e) => setF({ ...f, paid_by: e.target.value })}>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Jour du mois
                <input type="number" min={1} max={28} value={f.day} onChange={(e) => setF({ ...f, day: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })} />
              </label>
            </div>
            <div className="field">
              <span>Catégorie</span>
              <div className="chips">
                {CATEGORIES.filter((c) => c.id !== 'remboursement').map((c) => (
                  <button type="button" key={c.id} className={'chip' + (f.category === c.id ? ' sel' : '')} onClick={() => setF({ ...f, category: c.id })}>
                    <c.icon size={14} /> {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span>Partagé entre</span>
              <div className="chips">
                {members.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    className={'chip' + (f.who.includes(m.id) ? ' sel' : '')}
                    onClick={() => setF({ ...f, who: f.who.includes(m.id) ? f.who.filter((x) => x !== m.id) : [...f.who, m.id] })}
                  >
                    {m.display_name}
                  </button>
                ))}
              </div>
            </div>
            <button className="btn primary big">Créer</button>
          </form>
        </Modal>
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ */
function Shopping({ onBought }: { onBought: (d: ExpenseDraft) => void }) {
  const { me, byId } = useStudio()
  const toast = useToast()
  const [label, setLabel] = useState('')
  const [items, reload] = useLoader(async () => {
    const { data } = await supabase.from('shopping_items').select('*').order('done_at', { nullsFirst: true }).order('created_at', { ascending: false }).limit(80)
    return (data || []) as ShoppingItem[]
  }, [])
  useRealtime(['shopping_items'], reload)

  const todo = (items || []).filter((i) => !i.done_at)
  const done = (items || []).filter((i) => i.done_at)
  const mineDone = done.filter((i) => i.done_by === me!.id && i.done_at && dayKey(new Date(i.done_at)) === dayKey())

  async function add(e: FormEvent) {
    e.preventDefault()
    const v = label.trim()
    if (!v) return
    const { error } = await supabase.from('shopping_items').insert({ label: v })
    if (error) return toast(errMsg(error), 'err')
    setLabel('')
    reload()
  }
  async function toggle(i: ShoppingItem) {
    const { error } = await supabase
      .from('shopping_items')
      .update(i.done_at ? { done_at: null, done_by: null } : { done_at: new Date().toISOString(), done_by: me!.id })
      .eq('id', i.id)
    if (error) toast(errMsg(error), 'err')
    reload()
  }
  async function clearDone() {
    const { error } = await supabase.from('shopping_items').delete().not('done_at', 'is', null)
    if (error) toast(errMsg(error), 'err')
    reload()
  }

  return (
    <div className="grid-2">
      <section className="card">
        <h2>À acheter</h2>
        <form className="row" onSubmit={add}>
          <input className="grow" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Café, papier toilette, piles AA…" maxLength={60} />
          <button className="btn primary">Ajouter</button>
        </form>
        {todo.length === 0 ? (
          <Empty>Rien à acheter pour le moment.</Empty>
        ) : (
          <ul className="shop-list">
            {todo.map((i) => (
              <li key={i.id}>
                <label className="check">
                  <input type="checkbox" checked={false} onChange={() => toggle(i)} /> {i.label}
                </label>
                <Avatar p={byId[i.added_by || '']} size={20} title={`Ajouté par ${byId[i.added_by || '']?.display_name}`} />
              </li>
            ))}
          </ul>
        )}
        {mineDone.length > 0 && (
          <button
            className="btn"
            onClick={() =>
              onBought({
                kind: 'expense',
                title: mineDone
                  .map((i) => i.label)
                  .join(', ')
                  .slice(0, 80),
                category: 'courses',
              })
            }
          >
            <Receipt size={16} /> Créer la dépense pour mes achats
          </button>
        )}
      </section>
      <section className="card">
        <h2>Acheté</h2>
        {done.length === 0 ? (
          <Empty>Coche un article une fois acheté.</Empty>
        ) : (
          <ul className="shop-list done">
            {done.map((i) => (
              <li key={i.id}>
                <label className="check">
                  <input type="checkbox" checked onChange={() => toggle(i)} /> {i.label}
                </label>
                <span className="muted small">
                  {byId[i.done_by || '']?.display_name} · {i.done_at && fmtDay(dayKey(new Date(i.done_at)), { day: 'numeric', month: 'short' })}
                </span>
              </li>
            ))}
          </ul>
        )}
        {done.length > 0 && (
          <button className="btn ghost small" onClick={clearDone}>
            Vider la liste des achats
          </button>
        )}
      </section>
    </div>
  )
}
