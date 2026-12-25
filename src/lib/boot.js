// Kolejność wczytywania po zalogowaniu (tryb Firebase) — bez Reacta i bez Firebase, żeby dało się ją sprawdzić.
//
// Gdy ta sama osoba ma już notatki w telefonie, pokazujemy je od razu, a dostęp i nową wersję
// sprawdzamy w tle: otwarcie aplikacji nie czeka na internet. Pierwszy raz (albo po zmianie konta)
// notatki pojawiają się dopiero po potwierdzeniu dostępu.
//
// `show(stan)` dostaje { status: 'ready' | 'denied' | 'error', content, error }.
export async function bootContent(source, user, show) {
  const cached = await source.loadCached(user).catch(() => null)
  if (cached) show({ status: 'ready', content: cached, error: null })
  try {
    if (!(await source.hasAccess(user))) {
      show({ status: 'denied', content: null, error: null })
      return
    }
    const content = await source.loadContent(user)
    // Ta sama wersja: nic nie zmieniamy, żeby ekran się nie rysował od nowa.
    if (!cached || content.version !== cached.version) show({ status: 'ready', content, error: null })
  } catch (e) {
    console.warn('Wczytywanie notatek:', e)
    if (!cached) show({ status: 'error', content: null, error: e?.message || String(e) })
    else if (e?.code === 'permission-denied') show({ status: 'denied', content: null, error: null })
  }
}
