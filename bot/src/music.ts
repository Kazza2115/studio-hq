// Statistiques musicales à partir de sources publiques, sans clé obligatoire :
//  - kworb.net : streams Spotify (total, par jour, par titre), classements par pays, vues YouTube
//  - open.spotify.com : auditeurs mensuels
//  - Deezer (API publique) : fans, top titres, dernières sorties
//  - MusicBrainz : retrouver l'identifiant Spotify d'un artiste
//  - API Spotify (optionnelle : SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET) : recherche fiable, abonnés, genres

const UA = 'Mozilla/5.0 (compatible; StudioHQBot/1.0; +https://github.com/Kazza2115/studio-hq)'
const cache = new Map<string, { at: number; value: unknown }>()

async function fetchText(url: string, ttlMs = 30 * 60_000, headers: Record<string, string> = {}): Promise<string | null> {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as string | null
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en', ...headers }, signal: AbortSignal.timeout(12_000) })
  const value = res.ok ? await res.text() : null
  if (res.ok || res.status === 404) cache.set(url, { at: Date.now(), value })
  return value
}
async function fetchJson<T = any>(url: string, ttlMs = 30 * 60_000, headers: Record<string, string> = {}): Promise<T | null> {
  const t = await fetchText(url, ttlMs, { Accept: 'application/json', ...headers })
  return t ? (JSON.parse(t) as T) : null
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
const int = (s?: string) => Number((s || '').replace(/[^\d]/g, '')) || 0
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
/** 1234567 → « 1,23 M » */
export function compact(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace('.', ',')} Md`
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace('.', ',')} M`
  if (n >= 1e4) return `${Math.round(n / 1e3)} k`
  return new Intl.NumberFormat('fr-CH').format(n)
}

/* ------------------------------------------------------------------ */
/* Identifiant Spotify                                                  */
/* ------------------------------------------------------------------ */

export function spotifyIdFrom(input: string): string | null {
  const m = input.match(/artist[/:]([0-9A-Za-z]{22})/) || input.trim().match(/^([0-9A-Za-z]{22})$/)
  return m ? m[1] : null
}

let spotifyToken: { value: string; until: number } | null = null
async function spotifyApiToken(): Promise<string | null> {
  const id = process.env.SPOTIFY_CLIENT_ID
  const secret = process.env.SPOTIFY_CLIENT_SECRET
  if (!id || !secret) return null
  if (spotifyToken && Date.now() < spotifyToken.until) return spotifyToken.value
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') },
    body: 'grant_type=client_credentials',
  })
  if (!res.ok) return null
  const j = (await res.json()) as { access_token: string; expires_in: number }
  spotifyToken = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 }
  return spotifyToken.value
}

interface SpotifyApiArtist {
  id: string
  name: string
  genres?: string[]
  followers?: { total: number }
  popularity?: number
}

async function spotifyApiSearch(name: string): Promise<SpotifyApiArtist | null> {
  const token = await spotifyApiToken()
  if (!token) return null
  const j = await fetchJson<{ artists: { items: SpotifyApiArtist[] } }>(
    `https://api.spotify.com/v1/search?type=artist&limit=5&q=${encodeURIComponent(name)}`,
    60 * 60_000,
    { Authorization: `Bearer ${token}` },
  )
  const items = j?.artists.items || []
  return items.find((a) => norm(a.name) === norm(name)) || items[0] || null
}

/** Les ~2500 artistes les plus écoutés (kworb) : nom → identifiant Spotify */
async function kworbIndex(): Promise<{ id: string; name: string }[]> {
  const html = await fetchText('https://kworb.net/spotify/listeners.html', 12 * 3600_000)
  if (!html) return []
  return [...html.matchAll(/href="artist\/([0-9A-Za-z]{22})_songs\.html">([^<]+)<\/a>/g)].map((m) => ({ id: m[1], name: decode(m[2]) }))
}

async function musicBrainzSpotify(name: string): Promise<{ id: string; name: string } | null> {
  const s = await fetchJson<{ artists: { id: string; name: string; score: number }[] }>(
    `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(`artist:"${name}"`)}&limit=3&fmt=json`,
    24 * 3600_000,
  )
  const a = (s?.artists || []).find((x) => x.score >= 90 && norm(x.name) === norm(name)) || (s?.artists || []).find((x) => x.score >= 95)
  if (!a) return null
  const d = await fetchJson<{ relations: { url: { resource: string } }[] }>(`https://musicbrainz.org/ws/2/artist/${a.id}?inc=url-rels&fmt=json`, 24 * 3600_000)
  const url = d?.relations.map((r) => r.url.resource).find((u) => u.includes('open.spotify.com/artist/'))
  const id = url ? spotifyIdFrom(url) : null
  return id ? { id, name: a.name } : null
}

