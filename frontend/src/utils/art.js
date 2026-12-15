const escapeXml = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
// Procedurally generated artwork (SVG) used for test covers and the hero banner.
// These are original placeholder illustrations, not copies of any published work.
const uri = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
const hsl = (h, s, l) => `hsl(${h} ${s}% ${l}%)`

const motifs = {
  slash: (h) => `
    <g opacity=".9"><path d="M-20 260 L240 -20 L320 -20 L60 300Z" fill="${hsl(h + 40, 90, 60)}"/>
    <path d="M80 340 L340 60 L360 100 L120 380Z" fill="${hsl(h - 30, 80, 35)}"/></g>
    <circle cx="210" cy="120" r="46" fill="#fff" opacity=".85"/>
    <path d="M150 260c10-70 40-100 60-100s50 30 60 100z" fill="${hsl(h, 60, 15)}"/>
    <circle cx="210" cy="140" r="26" fill="#ffe3d1"/>
    <path d="M182 130c8-30 46-34 56 0-14-10-40-12-56 0z" fill="${hsl(h, 60, 12)}"/>`,
  sun: (h) => `
    <circle cx="150" cy="150" r="90" fill="${hsl(h + 30, 95, 75)}"/>
    <circle cx="150" cy="150" r="60" fill="${hsl(h + 30, 100, 88)}"/>
    <path d="M-10 300L90 190l60 70 60-90 110 150v80H-10z" fill="${hsl(h, 55, 28)}"/>
    <path d="M-10 330L70 250l80 60 90-70 80 80v60H-10z" fill="${hsl(h, 60, 18)}"/>`,
  figure: (h) => `
    <g fill="${hsl(h + 20, 90, 70)}" opacity=".5"><circle cx="70" cy="90" r="40"/><circle cx="250" cy="150" r="60"/></g>
    <path d="M60 300c0-70 40-100 90-100s90 30 90 100z" fill="${hsl(h, 70, 40)}"/>
    <rect x="135" y="170" width="30" height="40" fill="#f5cdb5"/>
    <ellipse cx="150" cy="140" rx="42" ry="48" fill="#ffe3d1"/>
    <path d="M104 140c-10-60 30-90 46-70 16-30 62 0 46 70-6-26-20-40-46-42-26 2-40 16-46 42z" fill="${hsl(h + 200, 50, 18)}"/>
    <ellipse cx="134" cy="146" rx="6" ry="9" fill="#222"/><ellipse cx="166" cy="146" rx="6" ry="9" fill="#222"/>
    <circle cx="136" cy="142" r="2" fill="#fff"/><circle cx="168" cy="142" r="2" fill="#fff"/>`,
  stars: (h) => `
    <g fill="#fff">${[[60, 70, 5], [240, 50, 4], [120, 130, 3], [220, 170, 6], [50, 200, 3], [170, 90, 4]]
      .map(([x, y, r]) => `<path d="M${x} ${y - r * 2}l${r * .6} ${r * 1.4} ${r * 1.4} ${r * .6}-${r * 1.4} ${r * .6}-${r * .6} ${r * 1.4}-${r * .6}-${r * 1.4}-${r * 1.4}-${r * .6} ${r * 1.4}-${r * .6}z"/>`).join('')}</g>
    <circle cx="190" cy="190" r="70" fill="${hsl(h + 50, 90, 80)}" opacity=".9"/>
    <circle cx="214" cy="176" r="62" fill="${hsl(h, 60, 30)}"/>
    <path d="M0 300c60-30 120-20 180-40s90-10 120 10v90H0z" fill="${hsl(h, 50, 15)}"/>`,
  waves: (h) => `
    <circle cx="220" cy="90" r="42" fill="${hsl(h - 120, 100, 80)}"/>
    ${[170, 210, 250, 290].map((y, i) => `<path d="M-10 ${y}q40-30 80 0t80 0 80 0 80 0v140H-10z" fill="${hsl(h, 70, 55 - i * 9)}"/>`).join('')}
    <path d="M110 190l50-20-10 30 30 10-80 20z" fill="#fff" opacity=".95"/>`,
}

export function coverUri({ title, volume, hue = 220, motif = 'slash' }) {
  const words = String(title).toUpperCase().split(' ')
  const lines = []
  for (const w of words) {
    if (lines.length && (lines[lines.length - 1] + ' ' + w).length <= 10) lines[lines.length - 1] += ' ' + w
    else lines.push(w)
  }
  const text = lines.slice(0, 3).map((l, i) =>
    `<text x="20" y="${338 + i * 26 - (Math.min(lines.length, 3) - 1) * 26}" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="${l.length > 9 ? 22 : 26}" fill="#fff" stroke="${hsl(hue, 70, 15)}" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${escapeXml(l)}</text>`).join('')
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hsl(hue, 85, 62)}"/><stop offset="1" stop-color="${hsl(hue + 30, 75, 38)}"/></linearGradient></defs>
    <rect width="300" height="400" fill="url(#g)"/>
    <svg x="0" y="0" width="300" height="400" viewBox="0 0 300 400">${motifs[motif](hue)}</svg>
    <rect y="270" width="300" height="130" fill="${hsl(hue, 70, 12)}" opacity=".55"/>
    ${text}
    <circle cx="36" cy="36" r="20" fill="#fff"/><text x="36" y="44" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="22" fill="${hsl(hue, 80, 35)}">${escapeXml(volume)}</text>
    <rect x="1.500" y="1.500" width="297" height="397" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="3"/>
  </svg>`)
}

// Illustration of a shelf bay with a sign showing its code (deterministic per code)
export function shelfUri(code, status = 'active') {
  let seed = 0
  for (const ch of code) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const fill = status === 'empty' ? 0.12 : status === 'inactive' ? 0.55 : 0.92
  const palette = ['#d1495b', '#edae49', '#00798c', '#30638e', '#66a182', '#8d6a9f', '#e07a5f', '#3d5a80', '#f2cc8f', '#81b29a']
  let books = ''
  for (let row = 0; row < 3; row++) {
    const y = 40 + row * 62
    let x = 14
    while (x < 386) {
      const w = 7 + Math.floor(rnd() * 9), h = 34 + Math.floor(rnd() * 20)
      if (rnd() < fill) books += `<rect x="${x}" y="${y + 52 - h}" width="${w}" height="${h}" rx="1" fill="${palette[Math.floor(rnd() * palette.length)]}"/>`
      x += w + 1
    }
    books += `<rect x="8" y="${y + 52}" width="384" height="7" fill="#7a5a3a"/>`
  }
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240">
    <defs><linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46556f"/><stop offset="1" stop-color="#2b3550"/></linearGradient></defs>
    <rect width="400" height="240" fill="url(#w)"/>
    <rect x="0" y="0" width="8" height="240" fill="#5b4330"/><rect x="392" y="0" width="8" height="240" fill="#5b4330"/>
    ${books}
    <rect x="122" y="62" width="156" height="92" rx="8" fill="#1d2b4f" stroke="#c9d6ee" stroke-width="3"/>
    <text x="200" y="124" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="46" fill="#f1f5ff">${escapeXml(code)}</text>
  </svg>`)
}
