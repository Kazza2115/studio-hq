import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Profile } from '../lib/types'
import { categoryOf } from '../lib/constants'
import { avatarSrc } from '../lib/avatar'

export function initials(name?: string | null) {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean)
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)
  return s.toUpperCase()
}

export function Avatar({ p, size = 36, title, ring }: { p?: Pick<Profile, 'display_name' | 'color' | 'avatar'> | null; size?: number; title?: string; ring?: boolean }) {
  const src = avatarSrc(p?.avatar)
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.38), background: src ? '#eef0f3' : p?.color || '#94a3b8' }
  return (
    <span className={'avatar' + (ring ? ' ring' : '') + (src ? ' has-img' : '')} title={title ?? p?.display_name} style={style}>
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : initials(p?.display_name)}
    </span>
  )
}

export function Person({ p, size = 22 }: { p?: Profile | null; size?: number }) {
  return (
    <span className="person">
      <Avatar p={p} size={size} /> {p?.display_name || 'Ancien membre'}
    </span>
  )
}

export function CategoryIcon({ id, size = 36 }: { id: string; size?: number }) {
  const c = categoryOf(id)
  const Icon = c.icon
  return (
    <span className="cat-icon" style={{ width: size, height: size, color: c.color, background: c.color + '14' }} title={c.label}>
      <Icon size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.classList.add('no-scroll')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('no-scroll')
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Empty({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div>{children}</div>
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string; icon?: ReactNode }[] }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? 'active' : ''} onClick={() => onChange(t.id)}>
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- Toasts ---------- */
type Toast = { id: number; text: string; kind: 'ok' | 'err' | 'info' }
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => undefined)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)