export async function findSpotifyArtist(query: string): Promise<{ id: string; name: string; via: string; api?: SpotifyApiArtist } | null> {
  const direct = spotifyIdFrom(query)
  if (direct) return { id: direct, name: '', via: 'lien' }
  const api = await spotifyApiSearch(query).catch(() => null)
  if (api) return { id: api.id, name: api.name, via: 'api', api }
  const idx = await kworbIndex().catch(() => [])
  const hit = idx.find((a) => norm(a.name) === norm(query))
  if (hit) return { ...hit, via: 'kworb' }
  const mb = await musicBrainzSpotify(query).catch(() => null)
  if (mb) return { ...mb, via: 'musicbrainz' }
  return null
}

/* ------------------------------------------------------------------ */
/* Sources                                                              */
/* ------------------------------------------------------------------ */

async function spotifyMonthlyListeners(id: string): Promise<{ name: string | null; listeners: string | null }> {
  const html = await fetchText(`https://open.spotify.com/artist/${id}`, 60 * 60_000)
  if (!html) return { name: null, listeners: null }
  const listeners = html.match(/([\d.,]+\s?[KMB]?) monthly listeners/i)?.[1] || null
  const name = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1] || null
  return { name: name ? decode(name) : null, listeners }
}

interface KworbSongs {
  total: number
  daily: number
  tracks: number
  songs: { title: string; streams: number; daily: number; feature: boolean }[]
  youtubeSlug: string | null
}
async function kworbSongs(id: string): Promise<KworbSongs | null> {
  const html = await fetchText(`https://kworb.net/spotify/artist/${id}_songs.html`, 60 * 60_000)
  if (!html) return null
  const row = (label: string) => int(html.match(new RegExp(`<td class="text">${label}</td><td>([\\d,]+)</td>`))?.[1])
  const songs = [
    ...html.matchAll(/<tr><td class="text"><div>(\*?\s*)<a href="https:\/\/open\.spotify\.com\/track\/[^"]+"[^>]*>(.*?)<\/a><\/div><\/td><td>([\d,]+)<\/td><td>([\d,]*)<\/td>/g),
  ].map((m) => ({ title: decode(m[2]), streams: int(m[3]), daily: int(m[4]), feature: m[1].includes('*') }))
  return {
    total: row('Streams'),
    daily: row('Daily'),
    tracks: row('Tracks'),
    songs,
    youtubeSlug: html.match(/href="\/youtube\/artist\/([^"]+)\.html"/)?.[1] || null,
  }
}

async function kworbYoutube(slug: string) {
  const html = await fetchText(`https://kworb.net/youtube/artist/${slug}.html`, 60 * 60_000)
  if (!html) return null
  const videos = [
    ...html.matchAll(/<tr><td class="text"><div>\*?\s*<a href="\.\.\/video\/[^"]+">(.*?)<\/a><\/div><\/td><td>([\d,]+)<\/td>\s*<td>([\d,]*)<\/td>\s*<td>([^<]*)<\/td>/g),
  ].map((m) => ({ titre: decode(m[1]), vues: compact(int(m[2])), vues_hier: compact(int(m[3])), publie: m[4] }))
  return {
    vues_totales: compact(int(html.match(/Total views:<\/td><td class="nobg">([\d,]+)/)?.[1])),
    vues_par_jour: compact(int(html.match(/Current daily avg:<\/td><td class="nobg">([\d,]+)/)?.[1])),
    top_clips: videos.slice(0, 5),
  }
}

async function deezerArtist(name: string) {
  const s = await fetchJson<{ data: { id: number; name: string }[] }>(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=5`)
  const a = (s?.data || []).find((x) => norm(x.name) === norm(name)) || s?.data?.[0]
  if (!a) return null
  const [info, top, albums] = await Promise.all([
    fetchJson<{ nb_fan: number; nb_album: number; link: string }>(`https://api.deezer.com/artist/${a.id}`),
    fetchJson<{ data: { title: string; rank: number }[] }>(`https://api.deezer.com/artist/${a.id}/top?limit=5`),
    fetchJson<{ data: { title: string; release_date: string; record_type: string }[] }>(`https://api.deezer.com/artist/${a.id}/albums?limit=100`),
  ])
  const releases = [...(albums?.data || [])].sort((x, y) => (y.release_date || '').localeCompare(x.release_date || '')).slice(0, 4)
  return {
    nom: a.name,
    fans: info?.nb_fan ?? null,
    nb_albums_et_singles: info?.nb_album ?? null,
    top_titres: (top?.data || []).map((t) => t.title),
    dernieres_sorties: releases.map((r) => `${r.title} (${r.record_type}, ${r.release_date})`),
    lien: info?.link || `https://www.deezer.com/artist/${a.id}`,
  }
}

