// Kiedy wczytać nową wersję aplikacji. Zainstalowana na telefonie potrafi wisieć w tle
// całymi dniami, więc „przy następnym otwarciu” znaczy: po powrocie po dłuższej przerwie.
// Nigdy w trakcie czytania, egzaminu albo pisania dopisku.
export const AWAY_FOR_RELOAD = 10 * 60 * 1000

export function shouldReload({ updated, hiddenAt, now }) {
  return Boolean(updated && hiddenAt && now - hiddenAt >= AWAY_FOR_RELOAD)
}
