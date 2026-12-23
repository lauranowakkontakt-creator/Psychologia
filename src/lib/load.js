// Pobieranie z serwera z zapasem w pamięci telefonu.
//
// W metrze telefon bywa „połączony”, ale nic nie przychodzi — czekanie na serwer
// trwałoby wtedy bez końca, choć notatki leżą już na telefonie. Po `ms` bierzemy je
// z pamięci. Gdy w pamięci nic nie ma (pierwszy raz), czekamy na serwer do skutku.
// Odmowa dostępu nie jest kłopotem z siecią, więc pamięć jej nie zastępuje.
//
// Wynik: { data, online } — `online: false`, gdy dane są z pamięci.
export async function serverFirst(fromServer, fromCache, ms) {
  const server = fromServer()
  let timer
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms)
    })
    return { data: await Promise.race([server, timeout]), online: true }
  } catch (e) {
    if (e?.code === 'permission-denied') throw e
    let cached
    try {
      cached = await fromCache()
    } catch {
      return { data: await server, online: true }
    }
    server.catch(() => {})
    return { data: cached, online: false }
  } finally {
    clearTimeout(timer)
  }
}