/* ------------------------------------------------------------------ */
/* Outils exposés au bot                                                */
/* ------------------------------------------------------------------ */

export async function artistStats(query: string, title?: string) {
  const [found, deezer] = await Promise.all([findSpotifyArtist(query).catch(() => null), deezerArtist(query).catch(() => null)])
  const out: Record<string, unknown> = {}

  if (found) {
    const [page, kw] = await Promise.all([spotifyMonthlyListeners(found.id).catch(() => null), kworbSongs(found.id).catch(() => null)])
    const yt = kw?.youtubeSlug ? await kworbYoutube(kw.youtubeSlug).catch(() => null) : null
    let songs = kw?.songs || []
    if (title) songs = songs.filter((s) => norm(s.title).includes(norm(title)))
    out.spotify = {
      nom: page?.name || found.name || query,
      lien: `https://open.spotify.com/artist/${found.id}`,
      auditeurs_mensuels: page?.listeners ?? 'inconnu',
      ...(found.api
        ? { abonnes: found.api.followers?.total, popularite_sur_100: found.api.popularity, genres: found.api.genres }
        : {}),
      ...(kw
        ? {
            streams_total: compact(kw.total),
            streams_total_exact: kw.total,
            streams_par_jour: compact(kw.daily),
            nombre_de_titres: kw.tracks,
            [title ? 'titres_correspondants' : 'top_titres']: songs
              .slice(0, title ? 10 : 8)
              .map((s) => `${s.title}${s.feature ? ' (feat.)' : ''} : ${compact(s.streams)} streams (${compact(s.daily)}/jour)`),
            source_streams: `https://kworb.net/spotify/artist/${found.id}_songs.html`,
          }
        : { streams: 'pas de suivi des streams sur kworb pour cet artiste (trop petit ou trop récent)' }),
    }
    if (yt) out.youtube = yt
  } else {
    out.spotify =
      'Artiste introuvable automatiquement. Cherche son lien open.spotify.com/artist/… sur le web, puis rappelle cet outil avec ce lien.'
  }
  if (deezer) out.deezer = deezer
  return out
}

const COUNTRIES: Record<string, string> = {
  suisse: 'ch', france: 'fr', monde: 'global', global: 'global', belgique: 'be', canada: 'ca', usa: 'us', 'etats-unis': 'us',
  uk: 'gb', 'royaume-uni': 'gb', allemagne: 'de', italie: 'it', espagne: 'es', 'pays-bas': 'nl', maroc: 'ma', senegal: 'sn',
}

export async function spotifyChart(country = 'ch', period: 'daily' | 'weekly' = 'daily', limit = 15) {
  const code = COUNTRIES[norm(country)] || COUNTRIES[country.toLowerCase()] || country.toLowerCase().slice(0, 6)
  const url = `https://kworb.net/spotify/country/${code}_${period}.html`
  const html = await fetchText(url, 60 * 60_000)
  if (!html) return { erreur: `Classement introuvable pour « ${country} » (${code}).` }
  const date = html.match(/(\d{4}\/\d{2}\/\d{2})/)?.[1] || null
  const rows = [...html.matchAll(/<tr><td class="np">(\d+)<\/td>\s*<td class="np">([^<]*)<\/td>\s*<td class="text mp"><div>(.*?)<\/div><\/td>([\s\S]*?)<\/tr>/g)]
    .slice(0, Math.min(50, limit))
    .map((m) => {
      const cells = [...m[4].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((c) => c[1])
      const numbers = cells.filter((c) => /^[\d,]+$/.test(c))
      return {
        rang: Number(m[1]),
        evolution: m[2],
        titre: decode(m[3]),
        streams: numbers[2] ? compact(int(numbers[2])) : undefined, // jours, meilleur rang, streams…
        total: numbers.length ? compact(int(numbers[numbers.length - 1])) : undefined,
      }
    })
  return { pays: code, periode: period === 'daily' ? 'jour' : 'semaine', date, classement: rows, source: url }
}
