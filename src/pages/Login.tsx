import { useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { COLORS } from '../lib/constants'
import { appUrl } from '../lib/url'

export default function Login() {
  const params = new URLSearchParams(location.search)
  const inviteFromUrl = params.get('invite') || ''
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>(inviteFromUrl ? 'signup' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [invite, setInvite] = useState(inviteFromUrl)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        const color = COLORS[Math.floor(Math.random() * COLORS.length)]
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { display_name: name, color, invite_code: invite }, emailRedirectTo: appUrl('/') },
        })
        if (error) throw error
        if (!data.session) setMsg({ ok: true, text: 'Compte créé. Clique sur le lien reçu par email pour l’activer.' })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: appUrl('/profil') })
        if (error) throw error
        setMsg({ ok: true, text: 'Email envoyé. Suis le lien pour choisir un nouveau mot de passe.' })
      }
    } catch (err) {
      setMsg({ ok: false, text: errMsg(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-mark">S</div>
        <h1>Studio HQ</h1>
        <p className="muted center">Présences, planning, réservations et dépenses partagées du studio.</p>

        {mode !== 'reset' && (
          <div className="seg full">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
              Connexion
            </button>
            <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>
              Créer un compte
            </button>
          </div>
        )}

        {mode === 'signup' && (
          <>
            <label>
              Prénom (ou nom affiché)
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Martin" maxLength={32} />
            </label>
            <label>
              Code d’invitation
              <input value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} placeholder="ABC123" maxLength={12} />
              <small className="muted">Demande-le à un membre. Inutile pour le tout premier compte.</small>
            </label>
          </>
        )}

        <label>
          Email
          <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'reset' && (
          <label>
            Mot de passe
            <input
              required
              type="password"
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}

        {msg && <div className={'alert ' + (msg.ok ? 'ok' : 'err')}>{msg.text}</div>}

        <button className="btn primary big" disabled={busy}>
          {busy ? 'Un instant…' : mode === 'login' ? 'Se connecter' : mode === 'signup' ? 'Créer mon compte' : 'Envoyer le lien'}
        </button>
        <button type="button" className="link-btn center" onClick={() => setMode(mode === 'reset' ? 'login' : 'reset')}>
          {mode === 'reset' ? 'Retour à la connexion' : 'Mot de passe oublié ?'}
        </button>
      </form>
    </div>
  )
}
