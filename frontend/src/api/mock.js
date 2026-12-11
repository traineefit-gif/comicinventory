// TEST DATA ONLY. Used when USE_MOCK = true in config.js, so the UI can be previewed
// without a backend. Mirrors the response shapes documented in ../API.md.
// Cover images are hotlinked from public services (Open Library, Scryfall, pokemontcg.io,
// YGOPRODeck) and fall back to a generated cover if a URL fails. Quantities are invented.
import { coverUri, shelfUri } from '@/utils/art.js'

const LOW_STOCK_MAX = 5
const ol = (isbn) => `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`
const olId = (id) => `https://covers.openlibrary.org/b/id/${id}-L.jpg?default=false`
const poke = (c) => `https://images.pokemontcg.io/${c}.png`
const ygo = (c) => `https://images.ygoprodeck.com/images/cards/${c}.jpg`
const mtg = (n) => `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(n)}&format=image&version=normal`

// [title, volume, categories, author, quantity, cover_url]
const bookRows = [
  ['Spy x Family', 1, ['Action', 'Comedy'], 'Tatsuya Endo', 8, olId(10193955)],
  ['Chainsaw Man', 1, ['Action', 'Horror'], 'Tatsuki Fujimoto', 12, ol('9781974709939')],
  ['Jujutsu Kaisen', 1, ['Action', 'Supernatural'], 'Gege Akutami', 5, ol('9781974710027')],
  ['Demon Slayer', 1, ['Action', 'Fantasy'], 'Koyoharu Gotouge', 15, ol('9781974700523')],
  ['One Piece', 1, ['Action', 'Adventure'], 'Eiichiro Oda', 0, ol('9781569319017')],
  ['Naruto', 1, ['Action', 'Adventure'], 'Masashi Kishimoto', 9, ol('9781569319000')],
  ['Death Note', 9, ['Mystery', 'Thriller'], 'Tsugumi Ohba', 3, ol('9781421506302')],
  ['Kaguya-sama: Love Is War', 7, ['Comedy', 'Romance'], 'Aka Akasaka', 14, ol('9781974701391')],
  ['Jujutsu Kaisen', 2, ['Action', 'Supernatural'], 'Gege Akutami', 0, ol('9781974710034')],
]
// fictional series with generated covers, so pagination has enough rows
const fictional = [
  ['Blade of Dawn', ['Action', 'Fantasy'], 'Haruto Mizuki', 220, 'slash', 11],
  ['Starlight Academy', ['Comedy', 'School'], 'Mika Tanabe', 320, 'stars', 4],
  ['Ocean Compass', ['Adventure'], 'Sora Nakamura', 195, 'waves', 0],
  ['Moonlit Detective', ['Mystery', 'Supernatural'], 'Aoi Fujimoto', 265, 'stars', 7],
  ['Cafe Kitsune', ['Comedy', 'Slice of Life'], 'Yuna Hoshino', 25, 'sun', 2],
  ['Sky Pirates', ['Adventure', 'Fantasy'], 'Riku Amano', 180, 'figure', 18],
]

