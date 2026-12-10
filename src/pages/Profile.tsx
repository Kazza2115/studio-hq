import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { useStudio } from '../lib/studio'
import { COLORS } from '../lib/constants'
import { appUrl } from '../lib/url'
import { LogOut, Monitor, Settings2, Share2 } from 'lucide-react'
import MoodPicker from '../components/MoodPicker'
import AvatarPicker from '../components/AvatarPicker'
import WhatsappLink from '../components/WhatsappLink'
import { Avatar, useToast } from '../components/ui'

export default function ProfilePage() {
  const { me, reload, isAdmin, session } = useStudio()
  const toast = useToast()
  const [name, setName] = useState(me!.display_name)
  const [color, setColor] = useState(me!.color)
  const [avatar, setAvatar] = useState(me!.avatar && /^(img|gen):/.test(me!.avatar) ? me!.avatar : '')
  const [invite, setInvite] = useState<string | null>(null)
  const [pwd, setPwd] = useState('')

  useEffect(() => {
    supabase.rpc('get_invite_code').then(({ data }) => setInvite((data as string) || null))
  }, [])

  async function save(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('profiles').update({ display_name: name.trim() || me!.display_name, color, avatar }).eq('id', me!.id)
    if (error) return toast(errMsg(error), 'err')
    toast('Profil mis à jour')
    reload()
  }

  async function changePwd(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password: pwd })
    if (error) return toast(errMsg(error), 'err')
    setPwd('')
    toast('Mot de passe modifié')
  }

  const inviteLink = invite ? appUrl(`/?invite=${invite}`) : ''

  return (
    <div className="page">
      <div className="page-head">
        <div className="row center-v">
          <Avatar p={{ display_name: name || me!.display_name, color, avatar }} size={52} />
          <div>
            <h1>{me!.display_name}</h1>
            <p className="muted subtitle">{session?.user.email}</p>
          </div>
        </div>
      </div>
      <div className="grid-2">
        <form className="card form" onSubmit={save}>
          <h2>Profil</h2>
          <label>
            Nom affiché
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
          </label>
          <div className="field">
            <span>Avatar</span>
            <AvatarPicker me={me!} value={avatar} color={color} onChange={setAvatar} />
          </div>
          <div className="field">
            <span>Couleur</span>
            <div className="color-picker">
              {COLORS.map((c) => (
                <button type="button" key={c} aria-label={c} className={c === color ? 'sel' : ''} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
          </div>
          <button className="btn primary">Enregistrer</button>
        </form>

        <div className="stack">
          <section className="card">
            <h2>Statut du jour</h2>
            <MoodPicker />
          </section>
          <WhatsappLink />
          {invite && (
            <section className="card">
              <h2>Inviter un collègue</h2>
              <p>
                Code d’invitation : <code className="code-big">{invite}</code>
              </p>
              <button
                className="btn"
                onClick={() => {
                  const text = `Rejoins le studio sur Studio HQ : ${inviteLink}`
                  if (navigator.share) navigator.share({ text }).catch(() => undefined)
                  else navigator.clipboard.writeText(inviteLink).then(() => toast('Lien copié', 'info'))
                }}
              >
                <Share2 size={16} /> Partager le lien d’invitation
              </button>
            </section>
          )}
          <section className="card">
            <h2>Compte</h2>
            <form className="row" onSubmit={changePwd}>
              <input type="password" minLength={6} placeholder="Nouveau mot de passe" value={pwd} onChange={(e) => setPwd(e.target.value)} autoComplete="new-password" />
              <button className="btn" disabled={pwd.length < 6}>
                Changer
              </button>
            </form>
            <div className="row wrap" style={{ marginTop: 12 }}>
              {isAdmin && (
                <Link to="/admin" className="btn">
                  <Settings2 size={16} /> Administration
                </Link>
              )}
              {isAdmin && (
                <Link to="/ecran" className="btn">
                  <Monitor size={16} /> Écran d’accueil
                </Link>
              )}
              <button className="btn ghost" onClick={() => supabase.auth.signOut()}>
                <LogOut size={16} /> Se déconnecter
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
