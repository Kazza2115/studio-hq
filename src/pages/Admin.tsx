import { useEffect, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { useLoader, useStudio } from '../lib/studio'
import type { Profile, Resource, Role } from '../lib/types'
import QR, { badgeUrl } from '../components/QR'
import { Printer, RefreshCw, Trash2 } from 'lucide-react'
import { Avatar, useToast } from '../components/ui'

export default function Admin() {
  const { isAdmin, profiles, me, settings, reload } = useStudio()
  const toast = useToast()
  const [token, setToken] = useState<string | null>(null)
  const [invite, setInvite] = useState<string | null>(null)
  const [s, setS] = useState(settings)
  const [resources, reloadRes] = useLoader(async () => {
    const { data } = await supabase.from('resources').select('*').order('id')
    return (data || []) as Resource[]
  }, [])
  const [nr, setNr] = useState({ name: '', kind: 'salle', color: '#4f46e5' })

  useEffect(() => {
    if (!isAdmin) return
    supabase.rpc('get_qr_token').then(({ data }) => setToken(data as string))
    supabase.rpc('get_invite_code').then(({ data }) => setInvite(data as string))
  }, [isAdmin])

  if (!isAdmin) return <Navigate to="/" replace />

  async function rotate(which: 'qr' | 'invite') {
    const msg =
      which === 'qr'
        ? 'Régénérer le QR code ? L’ancien (imprimé) ne marchera plus.'
        : 'Régénérer le code d’invitation ? L’ancien ne marchera plus pour s’inscrire.'
    if (!confirm(msg)) return
    const { data, error } = await supabase.rpc('rotate_secret', { p_which: which })
    if (error) return toast(errMsg(error), 'err')
    if (which === 'qr') setToken(data as string)
    else setInvite(data as string)
    toast('Code régénéré')
  }

  async function updateMember(p: Profile, patch: Partial<Profile>) {
    if (p.id === me!.id && patch.role && patch.role !== 'admin' && !confirm('Tu vas perdre tes droits admin. Continuer ?')) return
    const { error } = await supabase.from('profiles').update(patch).eq('id', p.id)
    if (error) return toast(errMsg(error), 'err')
    reload()
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('studio_settings').update({ studio_name: s.studio_name, currency: s.currency, welcome_msg: s.welcome_msg }).eq('id', 1)
    if (error) return toast(errMsg(error), 'err')
    toast('Réglages enregistrés')
    reload()
  }

  async function addResource(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('resources').insert(nr)
    if (error) return toast(errMsg(error), 'err')
    setNr({ ...nr, name: '' })
    reloadRes()
  }
  async function updateResource(r: Resource, patch: Partial<Resource>) {
    const { error } = await supabase.from('resources').update(patch).eq('id', r.id)
    if (error) return toast(errMsg(error), 'err')
    reloadRes()
  }
  async function deleteResource(r: Resource) {
    if (!confirm(`Supprimer « ${r.name} » et toutes ses réservations ?`)) return
    const { error } = await supabase.from('resources').delete().eq('id', r.id)
    if (error) return toast(errMsg(error), 'err')
    reloadRes()
  }

  return (
    <div className="page">
      <div className="page-head no-print">
        <div>
          <h1>Administration</h1>
          <p className="muted subtitle">Membres, ressources, QR code et réglages</p>
        </div>
      </div>
      <div className="grid-2">
        <section className="card print-area">
          <h2>QR code de l’entrée</h2>
          <p className="muted small no-print">
            À imprimer et afficher à l’entrée, ou à afficher via l’écran d’accueil sur une tablette. Le scanner enregistre une présence certifiée.
          </p>
          {token && (
            <div className="qr-print">
              <div className="qr-title">{settings.studio_name}</div>
              <QR value={badgeUrl(token)} size={240} />
              <div className="qr-sub">Scannez pour badger votre arrivée</div>
            </div>
          )}
          <div className="row no-print">
            <button className="btn primary" onClick={() => window.print()}>
              <Printer size={16} /> Imprimer
            </button>
            <button className="btn ghost" onClick={() => rotate('qr')}>
              <RefreshCw size={16} /> Régénérer
            </button>
          </div>
        </section>

        <div className="stack no-print">
          <section className="card">
            <h2>Code d’invitation</h2>
            <p>
              <code className="code-big">{invite}</code>
            </p>
            <button className="btn ghost" onClick={() => rotate('invite')}>
              <RefreshCw size={16} /> Régénérer
            </button>
          </section>
          <form className="card form" onSubmit={saveSettings}>
            <h2>Réglages</h2>
            <label>
              Nom du studio
              <input value={s.studio_name} onChange={(e) => setS({ ...s, studio_name: e.target.value })} maxLength={40} />
            </label>
            <label>
              Message de bienvenue (écran & badge)
              <input value={s.welcome_msg} onChange={(e) => setS({ ...s, welcome_msg: e.target.value })} maxLength={80} />
            </label>
            <label>
              Devise
              <select value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })}>
                {['CHF', 'EUR', 'USD', 'GBP', 'CAD', 'XOF'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <button className="btn primary">Enregistrer</button>
          </form>
        </div>
      </div>

      <section className="card no-print">
        <h2>Membres</h2>
        <p className="muted small">
          Le rôle « Écran » est destiné au compte de la tablette d’entrée : il n’affiche que l’écran d’accueil (avec le QR code) et n’apparaît pas dans les comptes.
        </p>
        <ul className="list">
          {profiles.map((p) => (
            <li key={p.id} className={p.active ? '' : 'off'}>
              <Avatar p={p} size={32} />
              <div className="grow">
                <b>{p.display_name}</b>
                {p.id === me!.id && <span className="muted"> (moi)</span>}
              </div>
              <select value={p.role} onChange={(e) => updateMember(p, { role: e.target.value as Role })}>
                <option value="member">Membre</option>
                <option value="admin">Admin</option>
                <option value="kiosk">Écran</option>
              </select>
              <button className="btn small ghost" onClick={() => updateMember(p, { active: !p.active })}>
                {p.active ? 'Désactiver' : 'Réactiver'}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card no-print">
        <h2>Salles & matériel réservables</h2>
        <ul className="list">
          {resources?.map((r) => (
            <li key={r.id} className={r.active ? '' : 'off'}>
              <input className="grow" defaultValue={r.name} onBlur={(e) => e.target.value !== r.name && updateResource(r, { name: e.target.value })} aria-label="Nom" />
              <input type="color" value={r.color} onChange={(e) => updateResource(r, { color: e.target.value })} aria-label="Couleur" />
              <button className="btn small ghost" onClick={() => updateResource(r, { active: !r.active })}>
                {r.active ? 'Masquer' : 'Afficher'}
              </button>
              <button className="icon-btn" onClick={() => deleteResource(r)} aria-label="Supprimer">
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
        <form className="row wrap" onSubmit={addResource}>
          <input className="grow" required placeholder="Nom (ex. : Salle de mixage, Micro Shure SM7B)" value={nr.name} onChange={(e) => setNr({ ...nr, name: e.target.value })} />
          <select value={nr.kind} onChange={(e) => setNr({ ...nr, kind: e.target.value })}>
            <option value="salle">Salle</option>
            <option value="matos">Matériel</option>
          </select>
          <input type="color" value={nr.color} onChange={(e) => setNr({ ...nr, color: e.target.value })} aria-label="Couleur" />
          <button className="btn primary">Ajouter</button>
        </form>
      </section>
    </div>
  )
}
