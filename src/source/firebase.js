// Źródło treści „Firebase”: logowanie Google, notatki z Firestore, synchronizacja.
//
// Wersja publiczna nie ma notatek w paczce strony — przychodzą z Firestore dopiero
// po zalogowaniu, a reguły (firestore.rules) wpuszczają tylko adresy z kolekcji
// `dozwoleni`. Notatki wysyła tam `npm run wyslij-notatki` (scripts/wyslij-notatki.mjs).
// To samo API co src/source/local.js; wybiera je alias `@source` w vite.config.js.
import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
} from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
  terminate,
  waitForPendingWrites,
} from 'firebase/firestore'
import { unpackChunks } from '../lib/chunks.js'
import { sameValue } from '../lib/compare.js'
import { serverFirst } from '../lib/load.js'
import { mergeValue, needsUpload, SYNCED } from '../lib/sync.js'
import { readStored, reportProblem, subscribeWrites, writeFromSync, writeStored } from '../store.js'

export const MODE = 'firebase'
export const initialContent = null
export const GUEST = null

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

const app = initializeApp(config)
// Pamięć sesji ustawiona od razu, a nie przy kliknięciu: czekanie (`await`) przed
// `signInWithPopup` sprawia, że Safari blokuje okienko logowania.
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
})
// Pamięć podręczna na telefonie: notatki i dane działają też bez internetu.
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})

const VERSION_KEY = 'psycho-content-version'
// Ile czekamy na serwer, zanim weźmiemy to, co jest w telefonie (paczka notatek waży ~900 KB).
const DOC_TIMEOUT = 6000
const CHUNK_TIMEOUT = 20000
const fetchDoc = (ref, ms) => serverFirst(() => getDocFromServer(ref), () => getDocFromCache(ref), ms)

const toUser = (u) => u && { uid: u.uid, name: (u.displayName || '').split(' ')[0] || u.email, email: (u.email || '').toLowerCase() }

export function watchUser(callback) {
  return onAuthStateChanged(auth, (u) => callback(toUser(u) || null))
}

// Logowanie w okienku, także w aplikacji na pulpicie iPhone'a. Przekierowanie tylko
// awaryjnie: strona stoi na GitHub Pages, a logowanie na domenie Firebase, więc
// Safari (blokada pamięci cudzych domen) gubi po nim zalogowanie i wraca ekran logowania.
// `signInWithPopup` musi ruszyć od razu po kliknięciu — bez `await` przed nim.
export async function signIn() {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  try {
    await signInWithPopup(auth, provider)
  } catch (e) {
    if (e?.code === 'auth/popup-blocked' || e?.code === 'auth/operation-not-supported-in-this-environment') {
      return signInWithRedirect(auth, provider)
    }
    if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') return
    throw e
  }
}

// Wylogowanie sprząta urządzenie: dane nauki tej osoby i notatki z pamięci podręcznej znikają,
// żeby następna osoba na tym telefonie nie dostała cudzego postępu ani notatek bez dostępu.
// Najpierw dosyłamy do chmury to, co jeszcze czeka — po ponownym zalogowaniu wszystko wraca.
// Bez internetu to się nie uda, a sprzątanie skasowałoby jedyną kopię — wtedy pytamy.
const UNSENT = 'Ostatnie zmiany nie dotarły do chmury (brak internetu?). Po wylogowaniu znikną z tego urządzenia. Wylogować mimo to?'

export async function signOut() {
  if (!(await flushSync()) && !window.confirm(UNSENT)) return
  await fbSignOut(auth)
  clearUserData()
  writeStored(VERSION_KEY, undefined)
  try {
    await terminate(db)
    await clearIndexedDbPersistence(db)
  } catch (e) {
    console.warn('Czyszczenie pamięci notatek:', e?.code || e)
  }
  window.location.reload()
}

// Po odebraniu dostępu notatki z pamięci telefonu nie pokażą się już przy następnym otwarciu.
const forgetContent = () => writeStored(VERSION_KEY, undefined)

// Czy adres jest na liście `dozwoleni`. Reguły pozwalają każdemu zalogowanemu
// sprawdzić tylko własny wpis, więc brak dostępu to po prostu brak dokumentu.
export async function hasAccess(user) {
  try {
    const allowed = (await fetchDoc(doc(db, 'dozwoleni', user.email), DOC_TIMEOUT)).data.exists()
    if (!allowed) forgetContent()
    return allowed
  } catch (e) {
    if (e?.code !== 'permission-denied') throw e
    forgetContent()
    return false
  }
}

// Spis treści (1 odczyt) mówi, czy notatki się zmieniły. Jeśli nie — paczki
// z pamięci telefonu (0 odczytów z darmowego limitu). Bez internetu — z pamięci.
export async function loadContent() {
  const spisRef = doc(db, 'tresc', '_spis')
  const { data: spis, online } = await fetchDoc(spisRef, DOC_TIMEOUT)
  if (!spis.exists()) throw new Error('W Firestore nie ma jeszcze notatek (npm run wyslij-notatki).')
  const { version, chunks: ids, added = {} } = spis.data()
  const fresh = online && readStored(VERSION_KEY, null) !== version
  // Paczka, która nie doszła, zostaje w starej wersji — następnym razem spróbujemy znowu.
  let complete = online
  const chunks = await Promise.all(ids.map(async (id) => {
    const ref = doc(db, 'tresc', id)
    if (fresh) {
      const chunk = await fetchDoc(ref, CHUNK_TIMEOUT)
      if (!chunk.online) complete = false
      return chunk.data.data()
    }
    try {
      return (await getDocFromCache(ref)).data()
    } catch {
      return (await getDoc(ref)).data()
    }
  }))
  if (complete) writeStored(VERSION_KEY, version)
  return { files: unpackChunks(chunks), added, version }
}

