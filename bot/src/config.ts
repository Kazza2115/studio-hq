import { readFileSync, existsSync } from 'node:fs'

// Chargement minimal d'un fichier .env (sans dépendance)
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

function need(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Variable d'environnement manquante : ${name} (voir .env.example)`)
  return v
}

export const config = {
  supabaseUrl: need('SUPABASE_URL'),
  supabaseServiceKey: need('SUPABASE_SERVICE_ROLE_KEY'),
  allowedGroups: (process.env.WA_ALLOWED_GROUPS || '').split(',').map((s) => s.trim()).filter(Boolean),
  pairingNumber: (process.env.WA_PAIRING_NUMBER || '').replace(/\D/g, ''),
  botName: process.env.BOT_NAME || 'Studio',
  appUrl: (process.env.APP_URL || '').replace(/\/$/, ''),
  authDir: process.env.WA_AUTH_DIR || 'auth',
  model: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
}
