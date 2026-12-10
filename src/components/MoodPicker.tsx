import { useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useStudio } from '../lib/studio'
import { STATUSES } from '../lib/constants'
import { useToast } from './ui'

/** Statut du jour, visible par l'équipe et sur l'écran d'accueil */
export default function MoodPicker() {
  const { me, reload } = useStudio()
  const toast = useToast()
  const [text, setText] = useState(me?.mood_text || '')

  async function save(e: string | null, t: string | null) {
    if (!me) return
    const { error } = await supabase.from('profiles').update({ mood_emoji: e, mood_text: t }).eq('id', me.id)
    if (error) return toast(errMsg(error), 'err')
    reload()
    toast(t ? 'Statut mis à jour' : 'Statut effacé', 'info')
  }

  return (
    <div className="mood-picker">
      <div className="status-grid">
        {STATUSES.map((s) => (
          <button
            key={s.text}
            className={'status-opt' + (me?.mood_text === s.text ? ' sel' : '')}
            onClick={() => {
              setText(s.text)
              save(s.emoji, s.text)
            }}
          >
            <span>{s.emoji}</span> {s.text}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          save(null, text.trim() || null)
        }}
      >
        <input className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Statut personnalisé…" maxLength={60} />
        <button className="btn">OK</button>
        {me?.mood_text && (
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setText('')
              save(null, null)
            }}
          >
            Effacer
          </button>
        )}
      </form>
    </div>
  )
}
