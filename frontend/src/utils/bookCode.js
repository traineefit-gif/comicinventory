export const ISBN_RE = /^([0-9]{13}|[0-9]{9}[0-9X])$/
export const normIsbn = value => value.replace(/[\s-]/g, '').toUpperCase()
// Same rule as backend/src/lib/isbn.js: the check digit of an ISBN-13 / EAN-13 or ISBN-10. Checked for new books only.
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
