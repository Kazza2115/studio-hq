export interface Transfer {
  from: string
  to: string
  cents: number
}

/**
 * Propose le minimum (glouton) de virements pour remettre tous les soldes à zéro.
 * balance > 0 : on doit de l'argent à la personne ; < 0 : elle doit de l'argent.
 */
export function settle(balances: { user_id: string; balance_cents: number }[]): Transfer[] {
  const cred = balances.filter((b) => b.balance_cents > 0).map((b) => ({ id: b.user_id, v: b.balance_cents }))
  const debt = balances.filter((b) => b.balance_cents < 0).map((b) => ({ id: b.user_id, v: -b.balance_cents }))
  const out: Transfer[] = []
  cred.sort((a, b) => b.v - a.v)
  debt.sort((a, b) => b.v - a.v)
  let i = 0
  let j = 0
  while (i < debt.length && j < cred.length) {
    const amount = Math.min(debt[i].v, cred[j].v)
    if (amount > 0) out.push({ from: debt[i].id, to: cred[j].id, cents: amount })
    debt[i].v -= amount
    cred[j].v -= amount
    if (debt[i].v === 0) i++
    if (cred[j].v === 0) j++
  }
  return out
}
