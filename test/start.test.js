import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bootContent } from '../src/lib/boot.js'
import { packExam, unpackExam } from '../src/lib/exam.js'
import { AWAY_FOR_RELOAD, shouldReload } from '../src/lib/update.js'

// ---------- Wczytywanie notatek po zalogowaniu ----------

const old = { files: {}, version: 'a' }
const fresh = { files: {}, version: 'b' }

async function boot(parts) {
  const seen = []
  const source = { loadCached: async () => null, hasAccess: async () => true, loadContent: async () => fresh, ...parts }
  await bootContent(source, { uid: 'u' }, (s) => seen.push([s.status, s.content?.version]))
  return seen
}

const fail = (code) => async () => {
  throw Object.assign(new Error('x'), { code })
}

test('notatki z telefonu widać od razu, nowa wersja podmienia je w tle', async () => {
  assert.deepEqual(await boot({ loadCached: async () => old }), [['ready', 'a'], ['ready', 'b']])
})

test('ta sama wersja nie rysuje ekranu drugi raz', async () => {
  assert.deepEqual(await boot({ loadCached: async () => old, loadContent: async () => old }), [['ready', 'a']])
})

test('pierwsze logowanie: notatki dopiero po sprawdzeniu dostępu', async () => {
  assert.deepEqual(await boot({}), [['ready', 'b']])
  assert.deepEqual(await boot({ hasAccess: async () => false }), [['denied', undefined]])
})

test('odebrany dostęp zamyka notatki także wtedy, gdy były w telefonie', async () => {
  assert.deepEqual(await boot({ loadCached: async () => old, hasAccess: async () => false }), [['ready', 'a'], ['denied', undefined]])
  assert.deepEqual(await boot({ loadCached: async () => old, loadContent: fail('permission-denied') }), [['ready', 'a'], ['denied', undefined]])
})

test('brak internetu: z notatkami w telefonie działa dalej, bez nich pokazuje błąd', async (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.deepEqual(await boot({ loadCached: async () => old, hasAccess: fail('unavailable') }), [['ready', 'a']])
  assert.deepEqual(await boot({ hasAccess: fail('unavailable') }), [['error', undefined]])
  assert.deepEqual(await boot({ loadCached: fail('unavailable') }), [['ready', 'b']])
})

// ---------- Nowa wersja aplikacji ----------

test('nowa wersja wczytuje się dopiero po dłuższej przerwie', () => {
  const now = 10 * AWAY_FOR_RELOAD
  assert.equal(shouldReload({ updated: true, hiddenAt: now - AWAY_FOR_RELOAD, now }), true)
  assert.equal(shouldReload({ updated: true, hiddenAt: now - 5000, now }), false)
  assert.equal(shouldReload({ updated: false, hiddenAt: 1, now }), false)
  assert.equal(shouldReload({ updated: true, hiddenAt: 0, now }), false)
})

// ---------- Egzamin w toku ----------

test('egzamin w toku wraca po zapisie, a po zmianie notatek zaczyna się od nowa', () => {
  const cards = [{ id: 'a', q: '1' }, { id: 'b', q: '2' }, { id: 'c', q: '3' }]
  const exam = { questions: [cards[2], cards[0]], answers: { c: true }, pos: 1 }
  const saved = JSON.parse(JSON.stringify(packExam(exam)))
  assert.deepEqual(unpackExam(saved, cards), exam)
  assert.equal(unpackExam(saved, cards.slice(1)), null)
  assert.equal(unpackExam(null, cards), null)
  assert.equal(unpackExam({ ids: [] }, cards), null)
  assert.equal(unpackExam({ ...saved, pos: 99 }, cards).pos, 2)
})
