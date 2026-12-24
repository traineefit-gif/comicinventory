import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agreesWithJapanese, sameSeries, seriesCandidates, seriesKey, withoutVolume } from '../src/lib/series-match.js'

const series = [
  { label: 'MASHLE: Magic and Muscles', title_en: 'MASHLE: Magic and Muscles', title_jp: 'マッシュル -MASHLE-', title_th: 'ศึกโลกเวทมนตร์คนพลังกล้าม' },
  { label: 'My Hero Academia', title_en: 'My Hero Academia', title_jp: '僕のヒーローアカデミア', title_th: 'มายฮีโร่อคาเดเมีย' },
  { label: 'My Hero Academia Smash!!', title_en: 'My Hero Academia Smash!!', title_jp: '僕のヒーローアカデミア すまっしゅ!!', title_th: '' },
  { label: 'Chainsaw Man', title_en: 'Chainsaw Man', title_jp: 'チェンソーマン', title_th: '' },
  { label: 'SPY×FAMILY', title_en: 'SPY×FAMILY', title_jp: 'SPY×FAMILY', title_th: 'สปาย x แฟมิลี่' },
  { label: 'One Piece', title_en: 'One Piece', title_jp: 'ONE PIECE', title_th: 'วันพีซ' },
]

test('series keys ignore case, spaces, punctuation and full-width forms', () => {
  assert.equal(seriesKey('Chainsaw Man'), seriesKey('Chainsawman'))
  assert.equal(seriesKey('マッシュル-MASHLE-'), seriesKey('マッシュル -MASHLE-'))
  assert.equal(seriesKey('ＯＮＥ　ＰＩＥＣＥ'), seriesKey('One Piece'))
  assert.equal(seriesKey('SPY×FAMILY'), seriesKey('Spy x Family'))
  assert.equal(withoutVolume('สปาย x แฟมิลี่ เล่ม 3'), 'สปาย x แฟมิลี่')
  assert.equal(withoutVolume('Frieren volume 2'), 'Frieren')
})

test('candidates are the few series that resemble the book, best first', () => {
  const found = seriesCandidates(series, ['マッシュル-MASHLE-', 'MASHLE'])
  assert.equal(found[0].label, 'MASHLE: Magic and Muscles')
  assert.ok(found.length < series.length)
  assert.equal(seriesCandidates(series, ['สปาย x แฟมิลี่ เล่ม 3'])[0].label, 'SPY×FAMILY')
  assert.deepEqual(seriesCandidates(series, ['']), [])
  // a short name buried in a longer one is not a match (コミックス contains ミックス)
  assert.deepEqual(seriesCandidates([{ label: 'MIX', title_en: 'MIX', title_jp: 'ミックス' }], ['ジャンプコミックス']), [])
  // the main series ranks above its spin-off for the main title
  assert.equal(seriesCandidates(series, ['僕のヒーローアカデミア'])[0].label, 'My Hero Academia')
})

test('a spin-off is refused when the Japanese database names the main series', () => {
  assert.equal(agreesWithJapanese(series[2], '僕のヒーローアカデミア'), false) // Smash!! is not vol 33 of the main series
  assert.equal(agreesWithJapanese(series[1], '僕のヒーローアカデミア'), true)
  assert.equal(agreesWithJapanese(series[0], 'マッシュル'), true) // only adds the Latin reading
  assert.equal(agreesWithJapanese(series[0], ''), true) // nothing to compare with
})

test('the same series is found whatever the spacing or case', () => {
  assert.equal(sameSeries(series, { title_en: 'chainsawman' })?.label, 'Chainsaw Man')
  assert.equal(sameSeries(series, { title_en: 'Mashle', title_jp: 'マッシュル-MASHLE-' })?.label, 'MASHLE: Magic and Muscles')
  assert.equal(sameSeries(series, { title_en: 'Some New Manga' }), null)
})
