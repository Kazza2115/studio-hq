import { useEffect, useState } from 'react'
import { CheckCircle2, LogIn, LogOut, QrCode, Smartphone } from 'lucide-react'
import { badgeIn, badgeOut } from '../lib/data'
import { errMsg } from '../lib/supabase'
import { fmtDuration, fmtTime, minutesSince } from '../lib/format'
import type { Checkin } from '../lib/types'
import { useToast } from './ui'

/** Badge d'arrivée / de départ depuis l'appli */
export default function BadgeCard({ open, onChange }: { open: Checkin | null; onChange: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)

  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30000)
    return () => clearInterval(t)
  }, [])

  async function go() {
    setBusy(true)
    try {
      if (open) {
        const r = await badgeOut()
        toast(r.status === 'out' ? `Départ enregistré · ${fmtDuration(r.minutes || 0)} au studio` : 'Aucune présence en cours', 'info')
      } else {
        const r = await badgeIn()
        if (r.status === 'in') {
          const bonus = r.bonuses?.length ? ` · ${r.bonuses.join(', ')}` : ''
          toast(`Arrivée enregistrée${r.points ? ` · +${r.points} pts` : ''}${bonus}`)
        } else toast('Tu es déjà badgé·e', 'info')
      }
      onChange()
    } catch (e) {
      toast(errMsg(e), 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={'card badge-card ' + (open ? 'is-in' : 'is-out')}>
      <div className="badge-left">
        {open ? (
          <>
            <div className="badge-status">
              <span className="live-dot" /> Au studio depuis {fmtTime(open.checked_in_at)}
            </div>
            <div className="muted small badge-meta">
              <span>{fmtDuration(minutesSince(open.checked_in_at))}</span>
              <span className="sep">·</span>
              {open.method === 'qr' ? (
                <span className="with-icon">
                  <QrCode size={14} /> QR code
                </span>
              ) : (
                <span className="with-icon">
                  <Smartphone size={14} /> Appli
                </span>
              )}
              {open.points > 0 && (
                <>
                  <span className="sep">·</span>
                  <span className="pill accent">+{open.points} pts</span>
                </>
              )}
              {open.bonuses.map((b) => (
                <span key={b} className="pill">
                  {b}
                </span>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="badge-status">Pas encore badgé·e aujourd’hui</div>
            <div className="muted small">Scanne le QR code de l’entrée pour une présence certifiée (+10 pts au lieu de +5).</div>
          </>
        )}
      </div>
      <button className={'btn big ' + (open ? '' : 'primary')} onClick={go} disabled={busy}>
        {open ? <LogOut size={18} /> : <LogIn size={18} />}
        {open ? 'Badger mon départ' : 'Badger mon arrivée'}
      </button>
      {open && <CheckCircle2 className="badge-check" size={20} />}
    </div>
  )
}
