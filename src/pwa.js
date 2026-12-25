import { shouldReload } from './lib/update.js'

// Service worker: działanie bez internetu i ciche aktualizacje.
export function registerApp() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  // Pierwsza instalacja też zmienia kontrolera strony, ale to nie jest nowa wersja.
  let controlled = Boolean(sw.controller)
  let updated = false
  let hiddenAt = 0

  sw.addEventListener('controllerchange', () => {
    updated = controlled
    controlled = true
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    if (shouldReload({ updated, hiddenAt, now: Date.now() })) window.location.reload()
    else sw.getRegistration().then((reg) => reg?.update()).catch(() => {})
  })
  // Po wczytaniu strony, żeby pobieranie plików na zapas nie opóźniało pierwszego ekranu.
  const register = () => sw.register('./sw.js').catch((e) => console.warn('Tryb bez internetu:', e))
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
