// Page script of the local staff editor. All data is written with textContent / value, never as HTML.
const $ = (id) => document.getElementById(id)
const LABELS = {
  ID_Staff: 'ID_Staff', NickName: 'ชื่อเล่น', FullNameTH: 'ชื่อ-สกุล (ไทย)', FullNameEN: 'ชื่อ-สกุล (อังกฤษ)', FullNameJP: 'ชื่อ-สกุล (ญี่ปุ่น)',
  Email: 'อีเมล (ใช้ล็อกอิน Google)', Phone: 'โทรศัพท์', Authority: 'สิทธิ์', Status: 'สถานะ', HireType: 'ประเภทการจ้าง',
  JobTitle: 'ตำแหน่ง', Department: 'แผนก', Language: 'ภาษา', StartDate: 'วันเริ่มงาน', HireDate: 'วันบรรจุ', EndDate: 'วันสิ้นสุด',
  Regular_Workday: 'วันทำงานปกติ', Photo: 'Photo (path)', Profile: 'Profile', Memo: 'บันทึก',
}
const ORDER = ['ID_Staff', 'NickName', 'Authority', 'Status', 'FullNameTH', 'FullNameEN', 'FullNameJP', 'Email', 'Phone', 'HireType', 'JobTitle',
  'Department', 'Language', 'StartDate', 'HireDate', 'EndDate', 'Regular_Workday', 'Photo', 'Profile', 'Memo']
const SELECT = ['Authority', 'Status']
const LIST = ['HireType', 'Department', 'JobTitle', 'Language']
const WIDE = ['Email', 'Photo', 'Profile', 'Memo']

let staff = []
let choices = {}
let current = null // row being edited, or {} for a new one
let creating = false

async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-staff-admin': '1', ...opts.headers } })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(body.error || 'HTTP ' + r.status), { status: r.status })
  return body
}
const say = (el, text, tone) => { el.textContent = text; el.className = 'msg ' + tone; el.classList.toggle('hidden', !text) }