// [name, subtitle, categories, quantity, cover_url]  — single cards, counted in "ใบ"
const cardRows = [
  ['Pikachu', 'Pokémon TCG · Base Set', ['Pokémon'], 24, poke('base1/58')],
  ['Charizard', 'Pokémon TCG · Base Set', ['Pokémon'], 2, poke('base1/4')],
  ['Blastoise', 'Pokémon TCG · Base Set', ['Pokémon'], 6, poke('base1/2')],
  ['Venusaur', 'Pokémon TCG · Base Set', ['Pokémon'], 0, poke('base1/15')],
  ['Mewtwo', 'Pokémon TCG · Base Set', ['Pokémon'], 9, poke('base1/10')],
  ['Dark Magician', 'Yu-Gi-Oh! · Single card', ['Yu-Gi-Oh!'], 18, ygo(46986414)],
  ['Blue-Eyes White Dragon', 'Yu-Gi-Oh! · Single card', ['Yu-Gi-Oh!'], 4, ygo(89631139)],
  ['Red-Eyes Black Dragon', 'Yu-Gi-Oh! · Single card', ['Yu-Gi-Oh!'], 12, ygo(74677422)],
  ['Exodia the Forbidden One', 'Yu-Gi-Oh! · Single card', ['Yu-Gi-Oh!'], 0, ygo(33396948)],
  ['Lightning Bolt', 'Magic: The Gathering', ['Magic'], 20, mtg('Lightning Bolt')],
  ['Counterspell', 'Magic: The Gathering', ['Magic'], 15, mtg('Counterspell')],
  ['Llanowar Elves', 'Magic: The Gathering', ['Magic'], 5, mtg('Llanowar Elves')],
  ['Serra Angel', 'Magic: The Gathering', ['Magic'], 8, mtg('Serra Angel')],
  ['Black Lotus', 'Magic: The Gathering', ['Magic'], 1, mtg('Black Lotus')],
]

const statusOf = (q) => (q === 0 ? 'out_of_stock' : q <= LOW_STOCK_MAX ? 'low_stock' : 'in_stock')
let n = 0
const make = (o) => ({ ...o, id: ++n, status: statusOf(o.quantity) })

const data = {
  books: [
    ...fictional.map(([title, categories, author, hue, motif, quantity]) =>
      make({ title, volume: 1, categories, author, quantity, cover_url: coverUri({ title, volume: 1, hue, motif }) })),
    ...[...bookRows].reverse().map(([title, volume, categories, author, quantity, cover_url]) =>
      make({ title, volume, categories, author, quantity, cover_url, fallback_cover: coverUri({ title, volume, hue: 220, motif: 'slash' }) })),
  ],
  cards: [...cardRows].reverse().map(([title, subtitle, categories, quantity, cover_url]) =>
    make({ title, volume: null, subtitle, categories, author: '', quantity, cover_url })),
}

// [title, range label, quantity, covers]  — covers are reused from the books above
const coverOf = (title, volume = 1) => bookRows.find((r) => r[0] === title && r[1] === volume)?.[5]
const gen = (title, hue, motif, vols) => vols.map((v) => coverUri({ title, volume: v, hue, motif }))
const setRows = [
  ['Spy x Family เซ็ตพิเศษ', 'เล่ม 1-3 + โปสเตอร์', 5, [coverOf('Spy x Family')]],
  ['Chainsaw Man เซ็ตครบชุด', 'เล่ม 1-11', 3, [coverOf('Chainsaw Man')]],
  ['Jujutsu Kaisen เซ็ตพิเศษ', 'เล่ม 1-6', 1, [coverOf('Jujutsu Kaisen'), coverOf('Jujutsu Kaisen', 2)]],
  ['Demon Slayer เซ็ตครบชุด', 'เล่ม 1-23', 7, [coverOf('Demon Slayer')]],
  ['One Piece เซ็ตพิเศษ', 'เล่ม 1-10', 0, [coverOf('One Piece')]],
  ['Naruto เซ็ตเริ่มต้น', 'เล่ม 1-5', 12, [coverOf('Naruto')]],
  ['Death Note เซ็ตครบชุด', 'เล่ม 1-12', 9, [coverOf('Death Note', 9)]],
  ['Kaguya-sama เซ็ตพิเศษ', 'เล่ม 1-7', 14, [coverOf('Kaguya-sama: Love Is War', 7)]],
  ['Blade of Dawn เซ็ตครบชุด', 'เล่ม 1-4', 6, gen('Blade of Dawn', 220, 'slash', [1, 2, 3, 4])],
  ['Moonlit Detective เซ็ตเริ่มต้น', 'เล่ม 1-3', 4, gen('Moonlit Detective', 265, 'stars', [1, 2, 3])],
]
data.sets = [...setRows].reverse().map(([title, range, quantity, covers]) => make({ title, volume_range: range, quantity, covers, subtitle: range, categories: [], author: '' }))

