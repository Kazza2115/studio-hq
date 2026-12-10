import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  isJidGroup,
  jidNormalizedUser,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from 'baileys'
import qrcode from 'qrcode-terminal'
import pino from 'pino'
import { config } from './config.js'
import { linkWhatsapp, memberForJids } from './db.js'
import { answer } from './brain.js'

// Bibliothèque WhatsApp très bavarde : on n'affiche que ses erreurs (LOG_LEVEL=warn pour plus de détails)
const logger = pino({ level: process.env.LOG_LEVEL || 'error' })

/** Derniers messages de chaque discussion (pour donner du contexte à Claude) */
const history = new Map<string, { at: number; line: string }[]>()
function remember(chat: string, line: string) {
  const list = history.get(chat) || []
  list.push({ at: Date.now(), line })
  history.set(chat, list.slice(-12))
}
function recent(chat: string) {
  const cutoff = Date.now() - 45 * 60_000
  return (history.get(chat) || []).filter((x) => x.at > cutoff).map((x) => x.line)
}

function textOf(msg: WAMessage): string {
  const m = msg.message
  return (m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || '').trim()
}

function contextInfo(msg: WAMessage) {
  const m = msg.message
  return m?.extendedTextMessage?.contextInfo || m?.imageMessage?.contextInfo || m?.videoMessage?.contextInfo || undefined
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(config.authDir)
  const { version } = await fetchLatestBaileysVersion()
  const sock: WASocket = makeWASocket({
    version,
    auth: state,
    logger,
    markOnlineOnConnect: false,
    shouldSyncHistoryMessage: () => false, // inutile de rapatrier l'historique des discussions
  })

  sock.ev.on('creds.update', saveCreds)

  let pairingAsked = false
  sock.ev.on('connection.update', async (u) => {
    if (u.qr) {
      if (config.pairingNumber && !pairingAsked) {
        pairingAsked = true
        const code = await sock.requestPairingCode(config.pairingNumber)
        console.log(`\nCode d'appairage : ${code}\nWhatsApp (téléphone du bot) → Appareils connectés → Connecter un appareil → « Lier avec le numéro de téléphone ».\n`)
      } else if (!config.pairingNumber) {
        console.log('\nScanne ce QR code avec le WhatsApp du bot (Appareils connectés → Connecter un appareil) :\n')
        qrcode.generate(u.qr, { small: true })
      }
    }
    if (u.connection === 'open') {
      console.log(`✅ Connecté à WhatsApp en tant que ${sock.user?.name || sock.user?.id}`)
      console.log(`   Dans les groupes, je réponds aux messages contenant « ${config.trigger} ». Laisse cette fenêtre ouverte.`)
    }
    if (u.connection === 'close') {
      const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        console.error(`Session WhatsApp déconnectée. Supprime le dossier « ${config.authDir} » et relance pour rescanner le QR code.`)
        process.exit(1)
      }
      console.warn(`Connexion fermée (${code ?? 'inconnu'}), reconnexion dans 3 s…`)
      setTimeout(start, 3000)
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return
    for (const msg of messages) {
      try {
        await handle(sock, msg)
      } catch (e) {
        console.error('Erreur de traitement :', e)
      }
    }
  })
}

async function handle(sock: WASocket, msg: WAMessage) {
  const chat = msg.key.remoteJid
  if (!chat || msg.key.fromMe || chat === 'status@broadcast') return
  const text = textOf(msg)
  if (!text) return

  const group = Boolean(isJidGroup(chat))
  const senderIds = [msg.key.participant, msg.key.participantAlt, group ? undefined : chat, group ? undefined : msg.key.remoteJidAlt]
    .filter((x): x is string => Boolean(x))
    .map((j) => jidNormalizedUser(j))
  const pushName = msg.pushName || 'Quelqu’un'
  if (group) remember(chat, `${pushName} : ${text.slice(0, 300)}`)

  if (group && config.allowedGroups.length && !config.allowedGroups.includes(chat)) return

  // Le bot réagit : en privé, si on le mentionne, si on répond à l'un de ses messages, ou si le message commence par son nom.
  const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j) => jidNormalizedUser(j!))
  const ctx = contextInfo(msg)
  const mentioned = (ctx?.mentionedJid || []).some((j) => me.includes(jidNormalizedUser(j)))
  const repliedToBot = Boolean(ctx?.participant && me.includes(jidNormalizedUser(ctx.participant)))
  // « Bot Studio » n'importe où dans le message (mot entier), avec ponctuation éventuelle autour
  const words = config.trigger.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  const nameRe = new RegExp(`(^|[^\\p{L}\\p{N}])[@!]?${words}(?![\\p{L}\\p{N}])[\\s,:!.?-]*`, 'iu')
  const named = nameRe.test(text)
  if (group && !mentioned && !repliedToBot && !named) return

  // Retire la mention (« @4179… ») et la formule « Bot Studio » du texte de la demande
  const request = text.replace(/@\d+\s*/g, '').replace(nameRe, ' ').replace(/\s+/g, ' ').trim()
  console.log(`📩 ${pushName}${group ? ' (groupe)' : ' (privé)'} : ${text.slice(0, 120)}`)
  const reply = async (t: string) => {
    await sock.sendMessage(chat, { text: t }, { quoted: msg })
    console.log(`📤 Réponse : ${t.replace(/\n/g, ' ').slice(0, 160)}`)
  }

  if (/^groupe$/i.test(request)) return void reply(`Identifiant de ce groupe : ${chat}`)

  const link = request.match(/^lier\s+(\d{6})$/i)
  if (link) {
    try {
      const who = await linkWhatsapp(senderIds, link[1])
      return void reply(`C’est noté ${who.display_name}, ton WhatsApp est lié à ton compte du studio 👍`)
    } catch (e) {
      return void reply(`Impossible de lier ton compte : ${e instanceof Error ? e.message : e}`)
    }
  }

  const member = await memberForJids(senderIds)
  if (!member) {
    return void reply(
      `Je ne te connais pas encore ${pushName} 🙂\nDans l’appli${config.appUrl ? ` (${config.appUrl})` : ''} : *Profil → Lier WhatsApp*, puis envoie « ${config.trigger} lier » suivi de ton code à 6 chiffres.`,
    )
  }

  await sock.sendPresenceUpdate('composing', chat)
  try {
    const out = await answer({ me: member, text: request || text, recent: group ? recent(chat).slice(0, -1) : [] })
    await reply(out)
    if (group) remember(chat, `${config.botName} (assistant) : ${out.slice(0, 300)}`)
  } finally {
    await sock.sendPresenceUpdate('paused', chat)
  }
}

start().catch((e) => {
  console.error(e)
  process.exit(1)
})
