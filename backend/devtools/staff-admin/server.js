// Staff profile editor for developers. Local only: it listens on 127.0.0.1 and refuses to start in production.
// Edits staff_private."MD_Staff" (work profile, role, login status). Personal data in MD_PersonInfo is never read.
// Sign-in is Google, limited to the addresses in DEV_EMAILS. Every change is appended to backend/.data/staff-admin.log.
//
//   npm run staff-admin --prefix backend      then open http://localhost:5180
//
// Needs in backend/.env: DATABASE_URL, GOOGLE_CLIENT_ID, DEV_EMAILS=a@x.com,b@y.com
// and http://localhost:5180 in the OAuth client's Authorized JavaScript origins.
import { randomBytes } from 'node:crypto'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import express from 'express'
import helmet from 'helmet'
import { OAuth2Client } from 'google-auth-library'
import { query } from '../../src/db.js'

const PORT = Number(process.env.STAFF_ADMIN_PORT) || 5180
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() || ''
const DEVS = new Set((process.env.DEV_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean))
const LOG = new URL('../../.data/staff-admin.log', import.meta.url)
const SESSION_MS = 8 * 60 * 60 * 1000
const NONCE_MS = 10 * 60 * 1000

function refuse(why) { console.error('staff-admin: ' + why); process.exit(1) }
if (process.env.NODE_ENV === 'production' || process.env.VERCEL) refuse('local tool, not for production')
if (!CLIENT_ID) refuse('set GOOGLE_CLIENT_ID in backend/.env')
if (!DEVS.size) refuse('set DEV_EMAILS in backend/.env (comma separated Google accounts)')

// ---- fields of MD_Staff ----
const KEY = 'ID_Staff'
const TEXT = ['NickName', 'FullNameTH', 'FullNameEN', 'FullNameJP', 'Email', 'Phone', 'HireType', 'JobTitle', 'Department',
  'Authority', 'Status', 'Language', 'Memo', 'Photo', 'Profile', 'Regular_Workday']
const DATES = ['StartDate', 'HireDate', 'EndDate']
const FIELDS = [...TEXT, ...DATES]
const COLUMNS = [KEY, ...FIELDS].map((c) => `"${c}"`).join(', ')
// login depends on these two, so only known values are accepted
const ALLOWED = { Status: ['Available', 'Resigned'], Authority: ['Non', 'Admin', 'Owner'] }

class Bad extends Error { constructor(status, msg) { super(msg); this.status = status } }

function clean(name, raw) {
  if (raw == null || String(raw).trim() === '') {
    if (name === 'Status' || name === 'Authority') throw new Bad(400, name + ' is required')
    return null
  }
  const v = String(raw).trim()
  if (DATES.includes(name)) {
    const d = new Date(v + 'T00:00:00Z')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new Bad(400, name + ' must be a date YYYY-MM-DD')
    return v
  }
  if (v.length > (name === 'Memo' ? 2000 : 300)) throw new Bad(400, name + ' is too long')
  if (ALLOWED[name] && !ALLOWED[name].includes(v)) throw new Bad(400, name + ' must be one of ' + ALLOWED[name].join(', '))
  if (name === 'Email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Bad(400, 'Email is not an email address')
    return v.toLowerCase()
  }
  return v
}
const dateText = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ?? null)
const rowOut = (r) => Object.fromEntries([KEY, ...FIELDS].map((c) => [c, DATES.includes(c) ? dateText(r[c]) : r[c] ?? null]))

async function audit(by, action, id, fields) {
  await mkdir(new URL('.', LOG), { recursive: true })
  await appendFile(LOG, JSON.stringify({ at: new Date().toISOString(), by, action, id, fields }) + '\n')
}

// ---- sessions and Google sign-in (memory only: restarting the tool signs everyone out) ----
const sessions = new Map() // token -> { email, until }
const nonces = new Map() // nonce -> until
const google = new OAuth2Client(CLIENT_ID)
const sweep = (m) => { const now = Date.now(); for (const [k, v] of m) if ((v.until ?? v) < now) m.delete(k) }
const cookieOf = (req) => (req.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith('sa_session='))?.slice(11)

