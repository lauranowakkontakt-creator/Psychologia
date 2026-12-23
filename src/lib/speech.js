// Czytanie notatki na głos — dzielenie tekstu na kawałki dla syntezatora mowy.
//
// Safari na iPhonie potrafi urwać długą wypowiedź w połowie, więc czytamy
// zdaniami (sklejonymi do ~MAX znaków). Dzięki temu da się też pokazać,
// który fragment jest czytany, i wznowić od niego po pauzie.

export const MAX_CHUNK = 220

export function speechChunks(text, max = MAX_CHUNK) {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  // Zdanie kończy się kropką, pytajnikiem, wykrzyknikiem albo dwukropkiem.
  const sentences = clean.match(/[^.!?:;]+[.!?:;]+["”»)]*\s*|[^.!?:;]+$/g) || [clean]
  const out = []
  let buf = ''
  for (const s of sentences) {
    const piece = s.trim()
    if (!piece) continue
    if (piece.length > max) {
      if (buf) out.push(buf)
      buf = ''
      out.push(...splitLong(piece, max))
    } else if ((buf + ' ' + piece).trim().length > max) {
      out.push(buf)
      buf = piece
    } else {
      buf = (buf + ' ' + piece).trim()
    }
  }
  if (buf) out.push(buf)
  return out
}

// Bardzo długie zdanie: tniemy po przecinkach, a w ostateczności po spacjach.
function splitLong(sentence, max) {
  const out = []
  let buf = ''
  for (const word of sentence.split(/(?<=,)\s+|\s+/)) {
    if ((buf + ' ' + word).trim().length > max && buf) {
      out.push(buf)
      buf = word
    } else {
      buf = (buf + ' ' + word).trim()
    }
  }
  if (buf) out.push(buf)
  return out
}

// Szybkości czytania przełączane przyciskiem.
export const SPEECH_RATES = [1, 1.25, 1.5, 0.85]

// Tekst notatki podzielony na bloki (akapit, punkt listy, komórka, ramka…), każdy zakończony
// znakiem przestankowym, żeby syntezator zrobił pauzę. Idzie po drzewie elementów, więc nie gubi
// tekstu, który stoi obok zagnieżdżonej listy albo wprost w ramce <div>. Rysunki SVG pomija.
const INLINE = new Set(['A', 'ABBR', 'B', 'CODE', 'DEL', 'EM', 'I', 'MARK', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U'])
// Podpisy w rysunkach bywają <span>-ami, ale czyta się je jako osobne zdanie.
const LABEL = /\bstep-name\b|\bfig-title\b/

export function readableBlocks(root) {
  const out = []
  let buf = ''
  const flush = () => {
    const t = buf.replace(/\s+/g, ' ').trim()
    buf = ''
    if (t) out.push(/[.!?:;]$/.test(t) ? t : `${t}.`)
  }
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) buf += child.nodeValue
      if (child.nodeType !== 1) continue
      const tag = child.tagName.toUpperCase()
      if (tag === 'SVG') continue
      if (tag === 'BR') {
        buf += ' '
        continue
      }
      const block = !INLINE.has(tag) || LABEL.test(child.getAttribute?.('class') || '')
      if (block) flush()
      walk(child)
      if (block) flush()
    }
  }
  walk(root)
  flush()
  return out
}
