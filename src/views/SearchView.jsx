import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useContent } from '../content.jsx'
import { search } from '../lib/search.js'
import { SEARCH_PATH, toHash } from '../lib/route.js'
import { Topbar } from '../components/Topbar.jsx'
import { TopicRow } from '../components/TopicRow.jsx'
import { CloseIcon, SearchIcon } from '../components/Icon.jsx'

// Tyle wyników pokazujemy; gdy jest ich więcej, mówimy o tym zamiast udawać komplet.
const LIMIT = 50

export function SearchView({ initialQuery, onQueryChange }) {
  const { searchIndex } = useContent()
  const [query, setQuery] = useState(initialQuery)
  const inputRef = useRef(null)
  const trimmed = query.trim()
  // Pole reaguje od razu, a lista dogania pisanie — ważne przy kilkuset notatkach.
  const searched = useDeferredValue(trimmed)
  const found = useMemo(() => search(searchIndex, searched, LIMIT + 1), [searchIndex, searched])
  const results = found.slice(0, LIMIT)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Zapytanie trafia do adresu bez nowego wpisu w historii — „wstecz” w telefonie
  // nie cofa litera po literze, a odświeżenie strony zostawia wyniki.
  useEffect(() => {
    onQueryChange(query)
    const hash = toHash(SEARCH_PATH, trimmed)
    if (window.location.hash !== hash) window.history.replaceState(window.history.state, '', hash)
  }, [query, trimmed, onQueryChange])

  return (
    <>
      <Topbar backTo="" />
      <form className="glass search-field" role="search" onSubmit={(e) => { e.preventDefault(); inputRef.current?.blur() }}>
        <SearchIcon />
        <input
          id="search-input"
          ref={inputRef}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Szukaj w notatkach"
          aria-label="Szukaj w notatkach"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button type="button" className="field-clear" aria-label="Wyczyść" onClick={() => { setQuery(''); inputRef.current?.focus() }}>
            <CloseIcon />
          </button>
        )}
      </form>

      <p className="muted search-count" aria-live="polite">
        {!searched && 'Szukaj w tytułach i treści wszystkich notatek. Polskie znaki nie są potrzebne.'}
        {searched && (results.length ? (found.length > LIMIT ? `Pierwsze ${LIMIT} wyników. Dopisz słowo, żeby zawęzić.` : `Wyniki: ${results.length}`) : 'Nic nie znaleziono. Spróbuj krótszego słowa.')}
      </p>

      {results.length > 0 && (
        <section className="glass group">
          {results.map((r) => (
            <TopicRow key={r.path} href={toHash(r.path, searched)} title={r.title} meta={r.trail.join(' · ')}>
              <span className="row-snippet">
                {r.snippet.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
              </span>
            </TopicRow>
          ))}
        </section>
      )}
    </>
  )
}
