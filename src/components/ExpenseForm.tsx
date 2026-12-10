import { useMemo, useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useStudio } from '../lib/studio'
import { CATEGORIES } from '../lib/constants'
import { centsToInput, dayKey, money, parseMoney } from '../lib/format'
import type { Expense, Participant, SplitMode } from '../lib/types'
import { ArrowLeftRight, Paperclip, Receipt, Trash2 } from 'lucide-react'
import { Avatar, Modal, useToast } from './ui'

export interface ExpenseDraft {
  kind?: 'expense' | 'transfer'
  title?: string
  amount_cents?: number
  paid_by?: string
  to?: string
  category?: string
}

/** Calcule la répartition comme le serveur (aperçu en direct) */
function preview(amount: number, mode: SplitMode, parts: { id: string; on: boolean; weight: string; amount: string }[]) {
  const active = parts.filter((p) => p.on)
  const out: Record<string, number> = {}
  if (!amount || active.length === 0) return out
  if (mode === 'amounts') {
    active.forEach((p) => (out[p.id] = parseMoney(p.amount || '0') || 0))
    return out
  }
  const w = (p: (typeof active)[0]) => (mode === 'shares' ? Math.max(0, Number(p.weight.replace(',', '.')) || 0) : 1)
  const total = active.reduce((s, p) => s + w(p), 0)
  if (total <= 0) return out
  active.forEach((p) => (out[p.id] = Math.floor((amount * w(p)) / total)))
  let rest = amount - Object.values(out).reduce((a, b) => a + b, 0)
  const order = [...active].filter((p) => w(p) > 0).sort((a, b) => w(b) - w(a) || (a.id < b.id ? -1 : 1))
  for (let i = 0; rest > 0 && order.length; i = (i + 1) % order.length, rest--) out[order[i].id] += 1
  return out
}

