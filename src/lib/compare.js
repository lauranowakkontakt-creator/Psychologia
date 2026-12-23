// Porównywanie danych, które jeżdżą między urządzeniami.
//
// Dwa telefony potrafią mieć te same wpisy w innej kolejności (każdy dopisał swój
// najpierw). Zwykłe JSON.stringify uznaje je za różne i oba odsyłałyby je sobie bez
// końca — dlatego kolejność kluczy w obiekcie się nie liczy. W listach się liczy.

export function sameValue(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a).filter((k) => a[k] !== undefined)
  if (keys.length !== Object.keys(b).filter((k) => b[k] !== undefined).length) return false
  return keys.every((k) => sameValue(a[k], b[k]))
}

// Tekst z kluczami w stałej kolejności.
function stable(value) {
  if (!value || typeof value !== 'object') return JSON.stringify(value) || ''
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  return `{${Object.keys(value).sort().map((k) => `${k}:${stable(value[k])}`).join(',')}}`
}

// Remis (ten sam czas, inna treść): każde urządzenie musi wybrać to samo,
// inaczej każde obstawałoby przy swoim. Wybór jest umowny, ale zawsze jednakowy.
export function tieBreak(a, b) {
  return stable(b) > stable(a) ? b : a
}
