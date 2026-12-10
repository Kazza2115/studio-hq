import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { badgeIn, type BadgeResult } from '../lib/data'
import { errMsg } from '../lib/supabase'
import { useStudio } from '../lib/studio'
import { fmtTime } from '../lib/format'
import { appUrl } from '../lib/url'

/** Page ouverte en scannant le QR code de l'entrée : badge automatiquement. */
export default function BadgePage() {
  const [params] = useSearchParams()
  const { me, settings } = useStudio()
  const token = params.get('t') || ''
  const [res, setRes] = useState<BadgeResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const done = useRef(false)

  useEffect(() => {
    if (done.current) return
    done.current = true
    // On retire le jeton de l'URL (pas d'historique / partage accidentel)
    history.replaceState(null, '', appUrl('/badge'))
    if (!token) {
      setErr('Ce lien ne contient pas de QR code. Scanne celui affiché à l’entrée du studio.')
      return
    }
    badgeIn(token).then(setRes).catch((e) => setErr(errMsg(e)))
  }, [token])

  const ok = res && (res.status === 'in' || res.status === 'upgraded')

  return (
    <div className="badge-page">
      <div className="card badge-result">
        {!res && !err && <div className="spinner" />}
        {err && (
          <>
            <AlertCircle size={52} className="neg" />
            <h1>Badge impossible</h1>
            <p className="muted">{err}</p>
          </>
        )}
        {ok && (
          <>
            <CheckCircle2 size={56} className="pos pop" />
            <h1>{res.status === 'upgraded' ? 'Présence confirmée' : `Bienvenue ${me?.display_name}`}</h1>
            <p className="muted">
              {res.status === 'upgraded' ? 'Ton arrivée était déjà enregistrée depuis l’appli, le QR code la confirme.' : `Arrivée enregistrée à ${fmtTime(new Date().toISOString())}. ${settings.welcome_msg}`}
            </p>
          </>
        )}
        {res?.status === 'already' && (
          <>
            <Info size={52} className="accent-text" />
            <h1>Déjà badgé·e</h1>
            <p className="muted">Tu es au studio depuis {res.since ? fmtTime(res.since) : 'tout à l’heure'}.</p>
          </>
        )}
        <Link to="/" className="btn primary big">
          Aller à l’accueil
        </Link>
      </div>
    </div>
  )
}
