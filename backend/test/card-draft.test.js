import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.GEMINI_API_KEY = 'test'
const { draftCard } = await import('../src/lib/card-prices.js')

const answer = (value, status = 200) => status === 200
  ? Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] })
  : new Response('{}', { status })

const pikachu = { name: 'Pikachu ex', game: 'Pokémon', number: '132/106', setCode: 'SV8', setName: 'Super Electric Breaker', language: 'Japanese', rarity: 'SAR' }

test('card draft reads an answer nested as { card, names } (the model mirrors the request)', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_endpoint, request) => {
    const body = JSON.parse(request.body)
    assert.equal(body.generationConfig.responseSchema.type, 'OBJECT') // the flat shape is asked for
    assert.ok(body.generationConfig.responseSchema.properties.nameJp)
    return answer({ card: pikachu, names: { nameTh: '', nameEn: 'Pikachu ex', nameJp: 'ピカチュウex' } })
  })
  const result = await draftCard({ name: 'Pikachu ex', game: 'Pokémon', number: '132/106', setCode: 'SV8' })
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(result.card.setName, 'Super Electric Breaker')
  assert.equal(result.card.rarity, 'SAR')
  assert.equal(result.card.condition, '') // never taken from the model
  assert.equal(result.names.nameJp, 'ピカチュウex')
})

test('card draft reads the flat answer and retries once when the model is briefly unavailable', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => (++calls === 1 ? answer(null, 503) : answer({ ...pikachu, nameEn: 'Pikachu ex' })))
  const result = await draftCard({ name: 'Pikachu ex', number: '132/106' })
  assert.equal(calls, 2)
  assert.equal(result.card.setName, 'Super Electric Breaker')
  assert.equal(result.names.nameEn, 'Pikachu ex')
})

test('card draft keeps nothing when the model knows nothing', async t => {
  t.mock.method(globalThis, 'fetch', async () => answer({ name: '', game: '', number: '', nameTh: '', nameEn: '', nameJp: '' }))
  const result = await draftCard({ name: 'Zorblax the Ultimate', number: '999/999' })
  assert.equal(result.card, null)
})