// [code, zone, status]  status: active | inactive | empty
const locationRows = [
  ['B-101', 'มังงะ', 'active'], ['B-102', 'มังงะ', 'active'], ['C-101', 'การ์ดเกม', 'inactive'], ['C-102', 'การ์ดเกม', 'empty'],
  ['B-103', 'มังงะ', 'active'], ['B-104', 'มังงะ', 'active'], ['C-103', 'การ์ดเกม', 'active'], ['C-104', 'การ์ดเกม', 'active'],
  ['B-105', 'มังงะ', 'active'], ['B-106', 'มังงะ', 'active'], ['C-105', 'การ์ดเกม', 'active'], ['B-107', 'มังงะ', 'active'],
]
let locId = 0
const makeLoc = (code, zone, status) => ({ id: ++locId, code, zone, floor: 1, status, image_url: shelfUri(code, status) })
data.locations = locationRows.map(([c, z, s]) => makeLoc(c, z, s))

// ---- stock movements: generated from the items above, spread over the last ~45 days ----
{
  let seed = 7
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const operators = ['Alex K.', 'Beam', 'Cherry']
  const notes = { receive: ['เพิ่มเข้าคลังจากการสั่งซื้อ', 'รับจากผู้จัดจำหน่าย'], issue: ['จำหน่ายหน้าร้าน', 'จำหน่ายออนไลน์'], set: ['จัดชุดเซ็ตหนังสือ'], shelve: ['จัดเรียงตามหมวดหมู่'] }
  const items = [
    ...data.books.map((b) => ({ kind: 'books', name: b.title + (b.volume != null ? ` เล่ม ${b.volume}` : ''), category: b.categories[0] ?? 'ทั่วไป' })),
    ...data.cards.map((c) => ({ kind: 'cards', name: c.title, category: c.categories[0] ?? 'ทั่วไป' })),
  ]
  const rows = []
  for (let i = 0; i < 48; i++) {
    const activity = pick(['receive', 'receive', 'issue', 'issue', 'issue', 'set', 'shelve'])
    const at = new Date(Date.now() - (i * 0.9 + rnd() * 0.8) * 86400000 - rnd() * 3600000 * 6).toISOString()
    let name, kind, category, quantity
    if (activity === 'set') { const s = pick(data.sets); name = s.title; kind = 'books'; category = 'เซ็ตหนังสือ'; quantity = 1 }
    else if (activity === 'shelve') { const l = pick(data.locations); name = `จัดเข้าชั้น ${l.code}`; kind = l.zone === 'การ์ดเกม' ? 'cards' : 'books'; category = l.zone; quantity = null }
    else { const it = pick(items); name = it.name; kind = it.kind; category = it.category; quantity = activity === 'receive' ? 5 + Math.floor(rnd() * 20) : -(1 + Math.floor(rnd() * 3)) }
    rows.push({ id: i + 1, at, activity, item_kind: kind, category, name, quantity, note: pick(notes[activity]), operator: pick(operators) })
  }
  data.movements = rows
}

// ISBN-13 and shop fields per book: real ISBNs come from the cover URL, the rest are made up (9780000 + id)
for (const b of data.books) {
  b.isbn = b.cover_url.match(/isbn\/(\d{13})-L/)?.[1] ?? '9780000' + String(b.id).padStart(6, '0')
  Object.assign(b, { title_en: b.title, title_jp: '', title_th: '', author_en: b.author, author_jp: '', author_th: '', publisher: 'Shueisha', price: 120 + (b.id * 7 % 14) * 10, location_id: data.locations[b.id % data.locations.length].id })
}
data.receipts = []
const locCode = (id) => data.locations.find((l) => String(l.id) === String(id))?.code ?? ''

