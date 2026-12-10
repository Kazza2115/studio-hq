import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Profile, Settings } from './types'

interface StudioCtx {
  session: Session | null
  loading: boolean
  me: Profile | null
  profiles: Profile[]
  /** membres actifs (hors comptes "écran") */
  members: Profile[]
  byId: Record<string, Profile>
  settings: Settings
  isAdmin: boolean
  reload: () => Promise<void>
}

const defaultSettings: Settings = { studio_name: 'Le Studio', currency: 'CHF', welcome_msg: 'Bienvenue au studio !' }
const Ctx = createContext<StudioCtx | null>(null)

export function StudioProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [settings, setSettings] = useState<Settings>(defaultSettings)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (!data.session) setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const reload = useCallback(async () => {
    const [p, s] = await Promise.all([
      supabase.from('profiles').select('*').order('display_name'),
      supabase.from('studio_settings').select('*').eq('id', 1).maybeSingle(),
    ])
    if (p.data) setProfiles(p.data as Profile[])
    if (s.data) setSettings(s.data as Settings)
    setLoading(false)
  }, [])

  const uid = session?.user.id
  useEffect(() => {
    if (!uid) {
      setProfiles([])
      return
    }
    setLoading(true)
    reload()
    // Dépenses récurrentes échues → générées à l'ouverture
    supabase.rpc('generate_recurring').then(() => undefined)
  }, [uid, reload])

  useRealtime(uid ? ['profiles'] : [], reload)

  const value = useMemo<StudioCtx>(() => {
    const byId: Record<string, Profile> = {}
    profiles.forEach((p) => (byId[p.id] = p))
    const me = uid ? byId[uid] || null : null
    return {
      session,
      loading,
      me,
      profiles,
      members: profiles.filter((p) => p.active && p.role !== 'kiosk'),
      byId,
      settings,
      isAdmin: me?.role === 'admin',
      reload,
    }
  }, [session, loading, profiles, settings, uid, reload])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStudio() {
  const c = useContext(Ctx)
  if (!c) throw new Error('StudioProvider manquant')
  return c
}

let channelSeq = 0
/** Rappelle `onChange` à chaque modification des tables (Supabase Realtime). */
export function useRealtime(tables: string[], onChange: () => void) {
  const cb = useRef(onChange)
  cb.current = onChange
  const key = tables.join(',')
  useEffect(() => {
    if (!key) return
    const ch = supabase.channel(`rt-${key}-${++channelSeq}`)
    let t: ReturnType<typeof setTimeout> | undefined
    key.split(',').forEach((table) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        clearTimeout(t)
        t = setTimeout(() => cb.current(), 150)
      }),
    )
    ch.subscribe()
    return () => {
      clearTimeout(t)
      supabase.removeChannel(ch)
    }
  }, [key])
}

/** Petit helper de chargement asynchrone rechargeable. */
export function useLoader<T>(fn: () => Promise<T>, deps: unknown[]): [T | undefined, () => void, boolean] {
  const [data, setData] = useState<T>()
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const run = useCallback(() => {
    setLoading(true)
    fnRef
      .current()
      .then(setData)
      .catch((e) => console.error(e))
      .finally(() => setLoading(false))
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(run, deps)
  return [data, run, loading]
}
