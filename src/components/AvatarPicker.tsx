import { useRef, useState } from 'react'
import { Shuffle, Upload } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { AVATAR_STYLES, generatedAvatar, squarePhoto, type AvatarStyle } from '../lib/avatar'
import type { Profile } from '../lib/types'
import { Avatar, initials, useToast } from './ui'

/** Choix de l'avatar : initiales, photo importée ou illustration générée */
export default function AvatarPicker({ me, value, color, onChange }: { me: Profile; value: string; color: string; onChange: (v: string) => void }) {
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [style, setStyle] = useState<AvatarStyle>(() => (value.startsWith('gen:') ? (value.split(':')[1] as AvatarStyle) : 'notionists'))
  const [batch, setBatch] = useState(0)
  const [busy, setBusy] = useState(false)
  const seeds = Array.from({ length: 11 }, (_, i) => `${me.id.slice(0, 8)}-${batch}-${i}`)

  async function upload(file: File) {
    if (!file.type.startsWith('image/')) return toast('Choisis une image', 'err')
    setBusy(true)
    try {
      const blob = await squarePhoto(file)
      const path = `${me.id}/${Date.now()}.jpg`
      const { error } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true })
      if (error) throw error
      const { data } = supabase.storage.from('avatars').getPublicUrl(path)
      onChange('img:' + data.publicUrl)
    } catch (e) {
      toast(errMsg(e), 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="avatar-options">
      <div className="avatar-upload">
        <Avatar p={{ display_name: me.display_name, color, avatar: value }} size={64} />
        <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload size={16} /> {busy ? 'Envoi…' : 'Importer une photo'}
        </button>
        {value && (
          <button type="button" className="btn ghost" onClick={() => onChange('')}>
            Utiliser mes initiales
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </div>

      <div className="row between">
        <div className="seg">
          {(Object.keys(AVATAR_STYLES) as AvatarStyle[]).map((s) => (
            <button type="button" key={s} className={style === s ? 'active' : ''} onClick={() => setStyle(s)}>
              {AVATAR_STYLES[s].label}
            </button>
          ))}
        </div>
        <button type="button" className="btn ghost small" onClick={() => setBatch((b) => b + 1)}>
          <Shuffle size={14} /> Autres
        </button>
      </div>
      <div className="avatar-grid">
        <button type="button" className={'initials-opt' + (value === '' ? ' sel' : '')} style={{ background: color }} onClick={() => onChange('')} title="Initiales">
          {initials(me.display_name)}
        </button>
        {seeds.map((seed) => {
          const v = `gen:${style}:${seed}`
          return (
            <button type="button" key={v} className={value === v ? 'sel' : ''} onClick={() => onChange(v)}>
              <img src={generatedAvatar(style, seed)} alt="" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