// Notatki, które ta sama osoba ma już w telefonie w całości — bez pytania serwera.
// Świeżość i dostęp sprawdza zaraz potem `bootContent`. null, gdy czegoś brakuje.
export async function loadCached(user) {
  const known = readStored(VERSION_KEY, null)
  if (!known || readStored(OWNER_KEY, null) !== user.uid) return null
  const spis = await getDocFromCache(doc(db, 'tresc', '_spis'))
  if (!spis.exists()) return null
  const { version, chunks: ids, added = {} } = spis.data()
  if (version !== known) return null
  const chunks = await Promise.all(ids.map(async (id) => (await getDocFromCache(doc(db, 'tresc', id))).data()))
  return chunks.every(Boolean) ? { files: unpackChunks(chunks), added, version } : null
}

// Synchronizacja kluczy z src/lib/sync.js przez `uzytkownicy/{uid}/dane/{klucz}`.
// Wartość leży jako tekst JSON (Firestore nie musi znać jej kształtu), `at` to czas
// ostatniej zmiany na urządzeniu — potrzebny tam, gdzie wygrywa nowsza wersja.
const SYNC_AT_KEY = 'psycho-sync-at'
// Czyje dane leżą na tym urządzeniu (uid) — inna osoba zaczyna od czystego stanu.
const OWNER_KEY = 'psycho-owner'
const PUSH_DELAY = 1500
const FLUSH_TIMEOUT = 3000

// Wysyła wszystko, co czeka; true, gdy chmura potwierdziła komplet.
let flushSync = async () => true

function clearUserData() {
  for (const key of [...Object.keys(SYNCED), SYNC_AT_KEY, OWNER_KEY]) writeFromSync(key, undefined)
}

export function startSync(user) {
  const owner = readStored(OWNER_KEY, null)
  if (owner && owner !== user.uid) clearUserData()
  writeStored(OWNER_KEY, user.uid)

  const col = collection(db, 'uzytkownicy', user.uid, 'dane')
  const timers = new Map()
  const localAt = (key) => readStored(SYNC_AT_KEY, {})[key] || 0
  const remote = new Map()
  // Klucze, których chmura nie przyjęła — nadal są tylko na tym urządzeniu.
  const rejected = new Set()

  const send = (key) => {
    timers.delete(key)
    const value = readStored(key, undefined)
    if (value === undefined) return null
    const prev = remote.get(key)
    if (prev && !needsUpload(key, value, prev.value)) return null
    const at = localAt(key) || Date.now()
    remote.set(key, { value, at })
    // Bez internetu zapis czeka w kolejce i nie jest błędem; błąd to odmowa chmury
    // (np. za duży stan fiszek albo brak dostępu) — wtedy mówimy o tym na ekranie.
    return setDoc(doc(col, key), { value: JSON.stringify(value), at }).then(() => {
      rejected.delete(key)
    }, (e) => {
      console.warn('Synchronizacja:', e?.code || e)
      remote.delete(key)
      rejected.add(key)
      reportProblem('sync')
    })
  }

  const push = (key) => {
    clearTimeout(timers.get(key))
    timers.set(key, setTimeout(() => send(key), PUSH_DELAY))
  }

  // Przed wylogowaniem: wyślij od razu to, co czeka, ale nie czekaj w nieskończoność bez internetu.
  flushSync = async () => {
    const pending = [...timers.keys()].map((key) => {
      clearTimeout(timers.get(key))
      return send(key)
    })
    // Także zapisy sprzed chwili, które bez internetu utknęły w kolejce Firestore.
    const sent = Promise.all([...pending, waitForPendingWrites(db)]).then(() => rejected.size === 0, () => false)
    return Promise.race([sent, new Promise((resolve) => setTimeout(() => resolve(false), FLUSH_TIMEOUT))])
  }

  const stopWrites = subscribeWrites((key) => {
    if (!SYNCED[key]) return
    writeStored(SYNC_AT_KEY, { ...readStored(SYNC_AT_KEY, {}), [key]: Date.now() })
    push(key)
  })

  let first = true
  const stopSnapshot = onSnapshot(col, (snap) => {
    for (const change of snap.docChanges()) {
      const key = change.doc.id
      if (!SYNCED[key] || change.type === 'removed') continue
      const data = change.doc.data()
      let value
      try {
        value = JSON.parse(data.value)
      } catch {
        continue
      }
      remote.set(key, { value, at: data.at || 0 })
      const local = readStored(key, undefined)
      const merged = mergeValue(key, local, value, localAt(key), data.at)
      if (!sameValue(merged, local)) writeFromSync(key, merged)
      if (needsUpload(key, merged, value)) push(key)
    }
    // Pierwsze połączenie z nowym urządzeniem albo kontem: wyślij to, czego w chmurze nie ma.
    if (first) {
      first = false
      for (const key of Object.keys(SYNCED)) {
        if (!remote.has(key) && readStored(key, undefined) !== undefined) push(key)
      }
    }
  }, (e) => {
    console.warn('Synchronizacja:', e?.code || e)
    reportProblem('sync')
  })

  return () => {
    flushSync = async () => true
    stopWrites()
    stopSnapshot()
    for (const t of timers.values()) clearTimeout(t)
  }
}
