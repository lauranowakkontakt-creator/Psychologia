import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sameValue } from '../src/lib/compare.js'
import { mergeValue, needsUpload } from '../src/lib/sync.js'
import { serverFirst } from '../src/lib/load.js'
import { SRS_KEY } from '../src/lib/srs.js'
import { NOTES_KEY } from '../src/lib/annotations.js'
import { RECENT_KEY } from '../src/lib/prefs.js'

// Dwa telefony i chmura: każdy łączy to, co przyszło, i odsyła, jeśli ma coś nowego
// (jak onSnapshot w src/source/firebase.js). Zwraca liczbę wysyłek po pierwszej.
function talk(key, a, b, steps = 20) {
  const phones = [a, b]
  let cloud = a
  let writes = 0
  for (let i = 1; i <= steps; i++) {
    const me = i % 2
    phones[me] = mergeValue(key, phones[me], cloud, 1, 1)
    if (needsUpload(key, phones[me], cloud)) {
      cloud = phones[me]
      writes++
    }
  }
  return { writes, phones }
}

test('sameValue: kolejność kluczy się nie liczy, kolejność listy tak', () => {
  assert.ok(sameValue({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 }))
  assert.ok(sameValue({ a: 1, b: undefined }, { a: 1 }))
  assert.ok(!sameValue([1, 2], [2, 1]))
  assert.ok(!sameValue({ a: 1 }, { a: 2 }))
  assert.ok(!sameValue({ a: 1 }, { b: 1 }))
  assert.ok(!sameValue([], {}))
  assert.ok(!sameValue(null, {}))
})

test('synchronizacja: dwa telefony dochodzą do zgody zamiast odsyłać sobie dane bez końca', () => {
  for (const [key, a, b] of [
    [SRS_KEY, { x: { last: 1 } }, { y: { last: 2 } }],
    // Ten sam czas, inna treść — oba muszą wybrać to samo.
    [NOTES_KEY, { n: { text: 'ala', at: 5 } }, { n: { text: 'ola', at: 5 } }],
    [RECENT_KEY, [{ path: 'b', at: 5, progress: 0 }], [{ path: 'a', at: 5, progress: 0 }]],
    // Wpis bez skrótu odpowiedzi ustępuje pełniejszemu.
    [SRS_KEY, { x: { last: 1 } }, { x: { last: 1, a: 'q' } }],
  ]) {
    const { writes, phones } = talk(key, a, b)
    assert.ok(writes <= 2, `${key}: ${writes} wysyłek`)
    assert.ok(sameValue(phones[0], phones[1]), key)
  }
})

test('synchronizacja: sama zmiana skrótu odpowiedzi nie jest powodem do wysyłki, ocena jest', () => {
  assert.equal(needsUpload(SRS_KEY, { x: { last: 1, a: 'nowy' } }, { x: { last: 1, a: 'stary' } }), false)
  assert.equal(needsUpload(SRS_KEY, { x: { last: 1, a: 'q' } }, { x: { last: 1 } }), true)
  assert.equal(needsUpload(SRS_KEY, { x: { last: 2, a: 'q' } }, { x: { last: 1, a: 'q' } }), true)
})

const never = () => new Promise(() => {})
const later = (value, ms) => () => new Promise((resolve) => setTimeout(() => resolve(value), ms))
const fail = (code) => async () => {
  throw Object.assign(new Error(code), { code })
}

test('wczytywanie: serwer, a gdy milczy albo nie działa — pamięć telefonu', async () => {
  assert.deepEqual(await serverFirst(async () => 'nowe', async () => 'stare', 50), { data: 'nowe', online: true })
  assert.deepEqual(await serverFirst(never, async () => 'stare', 10), { data: 'stare', online: false })
  assert.deepEqual(await serverFirst(fail('unavailable'), async () => 'stare', 50), { data: 'stare', online: false })
})

test('wczytywanie: bez pamięci czekamy na wolny serwer, a odmowa dostępu to odmowa', async () => {
  assert.deepEqual(await serverFirst(later('nowe', 40), fail('brak'), 5), { data: 'nowe', online: true })
  await assert.rejects(serverFirst(fail('unavailable'), fail('brak'), 50), { code: 'unavailable' })
  await assert.rejects(serverFirst(fail('permission-denied'), async () => 'stare', 50), { code: 'permission-denied' })
})
