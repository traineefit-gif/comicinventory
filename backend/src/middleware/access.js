import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { OAuth2Client } from 'google-auth-library'
import { AI_SHOP_LIMIT, GOOGLE_CLIENT_ID, HOST, PRODUCTION, SESSION_MAX_MS, SESSION_IDLE_MS, SHARED_STATE } from '../config.js'
import { authorizedGoogleEmail, loadStaffAccounts, sessionProfile } from '../lib/staff-auth.js'
import { PgRateLimitStore, openPgSessionStore, pgChallengeStore } from '../lib/pg-session-store.js'

const STAFF_DELETES = /^\/(books|cards)\/\d+\/?$/ // paths under /api
const browserCookieLifetime = Math.min(SESSION_MAX_MS, SESSION_IDLE_MS)
const secure = PRODUCTION || process.env.APP_ORIGIN?.startsWith('https://') === true
const cookie = secure ? '__Host-inventory' : 'inventory'
const cookieOptions = { path: '/', httpOnly: true, sameSite: 'strict', secure }
const digest = key => createHash('sha256').update(key).digest()
const googleAccountId = email => digest(`google:${GOOGLE_CLIENT_ID}:${email}`).toString('hex')
const randomToken = () => randomBytes(32).toString('base64url')
const readCookie = (req, name) => req.get('cookie')?.split(/;\s*/)
  .find(value => value.startsWith(name + '='))?.slice(name.length + 1)

// A named limiter is shared across serverless instances when SHARED_STATE is on.
// by: 'ip' (default), 'user' (the signed-in staff member, falling back to the IP) or 'shop' (one count for everyone).
export function limiter(limit, name, by = 'ip') {
  return rateLimit({
    windowMs: 60000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'too many requests' },
    ...(name && SHARED_STATE && { store: new PgRateLimitStore(name + ':') }),
    ...(by !== 'ip' && { keyGenerator: (req) => by === 'shop' ? 'shop' : userKey(req) }),
  })
}
// The staff name is hashed so SYS_rate_limits holds no personal data.
const userKey = (req) => req.user?.name ? 'u:' + digest('limit:' + req.user.name).toString('hex').slice(0, 32) : 'ip:' + ipKeyGenerator(req.ip)

// The card AI calls count per staff member and against one shop-wide cap per minute, so no one person can spend
// the shared Gemini / Tavily quota, and the counts hold however many serverless instances are running.
const aiShop = limiter(AI_SHOP_LIMIT, 'ai-shop', 'shop')
export const aiLimit = (limit, name) => [limiter(limit, name, 'user'), aiShop]

function memoryChallengeStore(capacity) {
  const challenges = new Map()
  return {
    async create(nonce, expires) {
      const now = Date.now()
      for (const [key, until] of challenges) if (until <= now) challenges.delete(key)
      if (challenges.size >= capacity) return false
      challenges.set(nonce, expires)
      return true
    },
    async valid(nonce) { return challenges.get(nonce) > Date.now() },
    async delete(nonce) { challenges.delete(nonce) },
  }
}

async function openSessions(accounts) {
  if (SHARED_STATE) return openPgSessionStore(accounts)
  const { openSessionStore } = await import('../lib/session-store.js')
  return openSessionStore(accounts)
}

function accounts() {
  const value = process.env.AUTH_USERS
  if (!value) return []
  try {
    const users = JSON.parse(value)
    const keys = new Set(), names = new Set()
    if (!Array.isArray(users) || !users.length) throw new Error()
    return users.map(({ name, role, hash }) => {
      if (typeof name !== 'string' || !/^[\p{L}\p{M}\p{N} ._-]{1,64}$/u.test(name) || !name.trim() ||
          !['staff', 'admin'].includes(role) || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash) ||
          keys.has(hash) || names.has(name)) throw new Error()
      names.add(name)
      keys.add(hash)
      return { id: digest('key:' + hash).toString('hex'), user: { name, role }, hash: Buffer.from(hash, 'hex') }
    })
  } catch {
    throw new Error('Configure AUTH_USERS with unique names, roles and SHA-256 access key hashes')
  }
}

function installGoogleLogin(app, accountsById, establishSession, refreshStaff) {
  const client = new OAuth2Client()
  const challengeCookie = secure ? '__Host-inventory-google' : 'inventory-google'
  const challengeLifetime = 10 * 60 * 1000
  const challenges = SHARED_STATE ? pgChallengeStore(4096) : memoryChallengeStore(4096)

  app.get('/api/session/config', limiter(30, 'config'), async (req, res) => {
    let nonce = readCookie(req, challengeCookie)
    if (!await challenges.valid(nonce)) {
      nonce = randomToken()
      if (!await challenges.create(nonce, Date.now() + challengeLifetime)) {
        return res.status(503).json({ error: 'login capacity reached' })
      }
      res.cookie(challengeCookie, nonce, { ...cookieOptions, maxAge: challengeLifetime })
    }
    res.json({ googleClientId: GOOGLE_CLIENT_ID, nonce })
  })

  app.post('/api/session/google', limiter(10, 'google'), async (req, res) => {
    const nonce = readCookie(req, challengeCookie)
    if (!await challenges.valid(nonce)) return res.status(401).json({ error: 'google challenge expired' })
    const credential = req.body?.credential
    if (typeof credential !== 'string' || credential.length > 8192 || !credential) {
      return res.status(401).json({ error: 'invalid credentials' })
    }
    let identity
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID })
      identity = ticket.getPayload()
    } catch {
      return res.status(401).json({ error: 'invalid credentials' })
    }
    if (identity?.nonce !== nonce) return res.status(401).json({ error: 'invalid credentials' })
    await refreshStaff(true)
    const accountId = googleAccountId(authorizedGoogleEmail(identity))
    const user = accountsById.get(accountId)
    if (!user) return res.status(403).json({ error: 'staff access denied' })
    if (!await challenges.valid(nonce)) return res.status(401).json({ error: 'google challenge expired' })
    await establishSession(req, res, accountId)
    await challenges.delete(nonce)
    res.clearCookie(challengeCookie, cookieOptions).json(sessionProfile(user))
  })
}

