import type Anthropic from '@anthropic-ai/sdk'
import { act, db, studio, type Member } from './db.js'
import { config } from './config.js'
import { addDays, chf, dayKey, fmt, zurichToIso } from './time.js'
import { artistStats, spotifyChart } from './music.js'

type Tool = Anthropic.Beta.Messages.BetaTool

const SLOTS = ['journee', 'matin', 'aprem', 'soir']
const CATEGORIES = ['courses', 'bouffe', 'boissons', 'loyer', 'abos', 'matos', 'deco', 'menage', 'transport', 'fete', 'autre']

const day = { type: 'string', description: 'Date au format AAAA-MM-JJ' } as const
const localTime = { type: 'string', description: 'Date et heure locales (Zurich) au format AAAA-MM-JJTHH:MM' } as const

export const TOOLS: Tool[] = [
  {
    name: 'qui_est_au_studio',
    description: 'Qui est au studio en ce moment (présences badgées), qui est déjà parti et qui est prévu aujourd’hui.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'voir_planning',
    description: 'Présences prévues (planning) entre deux dates incluses.',
    input_schema: { type: 'object', properties: { du: day, au: day }, required: ['du', 'au'], additionalProperties: false },
  },
  {
    name: 'definir_ma_presence',
    description: 'Indique (ou efface) la venue prévue de l’auteur du message un jour donné.',
    input_schema: {
      type: 'object',
      properties: { jour: day, creneau: { type: 'string', enum: [...SLOTS, 'aucun'], description: 'journee, matin, aprem, soir, ou aucun pour effacer' } },
      required: ['jour', 'creneau'],
      additionalProperties: false,
    },
  },
  {
    name: 'badger',
    description: 'Badge l’arrivée ou le départ de l’auteur du message (comme le bouton de l’appli).',
    input_schema: { type: 'object', properties: { sens: { type: 'string', enum: ['arrivee', 'depart'] } }, required: ['sens'], additionalProperties: false },
  },
  {
    name: 'voir_reservations',
    description:
      'Sessions et réservations du calendrier entre deux dates incluses (avec leurs identifiants). ' +
      'Filtre optionnel par artiste, ex. « prochaine session avec Degzzy » → du = aujourd’hui, au = dans 3 mois, artiste = Degzzy.',
    input_schema: {
      type: 'object',
      properties: { du: day, au: day, artiste: { type: 'string', description: 'Nom (ou partie du nom) de l’artiste' } },
      required: ['du', 'au'],
      additionalProperties: false,
    },
  },
  {
    name: 'reserver',
    description:
      'Ajoute une session (ou réunion, shooting…) au calendrier du studio, au nom de l’auteur du message. ' +
      'Ex. « session demain 16h avec Degzzy » → type session, artiste Degzzy. Échoue si le créneau est déjà pris.',
    input_schema: {
      type: 'object',
      properties: {
        debut: localTime,
        fin: localTime,
        type: { type: 'string', enum: ['session', 'reunion', 'shooting', 'autre'], description: 'session par défaut' },
        artiste: { type: 'string', description: 'Artiste ou client concerné (optionnel)' },
        notes: { type: 'string', description: 'Précisions (optionnel), ex. « voix du single »' },
        ressource_id: { type: 'integer', description: 'Salle ou matériel (par défaut : la salle du studio)' },
      },
      required: ['debut', 'fin'],
      additionalProperties: false,
    },
  },
  {
    name: 'modifier_session',
    description:
      'Déplace ou modifie une session existante (horaires, artiste, notes, type). Seulement celles de l’auteur, sauf s’il est admin. ' +
      'Utilise voir_reservations pour trouver l’identifiant. Pour « décaler à 18h », garde la même durée.',
    input_schema: {
      type: 'object',
      properties: {
        reservation_id: { type: 'integer' },
        debut: localTime,
        fin: localTime,
        artiste: { type: 'string' },
        notes: { type: 'string' },
        type: { type: 'string', enum: ['session', 'reunion', 'shooting', 'autre'] },
      },
      required: ['reservation_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'annuler_reservation',
    description: 'Annule une réservation (seulement celles de l’auteur, sauf s’il est admin). Utilise voir_reservations pour trouver l’identifiant.',
    input_schema: { type: 'object', properties: { reservation_id: { type: 'integer' } }, required: ['reservation_id'], additionalProperties: false },
  },
  {
    name: 'ajouter_depense',
    description:
      'Enregistre une dépense partagée. Par défaut : payée par l’auteur du message, répartie à parts égales entre tous les membres actifs. ' +
      'Pour des montants différents par personne, utilise parts_montants (la somme doit égaler le montant).',
    input_schema: {
      type: 'object',
      properties: {
        titre: { type: 'string' },
        montant: { type: 'number', description: 'Montant total en francs (ex. 24.50)' },
        payeur_id: { type: 'string', description: 'Identifiant du membre qui a payé (par défaut l’auteur)' },
        participants_ids: { type: 'array', items: { type: 'string' }, description: 'Membres concernés, parts égales (par défaut tous)' },
        parts_montants: {
          type: 'array',
          description: 'Montants exacts par personne (remplace participants_ids)',
          items: { type: 'object', properties: { membre_id: { type: 'string' }, montant: { type: 'number' } }, required: ['membre_id', 'montant'], additionalProperties: false },
        },
        categorie: { type: 'string', enum: CATEGORIES },
        date: day,
      },
      required: ['titre', 'montant', 'categorie'],
      additionalProperties: false,
    },
  },
  {
    name: 'enregistrer_remboursement',
    description: 'Enregistre qu’un membre en a remboursé un autre (virement, TWINT, espèces…).',
    input_schema: {
      type: 'object',
      properties: { de_id: { type: 'string' }, a_id: { type: 'string' }, montant: { type: 'number', description: 'En francs' } },
      required: ['de_id', 'a_id', 'montant'],
      additionalProperties: false,
    },
  },
  {
    name: 'voir_soldes',
    description: 'Soldes de chacun et remboursements suggérés pour tout équilibrer (qui doit combien à qui).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'dernieres_depenses',
    description: 'Les dernières dépenses enregistrées.',
    input_schema: { type: 'object', properties: { nombre: { type: 'integer', minimum: 1, maximum: 30 } }, additionalProperties: false },
  },
  {
    name: 'supprimer_depense',
    description:
      'Supprime une dépense ou un remboursement enregistré par erreur (seulement si l’auteur l’a ajouté ou payé, ou s’il est admin). ' +
      'Trouve l’identifiant avec dernieres_depenses et confirme de quelle dépense il s’agit si c’est ambigu.',
    input_schema: { type: 'object', properties: { depense_id: { type: 'string' } }, required: ['depense_id'], additionalProperties: false },
  },
  {
    name: 'stats_depenses',
    description: 'Statistiques des dépenses d’un mois : total, par catégorie, qui a payé combien, part de chacun.',
    input_schema: { type: 'object', properties: { mois: { type: 'string', description: 'AAAA-MM' } }, required: ['mois'], additionalProperties: false },
  },
  {
    name: 'depenses_recurrentes',
    description: 'Liste des dépenses récurrentes (loyer, internet, abonnements…) avec montant, payeur et prochaine échéance.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'historique_presences',
    description: 'Présences réellement badgées entre deux dates : jours et heures passés au studio par personne.',
    input_schema: { type: 'object', properties: { du: day, au: day }, required: ['du', 'au'], additionalProperties: false },
  },
  {
    name: 'infos_studio',
    description:
      'Infos générales : nom du studio, adresse du site, membres et leurs rôles (admins), salles et matériel, ' +
      'lien d’inscription pour un nouveau membre (aucun code nécessaire).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'stats_artiste',
    description:
      'Statistiques musicales d’un artiste : auditeurs mensuels Spotify, streams Spotify (total, par jour, par titre), ' +
      'vues YouTube et top clips, fans Deezer, top titres et dernières sorties. ' +
      'Paramètre titre pour les streams d’un morceau précis. Si l’artiste est introuvable, cherche son lien Spotify sur le web et repasse-le dans artiste.',
    input_schema: {
      type: 'object',
      properties: {
        artiste: { type: 'string', description: 'Nom de l’artiste, ou lien open.spotify.com/artist/…' },
        titre: { type: 'string', description: 'Titre d’un morceau (optionnel)' },
      },
      required: ['artiste'],
      additionalProperties: false,
    },
  },
  {
    name: 'classement_spotify',
    description: 'Classement Spotify d’un pays (top titres du jour ou de la semaine, avec streams). Pays : suisse, france, belgique, canada, monde, usa, uk…',
    input_schema: {
      type: 'object',
      properties: {
        pays: { type: 'string' },
        periode: { type: 'string', enum: ['jour', 'semaine'] },
        nombre: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['pays'],
      additionalProperties: false,
    },
  },
  {
    name: 'stats_sessions',
    description:
      'Statistiques des sessions du studio sur une période : nombre et heures de sessions, par artiste, par membre, ' +
      'par type et par jour de la semaine, taux d’occupation, prochaines sessions.',
    input_schema: { type: 'object', properties: { du: day, au: day }, required: ['du', 'au'], additionalProperties: false },
  },
  {
    name: 'liste_de_courses',
    description: 'Consulte la liste de courses, y ajoute un article, ou marque un article comme acheté.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['voir', 'ajouter', 'acheter'] },
        article: { type: 'string', description: 'Libellé à ajouter (action ajouter)' },
        article_id: { type: 'integer', description: 'Identifiant de l’article acheté (action acheter)' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
]

const cents = (francs: number) => {
  const c = Math.round(Number(francs) * 100)
  if (!Number.isFinite(c) || c <= 0) throw new Error('Montant invalide')
  return c
}

/** Exécute un outil pour le compte de `me`. Retourne un texte destiné à Claude. */
export async function runTool(name: string, input: Record<string, any>, me: Member): Promise<string> {
  const { members, resources } = await studio()
  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name || 'ancien membre'
  const resName = (id: number) => resources.find((r) => r.id === id)?.name || `ressource ${id}`
  const assertMember = (id: string) => {
    if (!members.some((m) => m.id === id)) throw new Error(`Membre inconnu : ${id}`)
    return id
  }

  switch (name) {
    case 'qui_est_au_studio': {
      const today = dayKey()
      const [c, p] = await Promise.all([
        db.from('checkins').select('user_id, checked_in_at, checked_out_at, method').eq('day', today).order('checked_in_at'),
        db.from('presence_plans').select('user_id, slot').eq('day', today),
      ])
      const rows = c.data || []
      const present = rows.filter((r) => !r.checked_out_at)
      const gone = [...new Set(rows.filter((r) => r.checked_out_at && !present.some((x) => x.user_id === r.user_id)).map((r) => nameOf(r.user_id)))]
      const expected = (p.data || []).filter((x) => !present.some((r) => r.user_id === x.user_id))
      return JSON.stringify({
        au_studio: present.map((r) => ({ nom: nameOf(r.user_id), depuis: fmt(r.checked_in_at, { hour: '2-digit', minute: '2-digit' }), via: r.method })),
        deja_partis: gone,
        attendus: expected.map((x) => ({ nom: nameOf(x.user_id), creneau: x.slot })),
      })
    }
    case 'voir_planning': {
      const { data, error } = await db.from('presence_plans').select('user_id, day, slot').gte('day', input.du).lte('day', input.au).order('day')
      if (error) throw error
      return JSON.stringify((data || []).map((r) => ({ jour: r.day, nom: nameOf(r.user_id), creneau: r.slot })))
    }
    case 'definir_ma_presence': {
      await act(me.id, 'plan_set', { day: input.jour, slot: input.creneau === 'aucun' ? '' : input.creneau })
      return 'OK'
    }
    case 'badger': {
      const r = await act<{ status: string; minutes?: number; since?: string }>(me.id, input.sens === 'depart' ? 'badge_out' : 'badge_in')
      return JSON.stringify({ statut: r.status, minutes_au_studio: r.minutes, depuis: r.since })
    }
    case 'voir_reservations': {
      const from = zurichToIso(`${input.du}T00:00`)
      const to = zurichToIso(`${addDays(input.au, 1)}T00:00`)
      let q = db.from('bookings').select('id, resource_id, user_id, starts_at, ends_at, title, artist, category').lt('starts_at', to).gt('ends_at', from)
      if (input.artiste) q = q.ilike('artist', `%${String(input.artiste).replace(/[%_]/g, '')}%`)
      const { data, error } = await q.order('starts_at').limit(60)
      if (error) throw error
      return JSON.stringify(
        (data || []).map((b) => ({
          id: b.id,
          type: b.category,
          artiste: b.artist,
          ressource: resName(b.resource_id),
          par: nameOf(b.user_id),
          debut: fmt(b.starts_at),
          fin: fmt(b.ends_at, { hour: '2-digit', minute: '2-digit' }),
          notes: b.title,
          lien: `${config.appUrl}/calendrier?jour=${dayKey(new Date(b.starts_at))}`,
        })),
      )
    }
    case 'reserver': {
      const resourceId = input.ressource_id ?? (resources.find((r) => r.kind === 'salle') || resources[0])?.id
      if (!resources.some((r) => r.id === resourceId)) throw new Error('Ressource inconnue')
      let end = input.fin as string
      if (end <= input.debut) end = `${addDays(String(input.debut).slice(0, 10), 1)}${end.slice(10)}` // ex. 22:00 → 01:00
      const r = await act<{ booking_id: number }>(me.id, 'booking_create', {
        resource_id: resourceId,
        starts_at: zurichToIso(input.debut),
        ends_at: zurichToIso(end),
        title: input.notes || null,
        artist: input.artiste || null,
        category: input.type || 'session',
      })
      return JSON.stringify({ ok: true, reservation_id: r.booking_id, ressource: resName(resourceId), debut: input.debut, fin: end })
    }
    case 'modifier_session': {
      const args: Record<string, unknown> = { booking_id: input.reservation_id }
      if (input.debut) args.starts_at = zurichToIso(input.debut)
      if (input.fin) {
        let end = input.fin as string
        if (input.debut && end <= input.debut) end = `${addDays(String(input.debut).slice(0, 10), 1)}${end.slice(10)}`
        args.ends_at = zurichToIso(end)
      }
      if (input.artiste !== undefined) args.artist = input.artiste
      if (input.notes !== undefined) args.title = input.notes
      if (input.type) args.category = input.type
      await act(me.id, 'booking_update', args)
      return 'Session modifiée'
    }
    case 'annuler_reservation': {
      await act(me.id, 'booking_cancel', { booking_id: input.reservation_id })
      return 'Réservation annulée'
    }
    case 'ajouter_depense': {
      const amount = cents(input.montant)
      const paidBy = assertMember(input.payeur_id || me.id)
      let split_mode = 'equal'
      let participants: { user_id: string; amount_cents?: number }[]
      if (Array.isArray(input.parts_montants) && input.parts_montants.length) {
        split_mode = 'amounts'
        participants = input.parts_montants.map((p: any) => ({ user_id: assertMember(p.membre_id), amount_cents: cents(p.montant) }))
      } else {
        const ids: string[] = Array.isArray(input.participants_ids) && input.participants_ids.length ? input.participants_ids : members.map((m) => m.id)
        participants = ids.map((id) => ({ user_id: assertMember(id) }))
      }
      const r = await act<{ expense_id: string }>(me.id, 'expense_save', {
        kind: 'expense',
        title: input.titre,
        amount_cents: amount,
        paid_by: paidBy,
        spent_on: input.date || dayKey(),
        category: input.categorie,
        split_mode,
        participants,
        note: 'Ajoutée via WhatsApp',
      })
      const shares = await db.from('expense_shares').select('user_id, amount_cents').eq('expense_id', r.expense_id)
      return JSON.stringify({
        ok: true,
        montant: chf(amount),
        paye_par: nameOf(paidBy),
        parts: (shares.data || []).map((s) => `${nameOf(s.user_id)} ${chf(s.amount_cents)}`),
      })
    }
    case 'enregistrer_remboursement': {
      await act(me.id, 'expense_save', {
        kind: 'transfer',
        title: 'Remboursement',
        amount_cents: cents(input.montant),
        paid_by: assertMember(input.de_id),
        participants: [{ user_id: assertMember(input.a_id) }],
        note: 'Ajouté via WhatsApp',
      })
      return `Remboursement enregistré : ${nameOf(input.de_id)} → ${nameOf(input.a_id)} ${chf(cents(input.montant))}`
    }
    case 'voir_soldes': {
      const { data, error } = await db.from('balances').select('user_id, balance_cents')
      if (error) throw error
      const rows = (data || []).map((b) => ({ user_id: b.user_id as string, balance_cents: Number(b.balance_cents) }))
      return JSON.stringify({
        soldes: rows.filter((b) => b.balance_cents !== 0).map((b) => ({ nom: nameOf(b.user_id), solde: chf(b.balance_cents) })),
        remboursements_suggeres: settle(rows).map((t) => `${nameOf(t.from)} doit ${chf(t.cents)} à ${nameOf(t.to)}`),
        legende: 'solde positif = on doit de l’argent à cette personne',
      })
    }
    case 'dernieres_depenses': {
      const { data, error } = await db
        .from('expenses')
        .select('id, title, amount_cents, paid_by, spent_on, kind, category, created_by, expense_shares(user_id, amount_cents)')
        .order('created_at', { ascending: false })
        .limit(input.nombre || 8)
      if (error) throw error
      return JSON.stringify(
        (data || []).map((e: any) => ({
          id: e.id,
          date: e.spent_on,
          categorie: e.category,
          titre: e.kind === 'transfer' ? `Remboursement ${nameOf(e.paid_by)} → ${nameOf(e.expense_shares[0]?.user_id)}` : e.title,
          montant: chf(e.amount_cents),
          paye_par: nameOf(e.paid_by),
          parts: e.expense_shares.map((s: any) => `${nameOf(s.user_id)} ${chf(s.amount_cents)}`),
          ajoutee_par: nameOf(e.created_by),
        })),
      )
    }
    case 'liste_de_courses': {
      if (input.action === 'ajouter') {
        if (!input.article) throw new Error('Article manquant')
        await act(me.id, 'shopping_add', { label: String(input.article).slice(0, 60) })
        return 'Ajouté'
      }
      if (input.action === 'acheter') {
        await act(me.id, 'shopping_done', { item_id: input.article_id })
        return 'Marqué comme acheté'
      }
      const { data } = await db.from('shopping_items').select('id, label, added_by').is('done_at', null).order('created_at')
      return JSON.stringify((data || []).map((i) => ({ id: i.id, article: i.label, ajoute_par: nameOf(i.added_by) })))
    }
    case 'stats_artiste':
      return JSON.stringify(await artistStats(String(input.artiste), input.titre ? String(input.titre) : undefined))
    case 'classement_spotify':
      return JSON.stringify(await spotifyChart(String(input.pays || 'suisse'), input.periode === 'semaine' ? 'weekly' : 'daily', input.nombre || 15))
    case 'stats_sessions': {
      const from = zurichToIso(`${input.du}T00:00`)
      const to = zurichToIso(`${addDays(input.au, 1)}T00:00`)
      const { data, error } = await db.from('bookings').select('user_id, starts_at, ends_at, artist, category').lt('starts_at', to).gt('ends_at', from)
      if (error) throw error
      const rows = (data || []) as any[]
      const hours = (b: any) => (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 3600e3
      const group = (key: (b: any) => string) =>
        Object.entries(
          rows.reduce<Record<string, { n: number; h: number }>>((acc, b) => {
            const k = key(b)
            acc[k] ||= { n: 0, h: 0 }
            acc[k].n++
            acc[k].h += hours(b)
            return acc
          }, {}),
        )
          .sort((a, b) => b[1].h - a[1].h)
          .map(([k, v]) => `${k} : ${v.n} session(s), ${Math.round(v.h * 10) / 10} h`)
      const totalH = rows.reduce((s, b) => s + hours(b), 0)
      const nbDays = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400e3))
      const upcoming = rows
        .filter((b) => new Date(b.starts_at) > new Date())
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        .slice(0, 5)
        .map((b) => `${fmt(b.starts_at)} · ${b.artist || b.category} (${nameOf(b.user_id)})`)
      return JSON.stringify({
        periode: `${input.du} → ${input.au}`,
        sessions: rows.length,
        heures_reservees: Math.round(totalH * 10) / 10,
        occupation_sur_12h_par_jour: `${Math.round((totalH / (nbDays * 12)) * 100)} %`,
        par_artiste: group((b) => b.artist || '(sans artiste)'),
        par_membre: group((b) => nameOf(b.user_id)),
        par_type: group((b) => b.category),
        par_jour_de_semaine: group((b) => fmt(b.starts_at, { weekday: 'long' })),
        prochaines: upcoming,
        lien: `${config.appUrl}/calendrier`,
      })
    }
    case 'supprimer_depense': {
      await act(me.id, 'expense_delete', { expense_id: input.depense_id })
      return 'Dépense supprimée, les soldes sont recalculés'
    }
    case 'stats_depenses': {
      const month = String(input.mois).slice(0, 7)
      const from = `${month}-01`
      const to = addDays(`${month}-28`, 7).slice(0, 7) + '-01'
      const { data, error } = await db
        .from('expenses')
        .select('title, amount_cents, paid_by, category, kind, expense_shares(user_id, amount_cents)')
        .eq('kind', 'expense')
        .gte('spent_on', from)
        .lt('spent_on', to)
      if (error) throw error
      const rows = (data || []) as any[]
      const sum = (f: (e: any) => string, v: (e: any) => number) =>
        Object.entries(rows.reduce<Record<string, number>>((acc, e) => ((acc[f(e)] = (acc[f(e)] || 0) + v(e)), acc), {}))
          .sort((a, b) => b[1] - a[1])
          .map(([k, c]) => `${k} : ${chf(c)}`)
      const shares: Record<string, number> = {}
      rows.forEach((e) => e.expense_shares.forEach((s: any) => (shares[nameOf(s.user_id)] = (shares[nameOf(s.user_id)] || 0) + s.amount_cents)))
      const top = [...rows].sort((a, b) => b.amount_cents - a.amount_cents)[0]
      return JSON.stringify({
        mois: month,
        nombre: rows.length,
        total: chf(rows.reduce((s, e) => s + e.amount_cents, 0)),
        par_categorie: sum((e) => e.category, (e) => e.amount_cents),
        paye_par: sum((e) => nameOf(e.paid_by), (e) => e.amount_cents),
        part_de_chacun: Object.entries(shares).map(([k, c]) => `${k} : ${chf(c)}`),
        plus_grosse: top ? `${top.title} (${chf(top.amount_cents)})` : null,
        lien: `${config.appUrl}/depenses?tab=stats`,
      })
    }
    case 'depenses_recurrentes': {
      const { data, error } = await db.from('recurring_expenses').select('title, amount_cents, paid_by, day_of_month, next_date, active, participants')
      if (error) throw error
      return JSON.stringify(
        (data || []).map((r: any) => ({
          titre: r.title,
          montant: chf(r.amount_cents),
          paye_par: nameOf(r.paid_by),
          jour_du_mois: r.day_of_month,
          prochaine: r.next_date,
          active: r.active,
          nb_personnes: Array.isArray(r.participants) ? r.participants.length : 0,
        })),
      )
    }
    case 'historique_presences': {
      const { data, error } = await db.from('checkins').select('user_id, day, checked_in_at, checked_out_at').gte('day', input.du).lte('day', input.au)
      if (error) throw error
      const per: Record<string, { jours: Set<string>; minutes: number }> = {}
      for (const c of data || []) {
        const k = nameOf(c.user_id)
        per[k] ||= { jours: new Set(), minutes: 0 }
        per[k].jours.add(c.day)
        const end = c.checked_out_at ? new Date(c.checked_out_at).getTime() : Math.min(Date.now(), new Date(c.checked_in_at).getTime() + 8 * 3600e3)
        per[k].minutes += Math.max(0, (end - new Date(c.checked_in_at).getTime()) / 60000)
      }
      return JSON.stringify(
        Object.entries(per).map(([nom, v]) => ({ nom, jours: v.jours.size, heures: Math.round((v.minutes / 60) * 10) / 10 })),
      )
    }
    case 'infos_studio': {
      const [s, profs] = await Promise.all([
        db.from('studio_settings').select('studio_name, currency, welcome_msg').eq('id', 1).maybeSingle(),
        db.from('profiles').select('display_name, role, active').order('display_name'),
      ])
      return JSON.stringify({
        studio: s.data?.studio_name,
        devise: s.data?.currency,
        site: config.appUrl,
        membres: (profs.data || []).filter((p: any) => p.active && p.role !== 'kiosk').map((p: any) => `${p.display_name}${p.role === 'admin' ? ' (admin)' : ''}`),
        salles_et_materiel: resources.map((r) => `${r.name} (${r.kind})`),
        lien_inscription: `${config.appUrl}/?inscription`,
      })
    }
    default:
      throw new Error(`Outil inconnu : ${name}`)
  }
}

/** Nombre minimal (glouton) de virements pour tout équilibrer */
function settle(balances: { user_id: string; balance_cents: number }[]) {
  const cred = balances.filter((b) => b.balance_cents > 0).map((b) => ({ id: b.user_id, v: b.balance_cents })).sort((a, b) => b.v - a.v)
  const debt = balances.filter((b) => b.balance_cents < 0).map((b) => ({ id: b.user_id, v: -b.balance_cents })).sort((a, b) => b.v - a.v)
  const out: { from: string; to: string; cents: number }[] = []
  let i = 0
  let j = 0
  while (i < debt.length && j < cred.length) {
    const a = Math.min(debt[i].v, cred[j].v)
    if (a > 0) out.push({ from: debt[i].id, to: cred[j].id, cents: a })
    debt[i].v -= a
    cred[j].v -= a
    if (debt[i].v === 0) i++
    if (cred[j].v === 0) j++
  }
  return out
}