const app = express()
app.disable('x-powered-by')
const gsi = 'https://accounts.google.com/gsi/'
app.use(helmet({
  contentSecurityPolicy: { directives: {
    'default-src': ["'self'"], 'script-src': ["'self'", gsi + 'client'], 'connect-src': ["'self'", gsi], 'frame-src': [gsi],
    'style-src': ["'self'", "'unsafe-inline'", gsi + 'style'], 'img-src': ["'self'", 'data:', 'https:'], 'frame-ancestors': ["'none'"],
    'upgrade-insecure-requests': null,
  } },
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  strictTransportSecurity: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}))
// only this machine, by name: blocks DNS rebinding and other sites posting here
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`])
app.use((req, res, next) => {
  if (!HOSTS.has(req.get('host') ?? '')) return res.status(421).send('wrong host')
  if (req.method !== 'GET') {
    const origin = req.get('origin')
    if (req.get('x-staff-admin') !== '1' || (origin && !HOSTS.has(origin.replace(/^http:\/\//, '')))) return res.status(403).json({ error: 'forbidden' })
  }
  next()
})
app.use(express.json({ limit: '64kb' }))

const page = (name, type) => async (req, res) => res.type(type).send(await readFile(new URL(name, import.meta.url)))
app.get('/', page('index.html', 'html'))
app.get('/app.js', page('app.js', 'js'))

app.get('/api/config', (req, res) => {
  sweep(nonces)
  if (nonces.size > 200) return res.status(429).json({ error: 'too many sign-in attempts' })
  const nonce = randomBytes(18).toString('base64url')
  nonces.set(nonce, Date.now() + NONCE_MS)
  res.json({ clientId: CLIENT_ID, nonce })
})

app.post('/api/login', async (req, res) => {
  const { credential, nonce } = req.body ?? {}
  if (typeof credential !== 'string' || typeof nonce !== 'string' || !nonces.has(nonce)) return res.status(401).json({ error: 'sign-in expired, reload the page' })
  nonces.delete(nonce)
  let id
  try { id = (await google.verifyIdToken({ idToken: credential, audience: CLIENT_ID })).getPayload() } catch { return res.status(401).json({ error: 'invalid Google sign-in' }) }
  const email = id?.email_verified === true && id.nonce === nonce ? String(id.email).toLowerCase() : ''
  if (!DEVS.has(email)) return res.status(403).json({ error: 'this Google account is not in DEV_EMAILS' })
  sweep(sessions)
  const token = randomBytes(32).toString('base64url')
  sessions.set(token, { email, until: Date.now() + SESSION_MS })
  res.set('Set-Cookie', `sa_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`)
  res.json({ email })
})

app.use('/api', (req, res, next) => {
  const s = sessions.get(cookieOf(req) ?? '')
  if (!s || s.until < Date.now()) return res.status(401).json({ error: 'signed out' })
  req.dev = s.email
  next()
})

app.get('/api/me', (req, res) => res.json({ email: req.dev }))
app.post('/api/logout', (req, res) => {
  sessions.delete(cookieOf(req))
  res.set('Set-Cookie', 'sa_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0').json({ ok: true })
})

app.get('/api/staff', async (req, res) => {
  const { rows } = await query(`SELECT ${COLUMNS} FROM staff_private."MD_Staff" ORDER BY "Status" = 'Available' DESC, "ID_Staff"`)
  const choices = {}
  for (const c of ['HireType', 'Department', 'JobTitle', 'Language']) {
    choices[c] = (await query(`SELECT DISTINCT "${c}" AS v FROM staff_private."MD_Staff" WHERE NULLIF(btrim("${c}"), '') IS NOT NULL ORDER BY 1`)).rows.map((r) => r.v)
  }
  res.json({ staff: rows.map(rowOut), choices: { ...choices, ...ALLOWED } })
})

// body: { changes: { field: newValue }, before: { field: valueWhenLoaded } }
// the update only applies if those fields still hold what the page loaded, so two devs cannot overwrite each other
app.patch('/api/staff/:id', async (req, res) => {
  const id = String(req.params.id)
  const changes = req.body?.changes ?? {}
  const before = req.body?.before ?? {}
  const names = Object.keys(changes)
  if (!names.length || names.some((n) => !FIELDS.includes(n))) throw new Bad(400, 'unknown or empty changes')
  const params = [id]
  const sets = names.map((n) => { params.push(clean(n, changes[n])); return `"${n}" = $${params.length}` })
  const checks = names.map((n) => { params.push(before[n] == null || before[n] === '' ? null : String(before[n])); return `"${n}"::text IS NOT DISTINCT FROM $${params.length}` })
  const { rows } = await query(
    `UPDATE staff_private."MD_Staff" SET ${sets.join(', ')} WHERE "ID_Staff" = $1 AND ${checks.join(' AND ')} RETURNING ${COLUMNS}`, params)
  if (!rows.length) {
    const exists = (await query('SELECT 1 FROM staff_private."MD_Staff" WHERE "ID_Staff" = $1', [id])).rowCount
    throw new Bad(exists ? 409 : 404, exists ? 'someone changed this profile meanwhile, reload it' : 'staff not found')
  }
  await audit(req.dev, 'update', id, names)
  res.json(rowOut(rows[0]))
})

app.post('/api/staff', async (req, res) => {
  const id = String(req.body?.[KEY] ?? '').trim()
  if (!/^[\w.@-]{1,60}$/.test(id)) throw new Bad(400, 'ID_Staff: 1-60 letters, digits, . _ - @')
  const values = FIELDS.map((n) => clean(n, req.body?.[n] ?? (n === 'Status' ? 'Available' : n === 'Authority' ? 'Non' : null)))
  const { rows } = await query(
    `INSERT INTO staff_private."MD_Staff" (${COLUMNS}) VALUES (${[id, ...values].map((_, i) => '$' + (i + 1)).join(', ')}) RETURNING ${COLUMNS}`,
    [id, ...values])
  await audit(req.dev, 'create', id, FIELDS.filter((_, i) => values[i] != null))
  res.status(201).json(rowOut(rows[0]))
})

app.use((err, req, res, next) => {
  if (err instanceof Bad) return res.status(err.status).json({ error: err.message })
  if (err?.code === '23505') return res.status(409).json({ error: 'that ID_Staff or Email is already used' })
  console.error(err)
  res.status(500).json({ error: 'server error' })
})

app.listen(PORT, '127.0.0.1', () => console.log(`staff-admin: http://localhost:${PORT}  (devs: ${[...DEVS].join(', ')})`))
