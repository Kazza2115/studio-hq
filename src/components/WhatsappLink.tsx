import { useEffect, useState } from 'react'
import { MessageCircle, Unlink } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { useStudio } from '../lib/studio'
import { useToast } from './ui'

/** Liaison du compte WhatsApp au profil, pour utiliser le bot du groupe */
export default function WhatsappLink() {
  const { me } = useStudio()
  const toast = useToast()
  const [linked, setLinked] = useState<number | null>(null)
  const [code, setCode] = useState<string | null>(null)

  async function refresh() {
    const { count } = await supabase.from('whatsapp_links').select('jid', { count: 'exact', head: true }).eq('user_id', me!.id)
    setLinked(count ?? 0)
  }
  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Après génération d'un code, on vérifie régulièrement si le bot a fait la liaison
  useEffect(() => {
    if (!code) return
    const t = setInterval(refresh, 4000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])
  useEffect(() => {
    if (code && linked) {
      setCode(null)
      toast('WhatsApp lié')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked])

  async function generate() {
    const { data, error } = await supabase.rpc('create_whatsapp_link_code')
    if (error) return toast(errMsg(error), 'err')
    setCode(data as string)
  }
  async function unlink() {
    if (!confirm('Délier ton WhatsApp ? Le bot ne pourra plus agir en ton nom.')) return
    const { error } = await supabase.from('whatsapp_links').delete().eq('user_id', me!.id)
    if (error) return toast(errMsg(error), 'err')
    refresh()
  }

  return (
    <section className="card">
      <h2>
        <MessageCircle size={18} /> Bot WhatsApp
      </h2>
      <p className="muted small">
        Lié à ton compte, l’assistant du groupe WhatsApp peut réserver, noter une dépense ou te badger en ton nom. Écris par exemple
        « Bot Studio, session demain 16h avec Degzzy » ou « Bot Studio, j’ai payé 24.50 de café pour tout le monde ».
      </p>
      {linked ? (
        <div className="row wrap">
          <span className="pill accent">WhatsApp lié</span>
          <button className="btn ghost small" onClick={unlink}>
            <Unlink size={14} /> Délier
          </button>
        </div>
      ) : code ? (
        <div className="alert ok">
          Envoie <b>Bot Studio lier {code}</b> dans le groupe du studio (ou en privé au bot). Code valable 15 minutes.
        </div>
      ) : (
        <button className="btn" onClick={generate} disabled={linked === null}>
          Lier mon WhatsApp
        </button>
      )}
    </section>
  )
}