const setStatus = (q) => statusOf(q)
const filterSets = (search) => {
  const q = search.toLowerCase()
  return data.sets.filter((s) => !q || s.title.toLowerCase().includes(q) || s.volume_range.toLowerCase().includes(q))
}

const delay = (value, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(value), 350)
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) })
  })

export const mockApi = {
  summary: (signal) => {
    const count = (list) => ({
      total: list.length,
      in_stock: list.filter((b) => b.status === 'in_stock').length,
      low_stock: list.filter((b) => b.status === 'low_stock').length,
      out_of_stock: list.filter((b) => b.status === 'out_of_stock').length,
    })
    return delay({ books: count(data.books), cards: count(data.cards) }, signal)
  },

  list(kind, { search = '', sort = 'latest', page = 1, limit = 10, status = 'all' }, signal) {
    const q = search.toLowerCase()
    let list = data[kind].filter((b) => !q || [b.title, b.author, b.subtitle ?? '', b.isbn ?? '', ...b.categories].some((x) => x.toLowerCase().includes(q)))
    const counts = { all: list.length, in_stock: list.filter((b) => b.status === 'in_stock').length, low_stock: list.filter((b) => b.status === 'low_stock').length, out_of_stock: list.filter((b) => b.status === 'out_of_stock').length }
    if (status !== 'all') list = list.filter((b) => b.status === status)
    if (sort === 'title') list = [...list].sort((a, b) => a.title.localeCompare(b.title) || (a.volume ?? 0) - (b.volume ?? 0))
    else if (sort === 'quantity') list = [...list].sort((a, b) => a.quantity - b.quantity)
    else list = [...list].sort((a, b) => b.id - a.id)
    return delay({ items: list.slice((page - 1) * limit, page * limit), total: list.length, counts }, signal)
  },

  setsSummary: (signal) => delay({
    total: data.sets.length,
    in_stock: data.sets.filter((s) => s.status === 'in_stock').length,
    low_stock: data.sets.filter((s) => s.status === 'low_stock').length,
    out_of_stock: data.sets.filter((s) => s.status === 'out_of_stock').length,
  }, signal),

  listSets({ search = '', sort = 'title', page = 1, limit = 10, status = 'all' }, signal) {
    let list = filterSets(search)
    const counts = { all: list.length, in_stock: list.filter((s) => s.status === 'in_stock').length, low_stock: list.filter((s) => s.status === 'low_stock').length, out_of_stock: list.filter((s) => s.status === 'out_of_stock').length }
    if (status !== 'all') list = list.filter((s) => s.status === status)
    if (sort === 'title') list = [...list].sort((a, b) => a.title.localeCompare(b.title))
    else if (sort === 'quantity') list = [...list].sort((a, b) => a.quantity - b.quantity)
    else list = [...list].sort((a, b) => b.id - a.id)
    return delay({ items: list.slice((page - 1) * limit, page * limit), total: list.length, counts }, signal)
  },

  createSet({ title, volume_range, quantity }) {
    const s = make({ title, volume_range, quantity, subtitle: volume_range, covers: [], categories: [], author: '' })
    s.status = setStatus(quantity)
    data.sets.push(s)
    return delay(s)
  },

  locationsSummary: (signal, zone) => delay({
    total: data.locations.length,
    active: data.locations.filter((l) => l.status === 'active').length,
    inactive: data.locations.filter((l) => l.status === 'inactive').length,
    empty: data.locations.filter((l) => l.status === 'empty').length,
  }, signal),

  listLocations({ search = '', sort = 'code', page = 1, limit = 12, status = 'all', zone = 'all' }, signal) {
    const q = search.toLowerCase()
    let list = data.locations.filter((l) => (!q || l.code.toLowerCase().includes(q) || l.zone.toLowerCase().includes(q)) && (status === 'all' || l.status === status) && (zone === 'all' || l.zone === zone))
    if (sort === 'code') list = [...list].sort((a, b) => a.code.localeCompare(b.code))
    else list = [...list].sort((a, b) => b.id - a.id)
    return delay({ items: list.slice((page - 1) * limit, page * limit), total: list.length }, signal)
  },

  createLocation({ code, zone, status, capacity, floor, shelf_no }) {
    code = `${zone === 'มังงะ' ? 'B' : 'C'}-${floor}${String(shelf_no).padStart(2, '0')}`
    if (data.locations.some((l) => l.code.toLowerCase() === code.toLowerCase())) return Promise.reject(Object.assign(new Error('HTTP 409'), { status: 409 }))
    const l = { ...makeLoc(code, zone, status), floor }
    data.locations.push(l)
    if (capacity) (data.capacity ??= {})[l.id] = capacity
    return delay(l)
  },

  removeLocation(id) {
    data.locations = data.locations.filter((l) => String(l.id) !== String(id))
    return delay(null)
  },

  movementsSummary({ days = 30 }, signal) {
    const now = Date.now(), D = 86400000
    const inRange = (m, from, to) => { const t = new Date(m.at).getTime(); return t >= from && t < to }
    const cur = data.movements.filter((m) => inRange(m, now - days * D, now + D))
    const prev = data.movements.filter((m) => inRange(m, now - 2 * days * D, now - days * D))
    const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null)
    const cnt = (list, act) => list.filter((m) => m.activity === act).length
    return delay({
      received: cnt(cur, 'receive'), issued: cnt(cur, 'issue'), total: cur.length,
      received_change_pct: pct(cnt(cur, 'receive'), cnt(prev, 'receive')),
      issued_change_pct: pct(cnt(cur, 'issue'), cnt(prev, 'issue')),
      total_change_pct: pct(cur.length, prev.length),
    }, signal)
  },

  listMovements({ search = '', days = 30, from = '', to = '', item_type = 'all', category = 'all', activity = 'all', page = 1, limit = 6 }, signal) {
    const now = Date.now(), D = 86400000, q = search.toLowerCase()
    const start = from ? new Date(from).getTime() : now - days * D
    const end = to ? new Date(to).getTime() + D : now + D
    let list = data.movements.filter((m) => {
      const t = new Date(m.at).getTime()
      return t >= start && t < end
        && (item_type === 'all' || m.item_kind === item_type)
        && (category === 'all' || m.category === category)
        && (activity === 'all' || m.activity === activity)
        && (!q || [m.name, m.note, m.operator].some((x) => x.toLowerCase().includes(q)))
    })
    list = [...list].sort((a, b) => new Date(b.at) - new Date(a.at))
    const categories = [...new Set(data.movements.map((m) => m.category))].sort()
    return delay({ items: list.slice((page - 1) * limit, page * limit), total: list.length, categories }, signal)
  },

  // Demo ISBNs for new books: 9784088820011 (new volume of an existing series), 9784088820028 (brand-new series, AI fills names),
  // 9784088820035 (another new series); any other valid ISBN is unknown to the Book API (manual entry).
  lookupIsbn(isbn, signal) {
    const b = data.books.find((x) => x.isbn === isbn)
    if (b) return delay({ found: true, book: { ...b, location_code: locCode(b.location_id) } }, signal)
    const ext = { '9784088820011': ['Chainsaw Man', 2], '9784088820028': ['Dandadan', 1], '9784088820035': ['Frieren', 1] }[isbn]
    if (!ext) return delay({ found: false, draft: { source: 'manual', cover_url: null, volume_label: '' } }, signal)
    const [raw, vol] = ext
    const cover_url = coverUri({ title: raw, volume: vol, hue: 200 + vol * 20, motif: 'stars' })
    const base = { title_raw: raw, volume_label: String(vol), cover_url }
    const s = data.books.find((x) => x.title.toLowerCase() === raw.toLowerCase())
    if (s) return delay({ found: false, draft: { ...base, source: 'set', title_jp: s.title_jp, title_en: s.title_en, title_th: s.title_th, author_jp: s.author_jp, author_en: s.author_en, author_th: s.author_th, publisher: s.publisher } }, signal)
    const ai = { Dandadan: ['ダンダダン', 'แดนดาดัน', '龍幸伸', 'Yukinobu Tatsu', 'ยูกิโนบุ ทัตสึ'], Frieren: ['葬送のフリーレン', 'ฟรีเรน คำอำลาจากใจ', '山田鐘人', 'Kanehito Yamada', 'คาเนฮิโตะ ยามาดะ'] }[raw]
    return delay({ found: false, draft: { ...base, source: 'ai', title_en: raw, title_jp: ai[0], title_th: ai[1], author_jp: ai[2], author_en: ai[3], author_th: ai[4], publisher: 'Shueisha' } }, signal)
  },

  receiveCard({ items }) {
    let units = 0, total_cost = 0, new_cards = 0, price_changes = 0
    for (const it of items) {
      let c = data.cards.find((x) => x.id === it.card_id)
      if (!c) {
        c = make({ title: it.new_card.title, volume: null, subtitle: it.new_card.subtitle ?? '', categories: [], author: '', quantity: 0, cover_url: it.new_card.cover_url || null })
        data.cards.unshift(c); new_cards++
      } else if (c.price != null && c.price !== it.sell_price) price_changes++
      c.quantity += it.quantity; c.price = it.sell_price
      if (it.location_id) { c.location_id = it.location_id; c.location_code = locCode(it.location_id) }
      units += it.quantity; total_cost += it.quantity * it.cost_price
    }
    return delay({ receipt_no: 'RC-MOCK', titles: items.length, units, total_cost, new_cards, price_changes })
  },
  issueCard({ card_id, quantity, unit_price, purpose, note }) {
    const c = data.cards.find((x) => x.id === card_id)
    if (!c || c.quantity < quantity) { const e = new Error('HTTP 409'); e.status = 409; return Promise.reject(e) }
    c.quantity -= quantity
    ;(data.cardIssues ??= []).unshift({ id: Date.now(), at: new Date().toISOString(), quantity, unit_price, purpose, operator: 'Alex K.', cover_url: c.cover_url, title: c.title, note })
    return delay({ card_id: c.id, issued: quantity, left: c.quantity })
  },
  recentCardIssues(limit, signal) { return delay({ items: (data.cardIssues ?? []).slice(0, limit) }, signal) },

  updateLocation(id, { capacity, floor, status }) {
    const l = data.locations.find((x) => String(x.id) === String(id))
    if (capacity) (data.capacity ??= {})[id] = capacity
    if (floor && l) {
      const m = l.code.match(/^([BC])-(\d{1,2})(\d{2})$/)
      if (m) l.code = `${m[1]}-${floor}${m[3]}`
      l.floor = floor
    }
    if (status && l) l.status = status
    return delay({ id, code: l?.code, floor: l?.floor, status: l?.status, capacity: capacity ?? data.capacity?.[id] ?? 20 })
  },
  shelfBooks(id, limit, signal) {
    const loc = data.locations.find((l) => String(l.id) === String(id))
    const mine = [...data.books, ...data.cards].filter((b) => String(b.location_id) === String(id) && b.quantity > 0)
    return delay({
      location: { ...loc, capacity: data.capacity?.[id] ?? 20 }, copies: mine.reduce((n, b) => n + b.quantity, 0), titles: mine.length,
      items: mine.slice(0, limit).map((b) => ({ kind: b.isbn ? 'book' : 'card', id: b.id, isbn: b.isbn ?? null, cover_url: b.cover_url, volume_label: b.volume != null ? String(b.volume) : '', quantity: b.quantity, title: b.title })),
    }, signal)
  },
  bookShelves(isbn, signal) {
    const b = data.books.find((x) => x.isbn === isbn)
    if (!b) return delay(null, signal).then(() => { const e = new Error('HTTP 404'); e.status = 404; throw e })
    const shelves = b.quantity > 0 ? [{ location_id: b.location_id, code: locCode(b.location_id), zone: '', quantity: b.quantity }] : []
    return delay({ book: { ...b, location_code: locCode(b.location_id) }, shelves }, signal)
  },
  issueBook({ isbn, quantity, unit_price, purpose, note }) {
    const b = data.books.find((x) => x.isbn === isbn)
    if (!b || b.quantity < quantity) { const e = new Error('HTTP 409'); e.status = 409; return Promise.reject(e) }
    b.quantity -= quantity
    ;(data.issues ??= []).unshift({ id: Date.now(), at: new Date().toISOString(), quantity, unit_price, purpose, operator: 'Alex K.', isbn, cover_url: b.cover_url, volume_label: b.volume, title: b.title, note })
    return delay({ book_id: b.id, issued: quantity, left_on_shelf: b.quantity })
  },
  recentIssues(limit, signal) { return delay({ items: (data.issues ?? []).slice(0, limit) }, signal) },

  listSeries(signal) {
    const seen = new Map()
    for (const b of data.books) if (!seen.has(b.title.toLowerCase())) seen.set(b.title.toLowerCase(), { label: b.title, title_jp: b.title_jp, title_en: b.title_en, title_th: b.title_th, author_jp: b.author_jp, author_en: b.author_en, author_th: b.author_th, publisher: b.publisher })
    return delay([...seen.values()].sort((x, y) => x.label.localeCompare(y.label)), signal)
  },

  // One confirm = new book records + receipt + stock + movement log + price history
  receiveBatch({ items }) {
    const receipt_no = 'RC' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(data.receipts.length + 1).padStart(3, '0')
    let units = 0, total_cost = 0, new_books = 0, price_changes = 0
    for (const it of items) {
      let b = data.books.find((x) => x.isbn === it.isbn)
      if (!b && it.new_book) {
        const nb = it.new_book, title = nb.title_en || nb.title_th || nb.title_jp
        const volume = /^\d+$/.test(nb.volume_label ?? '') ? +nb.volume_label : null
        b = make({ title, volume, categories: [], author: nb.author_en || nb.author_th || nb.author_jp || '', quantity: 0, price: it.sell_price, cover_url: nb.cover_url || coverUri({ title, volume: volume ?? 1, hue: 220, motif: 'slash' }) })
        Object.assign(b, { isbn: it.isbn, ...nb }); data.books.push(b); new_books++
      }
      if (!b) continue
      if (b.price !== it.sell_price) { price_changes++; b.price = it.sell_price }
      if (it.location_id) b.location_id = it.location_id
      b.quantity = (b.quantity ?? 0) + it.quantity; b.status = statusOf(b.quantity)
      units += it.quantity; total_cost += it.quantity * it.cost_price
      data.movements.push({ id: data.movements.length + 1, at: new Date().toISOString(), activity: 'receive', item_kind: 'books', category: b.categories[0] ?? 'ทั่วไป', name: b.title + (b.volume != null ? ' เล่ม ' + b.volume : ''), quantity: it.quantity, note: 'รับเข้าด้วยการสแกน ' + receipt_no, operator: 'Alex K.' })
    }
    data.receipts.push({ receipt_no, items, total_cost })
    return delay({ receipt_no, titles: items.length, units, total_cost, new_books, price_changes })
  },

  removeSet(id) {
    data.sets = data.sets.filter((s) => String(s.id) !== String(id))
    return delay(null)
  },

  remove(kind, id) {
    data[kind] = data[kind].filter((b) => String(b.id) !== String(id))
    return delay(null)
  },
}
