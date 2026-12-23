// Powtórki rozłożone w czasie (uproszczony SM-2, jak w Anki).
//
// Stan to obiekt { [idFiszki]: { due, interval, ease, reps, lapses, last } }:
//   due      – dzień następnej powtórki (numer dnia, patrz dayNumber),
//   interval – ile dni do następnej powtórki,
//   ease     – mnożnik odstępu (rośnie, gdy idzie łatwo; maleje przy kłopotach),
//   reps     – ile razy z rzędu odpowiedź była dobra,
//   lapses   – ile razy fiszka „wypadła” z pamięci,
//   last     – kiedy ostatnio oceniona (ms), do łączenia zapisów z kilku urządzeń,
//   first    – kiedy oceniona pierwszy raz (ms), do dziennego limitu nowych,
//   a        – skrót odpowiedzi; po nim historia wraca do fiszki, gdy poprawisz pytanie (reconcileSrs).
// Fiszka bez wpisu jest nowa.

import { sameValue, tieBreak } from './compare.js'
import { hashText } from './flashcards.js'

export const SRS_KEY = 'psycho-srs'
export const NEW_PER_DAY = 15

// Oceny w kolejności przycisków.
export const GRADES = [
  { value: 0, label: 'Nie wiem' },
  { value: 1, label: 'Trudne' },
  { value: 2, label: 'Dobrze' },
  { value: 3, label: 'Łatwo' },
]

const DAY = 24 * 60 * 60 * 1000
const MIN_EASE = 1.3
const START_EASE = 2.5

// Numer dnia w strefie czasowej telefonu — powtórka „na jutro” jest jutro
// od północy, a nie za równe 24 godziny.
export function dayNumber(time = Date.now()) {
  const d = new Date(time)
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / DAY)
}

// Fiszka oceniona przed terminem (powtórka z jednej notatki, „Powtórz jeszcze”, druga próba
// tego samego dnia): dobra odpowiedź nie zmienia terminu — inaczej cztery kliknięcia pod rząd
// robiły z nowej fiszki „opanowaną”. „Nie wiem” liczy się zawsze, ale raz dziennie.
export function grade(state, id, value, now = Date.now()) {
  const safe = state && typeof state === 'object' ? state : {}
  const today = dayNumber(now)
  const known = safe[id]
  if (known && known.due > today) {
    const failedToday = known.reps === 0 && dayNumber(known.last || 0) === today
    if (value > 0 || failedToday) return { ...safe, [id]: { ...known, last: now } }
  }
  const prev = known || { interval: 0, ease: START_EASE, reps: 0, lapses: 0 }
  let { interval, ease, reps, lapses } = prev

  if (value === 0) {
    // Nie pamiętam: od nowa, jutro jeszcze raz.
    reps = 0
    lapses += prev.reps > 0 ? 1 : 0
    interval = 1
    ease = Math.max(MIN_EASE, ease - 0.2)
  } else {
    reps += 1
    if (value === 1) ease = Math.max(MIN_EASE, ease - 0.15)
    if (value === 3) ease += 0.15
    if (reps === 1) interval = [0, 1, 2, 4][value]
    else if (reps === 2) interval = value === 1 ? 3 : 6
    else interval = Math.round(interval * (value === 1 ? 1.2 : ease) * (value === 3 ? 1.3 : 1))
    interval = Math.max(1, interval)
  }

  const entry = {
    due: today + interval,
    interval,
    ease: Math.round(ease * 100) / 100,
    reps,
    lapses,
    last: now,
    first: prev.first || now,
    ...(prev.a ? { a: prev.a } : {}),
  }
  return { ...safe, [id]: entry }
}

// Fiszki na dziś: najpierw zaległe (najstarsze pierwsze), potem nowe —
// najwyżej `newLimit` nowych dziennie (już zaczęte dziś liczą się do limitu).
export function dueCards(cards, state, now = Date.now(), newLimit = NEW_PER_DAY) {
  const today = dayNumber(now)
  const safe = state && typeof state === 'object' ? state : {}
  const due = []
  const fresh = []
  let startedToday = 0
  for (const card of cards) {
    const s = safe[card.id]
    if (!s) fresh.push(card)
    else {
      if (s.due <= today) due.push(card)
      if (s.first && dayNumber(s.first) === today) startedToday++
    }
  }
  due.sort((a, b) => safe[a.id].due - safe[b.id].due)
  return [...due, ...fresh.slice(0, Math.max(0, newLimit - startedToday))]
}

