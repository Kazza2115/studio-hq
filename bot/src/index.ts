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
import { rmSync } from 'node:fs'
import pino from 'pino'
import { config } from './config.js'
import { linkWhatsapp, memberForJids } from './db.js'
import { answer } from './brain.js'
import { UPDATE_EXIT_CODE, canSelfUpdate, localVersion, newVersionAvailable } from './update.js'
import { getAnnounceGroup, setAnnounceGroup, startNotifier } from './notifier.js'

// Bibliothèque WhatsApp très bavarde : on n'affiche que ses erreurs (LOG_LEVEL=warn pour plus de détails)
let busy = 0 // demandes en cours de traitement (on ne redémarre pas au milieu)

async function restartForUpdate(reason: string) {
  console.log(`🔄 ${reason} : redémarrage pour mise à jour…`)
  while (busy > 0) await new Promise((r) => setTimeout(r, 1000))
  process.exit(UPDATE_EXIT_CODE)
}

// Vérifie toutes les 30 minutes s'il existe une nouvelle version sur GitHub
if (canSelfUpdate) {
  setInterval(async () => {
    try {
      const v = await newVersionAvailable()
      if (v) await restartForUpdate(`Nouvelle version ${v.slice(0, 7)}`)
    } catch (e) {
      console.warn(`Vérification des mises à jour impossible : ${e instanceof Error ? e.message : e}`)
    }
  }, 30 * 60_000)
}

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

let notifier: ReturnType<typeof setInterval> | null = null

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
      if (notifier) clearInterval(notifier)
      notifier = startNotifier((jid, text) => sock.sendMessage(jid, { text }))
      console.log(`✅ Connecté à WhatsApp en tant que ${sock.user?.name || sock.user?.id}`)
      console.log(`   Dans les groupes, je réponds aux messages contenant « ${config.trigger} ». Laisse cette fenêtre ouverte.`)
      console.log(
        canSelfUpdate
          ? `   Version ${localVersion().slice(0, 7) || 'inconnue'} · mises à jour automatiques activées.`
          : '   Mises à jour automatiques désactivées (lance le bot avec « npm start »).',
      )
    }
    if (u.connection === 'close') {
      if (notifier) clearInterval(notifier)
      notifier = null
      const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        console.error('Session WhatsApp déconnectée depuis le téléphone : un nouveau QR code va s’afficher.')
        rmSync(config.authDir, { recursive: true, force: true })
        process.exit(1) // le lanceur redémarre le bot, qui affiche un nouveau QR code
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
  remember(chat, `${pushName} : ${text.slice(0, 300)}`)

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

  // « Bot Studio mets-toi à jour » : vérifie et installe la dernière version (admins)
  if (/^(mets?[- ]toi [aà] jour|mise [aà] jour|update)\b/i.test(request)) {
    const who = await memberForJids(senderIds)
    if (!who || who.role !== 'admin') return void reply('Seul un admin du studio peut lancer une mise à jour.')
    if (!canSelfUpdate) return void reply('Je ne peux pas me mettre à jour seul : relance-moi avec « npm start » sur l’ordinateur.')
    try {
      const v = await newVersionAvailable()
      if (!v) return void reply(`Je suis déjà à jour (version ${localVersion().slice(0, 7)}) 👍`)
      await reply(`Nouvelle version trouvée (${v.slice(0, 7)}), je me mets à jour… je reviens dans une minute.`)
      return void restartForUpdate('Demande de mise à jour')
    } catch (e) {
      return void reply(`Impossible de vérifier les mises à jour : ${e instanceof Error ? e.message : e}`)
    }
  }

  // Annonces des nouveautés du site dans ce groupe (admins)
  if (group && /^(annonces? ici|active[rz]? les annonces)\b/i.test(request)) {
    const who = await memberForJids(senderIds)
    if (!who || who.role !== 'admin') return void reply('Seul un admin du studio peut choisir le groupe des annonces.')
    await setAnnounceGroup(chat)
    return void reply('📣 C’est noté : j’annoncerai ici les nouvelles sessions et dépenses ajoutées sur le site.')
  }
  if (/^(stop|arr[eê]te|d[ée]sactive[rz]?) (les )?annonces\b/i.test(request)) {
    const who = await memberForJids(senderIds)
    if (!who || who.role !== 'admin') return void reply('Seul un admin du studio peut désactiver les annonces.')
    await setAnnounceGroup(null)
    return void reply('🔕 Annonces désactivées. « Bot Studio annonces ici » pour les réactiver.')
  }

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

  // Premier échange dans un groupe : il devient le groupe des annonces (si aucun n'est encore choisi)
  if (group && !(await getAnnounceGroup())) {
    await setAnnounceGroup(chat)
    await sock.sendMessage(chat, {
      text: `📣 J’annoncerai désormais dans ce groupe les sessions et dépenses ajoutées sur le site. (« ${config.trigger} stop annonces » pour arrêter)`,
    })
  }

  await sock.sendPresenceUpdate('composing', chat)
  busy++
  try {
    const out = await answer({ me: member, text: request || text, recent: recent(chat).slice(0, -1) })
    await reply(out)
    remember(chat, `${config.botName} (toi) : ${out.slice(0, 300)}`)
  } finally {
    busy--
    await sock.sendPresenceUpdate('paused', chat)
  }
}

start().catch((e) => {
  console.error(e)
  process.exit(1)
})
