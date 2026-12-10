// Lanceur du bot : met à jour le code depuis GitHub, compile, démarre le bot et le relance
// s'il s'arrête. config.txt, .env et le dossier auth (connexion WhatsApp) ne sont jamais touchés.
//
//   npm start            → lanceur (mises à jour automatiques)
//   AUTO_UPDATE=off      → dans config.txt pour désactiver les mises à jour
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import * as tar from 'tar'

const REPO = 'Kazza2115/studio-hq'
const BRANCH = 'main'
const VERSION_URL = process.env.STUDIO_VERSION_URL || `https://api.github.com/repos/${REPO}/commits/${BRANCH}`
const TARBALL_URL = process.env.STUDIO_TARBALL_URL || `https://codeload.github.com/${REPO}/tar.gz/refs/heads/${BRANCH}`
const UPDATE_EXIT_CODE = 42 // code de sortie du bot quand une nouvelle version est disponible
const isWindows = process.platform === 'win32'

function readConfigValue(name) {
  if (process.env[name] !== undefined) return process.env[name]
  for (const f of ['.env', 'config.txt', 'config.txt.txt']) {
    if (!existsSync(f)) continue
    const m = readFileSync(f, 'utf8').match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`, 'm'))
    if (m) return m[1].replace(/^["']|["']$/g, '')
  }
  return undefined
}
const autoUpdate = readConfigValue('AUTO_UPDATE') !== 'off'

const localVersion = () => (existsSync('.version') ? readFileSync('.version', 'utf8').trim() : '')

async function remoteVersion() {
  const res = await fetch(VERSION_URL, { headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'studio-hq-bot' } })
  if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`)
  return (await res.text()).trim()
}

function run(cmd, args) {
  // npm et npx sont des scripts .cmd sous Windows : il faut passer par le shell
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: isWindows })
  return r.status === 0
}

/** Télécharge et installe la dernière version si besoin. Retourne true si le code a changé. */
async function update() {
  if (!autoUpdate) return false
  let remote
  try {
    remote = await remoteVersion()
  } catch (e) {
    console.warn(`⚠️ Vérification des mises à jour impossible (${e.message}). On démarre avec la version actuelle.`)
    return false
  }
  if (remote === localVersion()) return false

  console.log(`⬇️  Nouvelle version du bot (${remote.slice(0, 7)}), téléchargement…`)
  const dir = mkdtempSync(join(tmpdir(), 'studio-hq-'))
  try {
    const file = join(dir, 'code.tar.gz')
    const res = await fetch(TARBALL_URL, { headers: { 'User-Agent': 'studio-hq-bot' } })
    if (!res.ok || !res.body) throw new Error(`téléchargement refusé (${res.status})`)
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file))

    const before = existsSync('package-lock.json') ? readFileSync('package-lock.json', 'utf8') : ''
    // Le code source est remplacé en entier (les fichiers supprimés sur GitHub disparaissent aussi)
    rmSync('src', { recursive: true, force: true })
    await tar.x({
      file,
      cwd: '.',
      strip: 2, // « studio-hq-main/bot/… » → « … »
      filter: (path) => {
        const parts = path.split('/')
        if (parts[1] !== 'bot' || parts.length < 3) return false
        const top = parts[2]
        return !['config.txt', 'config.txt.txt', '.env', 'auth', 'node_modules', '.version'].includes(top)
      },
    })
    writeFileSync('.version', remote)

    const after = existsSync('package-lock.json') ? readFileSync('package-lock.json', 'utf8') : ''
    if (before !== after || !existsSync('node_modules')) {
      console.log('📦 Installation des nouvelles dépendances…')
      if (!run('npm', ['install', '--no-audit', '--no-fund'])) throw new Error('npm install a échoué')
    }
    console.log('✅ Bot mis à jour.')
    return true
  } catch (e) {
    console.error(`❌ Mise à jour impossible : ${e.message}. On garde la version actuelle.`)
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function build() {
  console.log('🔨 Compilation…')
  return run('npx', ['tsc', '-p', '.'])
}

function startBot() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['dist/index.js'], { stdio: 'inherit', env: { ...process.env, STUDIO_LAUNCHER: '1' } })
    const stop = () => child.kill('SIGINT')
    process.once('SIGINT', stop)
    child.on('exit', (code) => {
      process.removeListener('SIGINT', stop)
      resolve(code)
    })
  })
}

let stopping = false
process.on('SIGINT', () => {
  stopping = true
})

let fails = 0
while (!stopping) {
  await update()
  if (!build()) {
    if (!existsSync('dist/index.js')) {
      console.error('❌ La compilation a échoué et aucune version précédente n’est disponible.')
      process.exit(1)
    }
    console.warn('⚠️ Compilation impossible : on relance la version précédente.')
  }
  const code = await startBot()
  if (stopping) break
  if (code === UPDATE_EXIT_CODE) {
    fails = 0
    continue
  }
  if (code === 0) break
  if (code === 3) {
    console.error('Configuration incomplète : le lanceur s’arrête.')
    process.exit(3)
  }
  fails++
  const wait = Math.min(60, 5 * fails)
  console.warn(`⚠️ Le bot s’est arrêté (code ${code}). Redémarrage dans ${wait} s…`)
  await new Promise((r) => setTimeout(r, wait * 1000))
}
console.log('👋 Bot arrêté.')