// ---------- sign-in ----------
async function start() {
  try { showApp((await api('/api/me')).email) } catch { signIn() }
}
async function signIn() {
  $('login').classList.remove('hidden'); $('app').classList.add('hidden')
  const { clientId, nonce } = await api('/api/config')
  const ready = () => window.google?.accounts?.id
  while (!ready()) await new Promise((r) => setTimeout(r, 100))
  google.accounts.id.initialize({
    client_id: clientId, nonce, ux_mode: 'popup',
    callback: async ({ credential }) => {
      try { showApp((await api('/api/login', { method: 'POST', body: JSON.stringify({ credential, nonce }) })).email) } catch (e) { say($('loginMsg'), e.message, 'err'); signIn() }
    },
  })
  google.accounts.id.renderButton($('gbtn'), { theme: 'outline', size: 'large', text: 'signin_with' })
}
function showApp(email) {
  $('login').classList.add('hidden'); $('app').classList.remove('hidden')
  $('me').textContent = email; $('logout').classList.remove('hidden')
  load()
}
$('logout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.reload() }

// ---------- list ----------
async function load(keepId) {
  try {
    const r = await api('/api/staff')
    staff = r.staff; choices = r.choices
    for (const c of LIST) { const dl = $('dl-' + c); dl.replaceChildren(...(choices[c] ?? []).map((v) => Object.assign(document.createElement('option'), { value: v }))) }
    render()
    if (keepId) open(staff.find((s) => s.ID_Staff === keepId))
  } catch (e) { if (e.status === 401) signIn(); else alert(e.message) }
}
function cell(text, cls) { const td = document.createElement('td'); if (cls) { const s = document.createElement('span'); s.className = 'pill ' + cls; s.textContent = text; td.append(s) } else td.textContent = text ?? '–'; return td }
function render() {
  const q = $('q').value.trim().toLowerCase(), st = $('fStatus').value
  const list = staff.filter((s) => (!st || s.Status === st) && (!q || ORDER.some((k) => String(s[k] ?? '').toLowerCase().includes(q))))
  $('rows').replaceChildren(...list.map((s) => {
    const tr = document.createElement('tr')
    if (current && !creating && current.ID_Staff === s.ID_Staff) tr.className = 'sel'
    const name = document.createElement('td')
    name.append(document.createTextNode(s.NickName || s.FullNameTH || s.FullNameEN || '–'))
    if (s.FullNameTH && s.NickName) { const m = document.createElement('div'); m.className = 'mute'; m.textContent = s.FullNameTH; name.append(m) }
    tr.append(cell(s.ID_Staff), name, cell(s.Email), cell([s.JobTitle, s.Department].filter(Boolean).join(' / ') || '–'),
      cell(s.Authority ?? '–', s.Authority ?? ''), cell(s.Status ?? '–', s.Status ?? ''))
    tr.onclick = () => open(s)
    return tr
  }))
  $('count').textContent = `แสดง ${list.length} จาก ${staff.length} คน`
}
$('q').oninput = render
$('fStatus').onchange = render

// ---------- form ----------
function input(name, value) {
  let el
  if (SELECT.includes(name)) {
    el = document.createElement('select')
    el.append(...(choices[name] ?? []).map((v) => Object.assign(document.createElement('option'), { value: v, textContent: v })))
  } else if (name === 'Memo') el = document.createElement('textarea')
  else {
    el = document.createElement('input')
    el.type = ['StartDate', 'HireDate', 'EndDate'].includes(name) ? 'date' : name === 'Email' ? 'email' : 'text'
    if (LIST.includes(name)) el.setAttribute('list', 'dl-' + name)
  }
  el.name = name
  el.value = value ?? ''
  if (name === 'ID_Staff' && !creating) el.readOnly = true
  return el
}
function open(row) {
  creating = !row
  current = row ?? { Status: 'Available', Authority: 'Non' }
  $('formTitle').textContent = creating ? 'เพิ่มพนักงานใหม่' : 'แก้ไข ' + (row.NickName || row.ID_Staff)
  say($('formMsg'), '', 'ok')
  $('fields').replaceChildren(...ORDER.map((name) => {
    const label = document.createElement('label')
    if (WIDE.includes(name)) label.className = 'wide'
    const el = input(name, current[name])
    el.oninput = el.onchange = () => label.classList.toggle('changed', !creating && el.value !== (current[name] ?? ''))
    label.append(LABELS[name], el)
    return label
  }))
  $('form').classList.remove('hidden'); $('empty').classList.add('hidden')
  render()
}
function close() { current = null; $('form').classList.add('hidden'); $('empty').classList.remove('hidden'); render() }
$('add').onclick = () => open(null)
$('cancel').onclick = close

$('form').onsubmit = async (ev) => {
  ev.preventDefault()
  const values = Object.fromEntries(ORDER.map((n) => [n, $('form').elements[n].value.trim()]))
  $('save').disabled = true
  try {
    if (creating) {
      const row = await api('/api/staff', { method: 'POST', body: JSON.stringify(values) })
      await load(row.ID_Staff)
      say($('formMsg'), 'เพิ่ม ' + row.ID_Staff + ' แล้ว', 'ok')
    } else {
      const changes = {}, before = {}
      for (const n of ORDER) if (n !== 'ID_Staff' && values[n] !== (current[n] ?? '')) { changes[n] = values[n]; before[n] = current[n] }
      if (!Object.keys(changes).length) return say($('formMsg'), 'ยังไม่มีอะไรเปลี่ยน', 'ok')
      const loginRisk = ['Authority', 'Status', 'Email'].filter((n) => n in changes)
      if (loginRisk.length && !confirm(`เปลี่ยน ${loginRisk.join(', ')} ของ ${current.ID_Staff}\nมีผลกับการล็อกอินเว็บคลัง ยืนยันไหม?`)) return
      await api('/api/staff/' + encodeURIComponent(current.ID_Staff), { method: 'PATCH', body: JSON.stringify({ changes, before }) })
      await load(current.ID_Staff)
      say($('formMsg'), 'บันทึกแล้ว: ' + Object.keys(changes).map((n) => LABELS[n]).join(', '), 'ok')
    }
  } catch (e) {
    if (e.status === 401) return signIn()
    say($('formMsg'), e.message, 'err')
  } finally { $('save').disabled = false }
}

start()