export default function ExpenseForm({ expense, draft, onClose, onSaved }: { expense?: Expense; draft?: ExpenseDraft; onClose: () => void; onSaved: () => void }) {
  const { me, members, byId, settings, isAdmin } = useStudio()
  const toast = useToast()
  const editing = Boolean(expense)
  const [kind, setKind] = useState<'expense' | 'transfer'>(expense?.kind || draft?.kind || 'expense')
  const [title, setTitle] = useState(expense?.title || draft?.title || '')
  const [amount, setAmount] = useState(expense ? centsToInput(expense.amount_cents) : draft?.amount_cents ? centsToInput(draft.amount_cents) : '')
  const [paidBy, setPaidBy] = useState(expense?.paid_by || draft?.paid_by || me!.id)
  const [spentOn, setSpentOn] = useState(expense?.spent_on || dayKey())
  const [category, setCategory] = useState(expense?.category || draft?.category || 'courses')
  const [note, setNote] = useState(expense?.note || '')
  const [mode, setMode] = useState<SplitMode>(expense?.split_mode || 'equal')
  const [to, setTo] = useState(expense?.kind === 'transfer' ? expense.expense_shares[0]?.user_id : draft?.to || members.find((m) => m.id !== me!.id)?.id || '')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  // Participants : membres actifs + éventuels anciens membres présents dans la dépense
  const people = useMemo(() => {
    const ids = new Set(members.map((m) => m.id))
    expense?.expense_shares.forEach((s) => ids.add(s.user_id))
    return [...ids].map((id) => byId[id]).filter(Boolean)
  }, [members, byId, expense])

  const [parts, setParts] = useState(() =>
    people.map((p) => {
      const s = expense?.expense_shares.find((x) => x.user_id === p.id)
      return { id: p.id, on: expense ? Boolean(s) : true, weight: String(s?.weight ?? 1), amount: s ? centsToInput(s.amount_cents) : '' }
    }),
  )
  const setPart = (id: string, patch: Partial<(typeof parts)[0]>) => setParts((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)))

  const cents = parseMoney(amount)
  const prev = preview(cents, mode, parts)
  const sumAmounts = Object.values(prev).reduce((a, b) => a + b, 0)
  const amountsOk = mode !== 'amounts' || sumAmounts === cents

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!cents || isNaN(cents) || cents <= 0) return toast('Montant invalide', 'err')
    if (kind === 'expense' && !amountsOk) return toast('La somme des parts ne correspond pas au montant', 'err')
    setBusy(true)
    try {
      let receipt_path: string | undefined
      if (file) {
        const safe = file.name.replace(/[^\w.-]+/g, '_').slice(-60)
        receipt_path = `${me!.id}/${Date.now()}-${safe}`
        const up = await supabase.storage.from('receipts').upload(receipt_path, file, { contentType: file.type })
        if (up.error) throw up.error
      }
      const participants: Participant[] =
        kind === 'transfer'
          ? [{ user_id: to }]
          : parts
              .filter((p) => p.on)
              .map((p) => ({
                user_id: p.id,
                weight: Number(p.weight.replace(',', '.')) || 0,
                amount_cents: mode === 'amounts' ? parseMoney(p.amount || '0') || 0 : undefined,
              }))
      const { error } = await supabase.rpc('save_expense', {
        p: {
          id: expense?.id,
          kind,
          title: kind === 'transfer' && !title.trim() ? 'Remboursement' : title,
          amount_cents: cents,
          paid_by: paidBy,
          spent_on: spentOn,
          category: kind === 'transfer' ? 'remboursement' : category,
          note,
          split_mode: mode,
          participants,
          ...(receipt_path ? { receipt_path } : {}),
        },
      })
      if (error) throw error
      toast(editing ? 'Dépense modifiée' : kind === 'transfer' ? 'Remboursement enregistré' : 'Dépense ajoutée')
      onSaved()
    } catch (err) {
      toast(errMsg(err), 'err')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!expense || !confirm('Supprimer cette dépense ? Les soldes seront recalculés.')) return
    const { error } = await supabase.from('expenses').delete().eq('id', expense.id)
    if (error) return toast(errMsg(error), 'err')
    if (expense.receipt_path) await supabase.storage.from('receipts').remove([expense.receipt_path])
    toast('Dépense supprimée', 'info')
    onSaved()
  }

  const canDelete = expense && (expense.created_by === me!.id || expense.paid_by === me!.id || isAdmin)

  return (
    <Modal title={editing ? 'Modifier' : kind === 'transfer' ? 'Nouveau remboursement' : 'Nouvelle dépense'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!editing && (
          <div className="seg full">
            <button type="button" className={kind === 'expense' ? 'active' : ''} onClick={() => setKind('expense')}>
              <Receipt size={16} /> Dépense
            </button>
            <button type="button" className={kind === 'transfer' ? 'active' : ''} onClick={() => setKind('transfer')}>
              <ArrowLeftRight size={16} /> Remboursement
            </button>
          </div>
        )}

        <div className="row">
          <label className="grow">
            {kind === 'transfer' ? 'Libellé (optionnel)' : 'Quoi ?'}
            <input
              required={kind === 'expense'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={kind === 'transfer' ? 'Remboursement' : 'Courses, capsules de café, câbles…'}
              maxLength={80}
            />
          </label>
          <label style={{ maxWidth: 160 }}>
            Montant ({settings.currency})
            <input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className="money-input" />
          </label>
        </div>

        <div className="row">
          <label className="grow">
            {kind === 'transfer' ? 'Qui rembourse ?' : 'Payé par'}
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                  {p.id === me!.id ? ' (moi)' : ''}
                </option>
              ))}
            </select>
          </label>
          {kind === 'transfer' && (
            <label className="grow">
              À qui ?
              <select value={to} onChange={(e) => setTo(e.target.value)}>
                {people
                  .filter((p) => p.id !== paidBy)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            Date
            <input type="date" required value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
          </label>
        </div>

        {kind === 'expense' && (
          <>
            <div className="field">
              <span>Catégorie</span>
              <div className="chips">
                {CATEGORIES.filter((c) => c.id !== 'remboursement').map((c) => (
                  <button type="button" key={c.id} className={'chip' + (category === c.id ? ' sel' : '')} onClick={() => setCategory(c.id)}>
                    <c.icon size={14} /> {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="row between">
                <span>Pour qui ?</span>
                <div className="seg">
                  {(
                    [
                      ['equal', 'Parts égales'],
                      ['shares', 'Parts pondérées'],
                      ['amounts', 'Montants exacts'],
                    ] as [SplitMode, string][]
                  ).map(([m, l]) => (
                    <button type="button" key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div className="row small">
                <button type="button" className="link-btn" onClick={() => setParts((ps) => ps.map((p) => ({ ...p, on: true })))}>
                  Tout le monde
                </button>
                <button type="button" className="link-btn" onClick={() => setParts((ps) => ps.map((p) => ({ ...p, on: p.id === me!.id })))}>
                  Juste moi
                </button>
              </div>
              <ul className="split-list">
                {parts.map((p) => {
                  const prof = byId[p.id]
                  return (
                    <li key={p.id} className={p.on ? '' : 'off'}>
                      <label className="check">
                        <input type="checkbox" checked={p.on} onChange={(e) => setPart(p.id, { on: e.target.checked })} />
                        <Avatar p={prof} size={26} /> {prof?.display_name}
                      </label>
                      {p.on && mode === 'shares' && (
                        <input className="mini" inputMode="decimal" value={p.weight} onChange={(e) => setPart(p.id, { weight: e.target.value })} aria-label="Parts" />
                      )}
                      {p.on && mode === 'amounts' && (
                        <input className="mini" inputMode="decimal" value={p.amount} placeholder="0.00" onChange={(e) => setPart(p.id, { amount: e.target.value })} aria-label="Montant" />
                      )}
                      <span className="share-preview">{p.on && prev[p.id] !== undefined ? money(prev[p.id], settings.currency) : '—'}</span>
                    </li>
                  )
                })}
              </ul>
              {mode === 'amounts' && cents > 0 && (
                <div className={'alert ' + (amountsOk ? 'ok' : 'err')}>
                  {amountsOk ? 'La répartition est complète' : `Reste à répartir : ${money(cents - sumAmounts, settings.currency)}`}
                </div>
              )}
            </div>
          </>
        )}

        <div className="row">
          <label className="grow">
            Note <small className="muted">(optionnel)</small>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          </label>
          <label className="file-label">
            <Paperclip size={16} /> {file ? file.name.slice(0, 18) : expense?.receipt_path ? 'Remplacer le justificatif' : 'Justificatif'}
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} hidden />
          </label>
        </div>

        <div className="row between">
          {canDelete ? (
            <button type="button" className="btn danger ghost" onClick={remove}>
              <Trash2 size={16} /> Supprimer
            </button>
          ) : (
            <span />
          )}
          <button className="btn primary big" disabled={busy}>
            {busy ? '…' : editing ? 'Enregistrer' : 'Ajouter'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
