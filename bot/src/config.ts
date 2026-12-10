import { readFileSync, existsSync } from 'node:fs'

// Chargement minimal du fichier de configuration (sans dépendance) : .env ou config.txt
const configFile = ['.env', 'config.txt', 'config.txt.txt'].find((f) => existsSync(f))
if (configFile) {
  for (const line of readFileSync(configFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

function need(name: string): string {
  const v = process.env[name]
  if (!v) {
    console.error(`\n❌ Clé manquante : ${name}.\n   Complète-la dans config.txt (modèle : config.example.txt), puis relance « npm start ».\n`)
    process.exit(3) // le lanceur s'arrête au lieu de relancer en boucle
  }
  return v
}

// Les deux clés secrètes sont vérifiées dès le démarrage
need('SUPABASE_SERVICE_ROLE_KEY')
need('ANTHROPIC_API_KEY')
if (configFile) console.log(`Configuration lue dans ${configFile}`)

export const config = {
  supabaseUrl: process.env.SUPABASE_URL || 'https://ukypspiahqsfdiufandu.supabase.co',
  supabaseServiceKey: need('SUPABASE_SERVICE_ROLE_KEY'),
  allowedGroups: (process.env.WA_ALLOWED_GROUPS || '').split(',').map((s) => s.trim()).filter(Boolean),
  pairingNumber: (process.env.WA_PAIRING_NUMBER || '').replace(/\D/g, ''),
  botName: 'Bot Studio',
  // Formule qui appelle le bot dans un groupe (insensible aux majuscules). « Studio » seul ne suffit pas.
  trigger: process.env.BOT_TRIGGER || 'Bot Studio',
  appUrl: (process.env.APP_URL || 'https://kazza2115.github.io/studio-hq').replace(/\/$/, ''),
  authDir: process.env.WA_AUTH_DIR || 'auth',
  // Haiku 5.5 : rapide et ~40× moins cher qu'Opus. Autres choix : claude-sonnet-5-5, claude-opus-5-5
  model: process.env.CLAUDE_MODEL || 'claude-haiku-5-5',
}
