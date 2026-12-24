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
