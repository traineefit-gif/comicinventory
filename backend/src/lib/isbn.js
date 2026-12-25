// Does the last digit of an ISBN-13 / EAN-13 or ISBN-10 agree with the others? A typo or a misread barcode
// almost always breaks it. Only new ISBNs are checked: a few books already in stock were saved with a typo.
export function isbnChecksumOk(isbn) {
  const s = String(isbn ?? '')
  if (/^\d{13}$/.test(s)) {
    let t = 0
    for (let i = 0; i < 13; i++) t += Number(s[i]) * (i % 2 ? 3 : 1)
    return t % 10 === 0
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    let t = 0
    for (let i = 0; i < 10; i++) t += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i)
    return t % 11 === 0
  }
  return false
}

// The same book written the other way: ISBN-10 <-> ISBN-13 (978 prefix only; 979 books have no ISBN-10).
// A price list may carry either form while the shop saved the other one.
export function isbnTwin(isbn) {
  const s = String(isbn ?? '')
  if (/^\d{9}[\dX]$/.test(s)) {
    const body = '978' + s.slice(0, 9)
    let t = 0
    for (let i = 0; i < 12; i++) t += Number(body[i]) * (i % 2 ? 3 : 1)
    return body + ((10 - (t % 10)) % 10)
  }
  if (/^978\d{10}$/.test(s)) {
    const body = s.slice(3, 12)
    let t = 0
    for (let i = 0; i < 9; i++) t += Number(body[i]) * (10 - i)
    const c = (11 - (t % 11)) % 11
    return body + (c === 10 ? 'X' : String(c))
  }
  return null
}