export function cardStats(cards, state, now = Date.now()) {
  const today = dayNumber(now)
  const safe = state && typeof state === 'object' ? state : {}
  let fresh = 0
  let learning = 0
  let known = 0
  let due = 0
  for (const card of cards) {
    const s = safe[card.id]
    if (!s) fresh++
    else {
      if (s.interval >= 21) known++
      else learning++
      if (s.due <= today) due++
    }
  }
  return { total: cards.length, fresh, learning, known, due }
}

// Za ile dni wróci fiszka po danej ocenie — podpis pod przyciskiem.
export function previewInterval(state, id, value, now = Date.now()) {
  return grade(state, id, value, now)[id].due - dayNumber(now)
}

// Stan z cofniętą oceną jednej fiszki: `entry` to jej wpis sprzed oceny (brak = była nowa).
// Służy tylko do policzenia nowej oceny — zapisanie samego cofnięcia przegrałoby
// w synchronizacji z późniejszą, błędną oceną z chmury.
export function withEntry(state, id, entry) {
  const out = { ...(state || {}) }
  if (entry) out[id] = entry
  else delete out[id]
  return out
}

// Łączenie stanu z dwóch urządzeń: dla każdej fiszki wygrywa nowsza ocena.
export function mergeSrs(a, b) {
  const out = { ...(a || {}) }
  for (const [id, entry] of Object.entries(b || {})) {
    const mine = out[id]
    const diff = (entry?.last || 0) - (mine?.last || 0)
    if (!mine || diff > 0) out[id] = entry
    else if (diff === 0 && !sameValue(mine, entry)) {
      // Ta sama ocena: wpis ze skrótem odpowiedzi jest pełniejszy.
      out[id] = Boolean(mine.a) === Boolean(entry?.a) ? tieBreak(mine, entry) : mine.a ? mine : entry
    }
  }
  return out
}

// Historia powtórek trzyma się identyfikatora fiszki: ścieżka notatki + skrót pytania.
// Po przeniesieniu notatki albo poprawce pytania identyfikator się zmienia, więc tu
// przepinamy osierocone wpisy na nowe fiszki:
//   – notatka przeniesiona: to samo pytanie (ten sam skrót) pod inną ścieżką,
//   – pytanie poprawione: ta sama notatka i ta sama odpowiedź (skrót `a` we wpisie).
// Przepinamy tylko wtedy, gdy pasuje dokładnie jedna fiszka bez historii. Wpisów, których
// nie da się dopasować, nie ruszamy. Bez zmian zwraca ten sam obiekt.
export function reconcileSrs(state, cards) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state
  const out = { ...state }
  let changed = false
  const known = new Set()
  for (const card of cards) {
    known.add(card.id)
    const entry = out[card.id]
    if (!entry) continue
    const a = answerHash(card)
    if (entry.a !== a) {
      out[card.id] = { ...entry, a }
      changed = true
    }
  }
  // Najświeższe wpisy pierwsze — gdy po synchronizacji wróci stary duplikat, wygrywa nowszy.
  const orphans = Object.keys(state)
    .filter((id) => !known.has(id) && id.includes('#') && state[id] && typeof state[id] === 'object')
    .sort((x, y) => (state[y].last || 0) - (state[x].last || 0))
  // Zwykle nie ma czego przepinać — wtedy nie układamy tysięcy fiszek przy każdej ocenie.
  if (!orphans.length) return changed ? out : state

  const freeBySuffix = new Map()
  const freeByAnswer = new Map()
  const push = (map, key, card) => {
    if (map.has(key)) map.get(key).push(card)
    else map.set(key, [card])
  }
  for (const card of cards) {
    if (out[card.id]) continue
    push(freeBySuffix, card.id.slice(card.id.lastIndexOf('#')), card)
    push(freeByAnswer, `${card.path}|${answerHash(card)}`, card)
  }
  for (const id of orphans) {
    const cut = id.lastIndexOf('#')
    const entry = state[id]
    const only = (list) => (list || []).filter((c) => !out[c.id])
    const moved = only(freeBySuffix.get(id.slice(cut)))
    const edited = entry.a ? only(freeByAnswer.get(`${id.slice(0, cut)}|${entry.a}`)) : []
    const target = moved.length === 1 ? moved[0] : edited.length === 1 ? edited[0] : null
    if (!target) continue
    out[target.id] = { ...entry, a: answerHash(target) }
    delete out[id]
    changed = true
  }
  return changed ? out : state
}

// Skrót odpowiedzi liczony raz na fiszkę — reconcileSrs działa po każdej ocenie.
const answerHashes = new WeakMap()
function answerHash(card) {
  let hash = answerHashes.get(card)
  if (hash === undefined) {
    hash = hashText(card.answer)
    answerHashes.set(card, hash)
  }
  return hash
}
