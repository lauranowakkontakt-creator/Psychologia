import { useEffect, useMemo, useState } from 'react'
import { useContent } from '../content.jsx'
import { EXAM_KEY, EXAM_SIZES, examGroups, examResult, examVerdict, packExam, pickQuestions, unpackExam } from '../lib/exam.js'
import { countLabel, outOf, QUESTION_FORMS, QUESTION_OF } from '../lib/format.js'
import { toHash } from '../lib/route.js'
import { scopeOf } from '../lib/flashcards.js'
import { useKeys, useLearnScope } from '../hooks.js'
import { readSession, writeSession } from '../store.js'
import { ScopeSwitch } from '../components/ScopeSwitch.jsx'
import { safeInline } from '../sanitize.js'
import { Topbar } from '../components/Topbar.jsx'

// Tryb egzaminu: wybór przedmiotów i liczby pytań, pytania jedno po drugim,
// samoocena i wynik z listą notatek do powtórzenia. Wynik nie zmienia powtórek — to próba, nie fiszki.
export function ExamView() {
  const { tree, cards: allCards } = useContent()
  const [scope, setScope] = useLearnScope(tree.sections)
  const cards = useMemo(() => allCards.filter((c) => scopeOf(c) === scope), [allCards, scope])
  const groups = useMemo(() => examGroups(cards), [cards])
  const [chosen, setChosen] = useState([])
  const changeScope = (next) => {
    setScope(next)
    setChosen([])
  }
  const [size, setSize] = useState(EXAM_SIZES[0])
  const [saved] = useState(() => unpackExam(readSession(EXAM_KEY), allCards))
  const [questions, setQuestions] = useState(saved?.questions || null)
  const [answers, setAnswers] = useState(saved?.answers || {})
  const [pos, setPos] = useState(saved?.pos || 0)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    writeSession(EXAM_KEY, questions ? packExam({ questions, answers, pos }) : undefined)
  }, [questions, answers, pos])

  const available = chosen.length ? groups.filter((g) => chosen.includes(g.name)).reduce((n, g) => n + g.count, 0) : cards.length

  const begin = (list) => {
    setQuestions(list)
    setAnswers({})
    setPos(0)
    setShown(false)
    window.scrollTo(0, 0)
  }
  const start = () => begin(pickQuestions(cards, chosen, size))

  const answer = (knew) => {
    setAnswers((a) => ({ ...a, [questions[pos].id]: knew }))
    setPos((p) => p + 1)
    setShown(false)
  }

  // Wcześniejszy koniec: wynik z pytań, na które już padła odpowiedź.
  const finish = () => {
    if (!pos) {
      setQuestions(null)
      return
    }
    setQuestions((list) => list.slice(0, pos))
    setShown(false)
    window.scrollTo(0, 0)
  }

  // Na komputerze: spacja albo Enter odsłania odpowiedź, 1 – nie wiedziałam, 2 – wiedziałam.
  useKeys((key) => {
    if (!questions || pos >= questions.length) return false
    if (!shown) {
      if (key !== ' ' && key !== 'Enter') return false
      setShown(true)
      return true
    }
    if (key !== '1' && key !== '2') return false
    answer(key === '2')
    return true
  })

  const toggle = (name) => setChosen((list) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]))

  if (!questions) {
    return (
      <>
        <Topbar backTo="" />
        <header className="page-head">
          <p className="eyebrow">Sprawdź się</p>
          <h1 className="title-xl">Egzamin</h1>
          <p className="muted page-sub">Losowe pytania i definicje z notatek. Odpowiedz w myślach, odsłoń odpowiedź i oceń się szczerze.</p>
        </header>

        <ScopeSwitch sections={tree.sections} value={scope} onChange={changeScope} />

        <section className="home-block">
          <h2 className="block-label" id="exam-size">Liczba pytań</h2>
          <div className="chips" role="group" aria-labelledby="exam-size">
            {EXAM_SIZES.map((n) => (
              <button key={n} type="button" className="chip chip--tap" aria-pressed={size === n} onClick={() => setSize(n)}>{n}</button>
            ))}
          </div>
        </section>

        <section className="home-block">
          <h2 className="block-label" id="exam-groups">Zakres {chosen.length ? `(${chosen.length})` : '— wszystko'}</h2>
          <div className="glass group exam-groups" role="group" aria-labelledby="exam-groups">
            {groups.map((g) => (
              <label key={g.name} className="check-row">
                <input type="checkbox" checked={chosen.includes(g.name)} onChange={() => toggle(g.name)} />
                <span className="check-box" aria-hidden="true" />
                <span className="row-title">{g.name}</span>
                <span className="muted check-count">{g.count}</span>
              </label>
            ))}
          </div>
        </section>

        <div className="sticky-action">
          <button type="button" className="btn-accent wide-btn" onClick={start} disabled={!available}>
            Zacznij: {countLabel(Math.min(size, available), QUESTION_FORMS)}
          </button>
        </div>
      </>
    )
  }

  if (pos >= questions.length) {
    const result = examResult(questions, answers)
    const missedTopics = [...new Map(result.missed.map((q) => [q.path, q])).values()]
    return (
      <>
        <Topbar backTo="" />
        <header className="page-head">
          <p className="eyebrow">Wynik</p>
          <h1 className="title-xl">{result.percent}%</h1>
          <p className="muted page-sub">{outOf(result.known, result.total, QUESTION_OF)}. {examVerdict(result.percent)}</p>
        </header>
        <div className="progress exam-progress" role="progressbar" aria-label="Wynik egzaminu" aria-valuemin={0} aria-valuemax={100} aria-valuenow={result.percent}>
          <span style={{ width: `${result.percent}%` }} />
        </div>

        {missedTopics.length > 0 && (
          <section className="home-block">
            <h2 className="block-label">Do powtórki</h2>
            <ul className="mini-list glass">
              {missedTopics.map((q) => (
                <li key={q.path}>
                  <a href={toHash(q.path)}>
                    <span className="mini-text">
                      <span className="mini-title">{q.topicTitle}</span>
                      <span className="mini-sub">{result.missed.filter((m) => m.path === q.path).length} × nie weszło</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {result.missed.length > 0 && (
          <button type="button" className="btn-accent wide-btn exam-again" onClick={() => begin(pickQuestions(result.missed, [], result.missed.length))}>
            Powtórz to, co nie weszło ({result.missed.length})
          </button>
        )}
        <div className="error-actions">
          <button type="button" className={result.missed.length ? 'text-link' : 'btn-accent wide-btn'} onClick={start}>Nowy zestaw</button>
          <button type="button" className="text-link" onClick={() => setQuestions(null)}>Zmień zakres</button>
        </div>
      </>
    )
  }

  const q = questions[pos]
  return (
    <>
      <Topbar backTo="" />
      <header className="page-head">
        <p className="eyebrow">Egzamin · {pos + 1} / {questions.length}</p>
      </header>
      <div className="progress exam-progress" aria-hidden="true">
        <span style={{ width: `${(pos / questions.length) * 100}%` }} />
      </div>
      <section className="glass flashcard" aria-live="polite">
        <p className="flashcard-meta"><span>{q.kind === 'definicja' ? 'Co oznacza…' : q.trail.at(-1)}</span></p>
        <h2 className="flashcard-q prose" dangerouslySetInnerHTML={{ __html: safeInline(q.question) }} />
        {shown ? (
          <>
            <div className="flashcard-a prose" dangerouslySetInnerHTML={{ __html: safeInline(q.answer) }} />
            <div className="grade-buttons grade-buttons--two">
              <button type="button" className="grade-btn grade-0" onClick={() => answer(false)}>
                <span className="grade-name">Nie wiedziałam</span>
              </button>
              <button type="button" className="grade-btn grade-2" onClick={() => answer(true)}>
                <span className="grade-name">Wiedziałam</span>
              </button>
            </div>
            <p className="muted keys-hint">Klawisze 1 i 2</p>
          </>
        ) : (
          <button type="button" className="btn-accent flashcard-show" onClick={() => setShown(true)}>Pokaż odpowiedź</button>
        )}
        {!shown && <p className="muted keys-hint">Spacja</p>}
      </section>
      <div className="error-actions">
        <button type="button" className="text-link" onClick={finish}>{pos ? 'Zakończ i zobacz wynik' : 'Zmień zakres'}</button>
      </div>
    </>
  )
}