export async function installAccess(app) {
  if (GOOGLE_CLIENT_ID && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID)) {
    throw new Error('GOOGLE_CLIENT_ID must be a Google OAuth web client ID')
  }
  const users = GOOGLE_CLIENT_ID ? [] : accounts()
  const accountsById = new Map(users.map(({ id, user }) => [id, user]))
  let sessions, pendingStaffRefresh
  let staffExpires = 0
  function refreshStaff(force = false) {
    if (!GOOGLE_CLIENT_ID || (!force && Date.now() < staffExpires)) return
    pendingStaffRefresh ??= loadStaffAccounts().then(async staff => {
      const fresh = new Map()
      for (const [email, user] of staff) if (user) fresh.set(googleAccountId(email), user)
      for (const id of [...accountsById.keys()]) {
        if (fresh.has(id)) continue
        await sessions?.revokeAccount(id)
        accountsById.delete(id)
      }
      for (const [id, user] of fresh) accountsById.set(id, user)
      staffExpires = Date.now() + 30_000
    }).finally(() => { pendingStaffRefresh = undefined })
    return pendingStaffRefresh
  }
  const origin = process.env.APP_ORIGIN
  if ((PRODUCTION || !['127.0.0.1', '::1'].includes(HOST)) &&
      (!URL.canParse(origin) || new URL(origin).origin !== origin || !origin.startsWith('https://'))) {
    throw new Error('APP_ORIGIN must be the public HTTPS origin without a trailing slash')
  }
  app.use('/api', (req, res, next) => {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)
    const expected = origin || ('http://' + req.get('host'))
    if ((!origin && !local) || (req.get('origin') && req.get('origin') !== expected) ||
        (req.get('sec-fetch-site') && !['same-origin', 'none'].includes(req.get('sec-fetch-site')))) {
      return res.status(403).json({ error: 'origin denied' })
    }
    if ((!['GET', 'HEAD'].includes(req.method) || req.path === '/session/config') && req.get('X-Inventory') !== '1') {
      return res.status(403).json({ error: 'missing request header' })
    }
    next()
  })

  const authConfigured = Boolean(GOOGLE_CLIENT_ID || users.length)
  if (PRODUCTION && !authConfigured) throw new Error('Configure GOOGLE_CLIENT_ID or AUTH_USERS for production')
  await refreshStaff()
  sessions = authConfigured ? await openSessions(accountsById) : null
  const tokenOf = req => readCookie(req, cookie)
  async function readSessionUser(token) {
    const user = await sessions?.user(token)
    if (!user || !GOOGLE_CLIENT_ID || Date.now() < staffExpires) return user
    await refreshStaff()
    return await sessions.user(token)
  }
  const setSessionCookie = (res, token) => res.cookie(cookie, token, { ...cookieOptions, maxAge: browserCookieLifetime })
  async function establishSession(req, res, accountId) {
    const token = randomToken()
    await sessions.replace(token, tokenOf(req), accountId)
    setSessionCookie(res, token)
  }

  if (GOOGLE_CLIENT_ID) installGoogleLogin(app, accountsById, establishSession, refreshStaff)
  else app.get('/api/session/config', (_req, res) => res.json({ googleClientId: null, keyLoginEnabled: Boolean(users.length) }))

  if (users.length) {
    app.post('/api/session', limiter(10, 'key'), async (req, res) => {
      const key = req.body?.key
      if (typeof key !== 'string' || !/^[\w-]{43}$/.test(key)) return res.status(401).json({ error: 'invalid credentials' })
      const hash = digest(key)
      const account = users.find(a => timingSafeEqual(hash, a.hash))
      if (!account) return res.status(401).json({ error: 'invalid credentials' })
      await establishSession(req, res, account.id)
      res.json(sessionProfile(account.user))
    })
  }
  app.delete('/api/session', async (req, res) => {
    await sessions?.delete(tokenOf(req))
    res.clearCookie(cookie, cookieOptions).status(204).end()
  })
  app.get('/api/session', async (req, res) => {
    const token = tokenOf(req)
    const user = await readSessionUser(token)
    if (!user) {
      if (token) res.clearCookie(cookie, cookieOptions)
      return res.status(204).end()
    }
    setSessionCookie(res, token).json(sessionProfile(user))
  })
  app.use('/api', async (req, res, next) => {
    req.user = await readSessionUser(tokenOf(req))
    if (!req.user) return res.status(401).json({ error: 'authentication required' })
    // any staff member may delete a book or a card; every other delete (shelves, card sets) stays admin-only
    if (req.method === 'DELETE' && req.user.role !== 'admin' && !STAFF_DELETES.test(req.path)) return res.status(403).json({ error: 'forbidden' })
    next()
  })
  // ISBN lookup runs for every scan on the receive page and only reaches the AI for books not in stock yet,
  // so it counts per staff member only, not against the shop-wide AI cap.
  app.use('/api/books/lookup', limiter(60, 'book-lookup', 'user'))
  // cover prices call openBD once per page of the pricing list
  app.use('/api/books/cover-prices', limiter(60, 'cover-prices', 'user'))
  return () => sessions?.close()
}
