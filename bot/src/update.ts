import { existsSync, readFileSync } from 'node:fs'

// Vérification des mises à jour (le téléchargement est fait par launcher.mjs au redémarrage)
const VERSION_URL = process.env.STUDIO_VERSION_URL || 'https://api.github.com/repos/Kazza2115/studio-hq/commits/main'
export const UPDATE_EXIT_CODE = 42

/** Lancé via « npm start » (lanceur) ? Sinon on ne peut pas se redémarrer seul. */
export const canSelfUpdate = process.env.STUDIO_LAUNCHER === '1' && process.env.AUTO_UPDATE !== 'off'

export const localVersion = () => (existsSync('.version') ? readFileSync('.version', 'utf8').trim() : '')

export async function newVersionAvailable(): Promise<string | null> {
  const res = await fetch(VERSION_URL, { headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'studio-hq-bot' } })
  if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`)
  const remote = (await res.text()).trim()
  return remote && remote !== localVersion() ? remote : null
}
