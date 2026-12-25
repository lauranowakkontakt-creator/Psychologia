import { expect, open, test } from './fixtures.js'

// Boty-testerzy. Zamiast sprawdzać z góry wypisane ekrany, chodzą po aplikacji jak użytkownik:
//  - „zwiedzacz” zaczyna od startu i klika każdy link wewnątrz aplikacji (#/...), aż obejdzie wszystko;
//    łapie martwe linki („Nie ma takiej strony”), błędy w konsoli i ekrany, które jadą w bok,
//  - „klikacz atlasu” otwiera atlas mózgu tak jak na telefonie (w ramce aplikacji) i klika każdą
//    pozycję w każdej zakładce; po każdym kliknięciu panel musi mieć tytuł, pasek wyboru pod modelem
//    musi pokazywać to samo, a nic nie może wystawać poza ekran,
//  - „wędrowiec” klika losowo, wraca i idzie dalej – ekran nigdy nie może być pusty,
//  - „bez obcych serwerów” sprawdza, że aplikacja i atlas nie pobierają niczego z zewnątrz.
// Błędy konsoli zbiera fixture (fixtures.js) – każdy test kończy się błędem, jeśli jakiś był.

const MAX_PAGES = 400

test.describe('Bot-zwiedzacz', () => {
  test.setTimeout(240_000)

  test('obchodzi wszystkie linki w aplikacji: bez martwych linków i bez jazdy w bok', async ({ page }) => {
    const seen = new Set([''])
    const queue = ['']
    const problems = []
    while (queue.length && seen.size <= MAX_PAGES) {
      const path = queue.shift()
      await open(page, path)
      const info = await page.evaluate(() => {
        const doc = document.documentElement
        const links = [...document.querySelectorAll('a[href^="#/"]')].map((a) => a.getAttribute('href').slice(2))
        return {
          title: document.querySelector('main.page h1')?.textContent?.trim() || '',
          wide: doc.scrollWidth > doc.clientWidth + 1 ? `${doc.scrollWidth}px > ${doc.clientWidth}px` : '',
          links,
        }
      })
      if (info.title === 'Nie ma takiej strony') problems.push(`martwy link: #/${path}`)
      if (info.wide) problems.push(`#/${path}: poziome przewijanie ${info.wide}`)
      for (const link of info.links) {
        // to samo miejsce z innym fragmentem (#nagłówek) albo zapytaniem to ten sam ekran
        const clean = link.split('#')[0]
        if (!seen.has(clean)) {
          seen.add(clean)
          queue.push(clean)
        }
      }
    }
    expect(seen.size, 'bot nie znalazł linków').toBeGreaterThan(5)
    expect(problems).toEqual([])
  })
})

// Atlas w ramce aplikacji, jak na telefonie.
async function openAtlasInApp(page) {
  await open(page, 'atlas')
  const frame = page.frameLocator('iframe.atlas-frame')
  const handle = await page.locator('iframe.atlas-frame').elementHandle()
  const inner = await handle.contentFrame()
  await inner.waitForFunction(() => window.ATLAS && document.querySelector('#panel h2'), null, { timeout: 60_000 })
  return { frame, inner }
}

test.describe('Bot-klikacz atlasu (w aplikacji)', () => {
  test.skip(({ browserName }) => browserName === 'webkit', 'ciężki render 3D: tylko Chromium')
  test.setTimeout(180_000)

  test('ramka rośnie z treścią: przewija się jedna strona, nie okno w oknie', async ({ page }) => {
    const { inner } = await openAtlasInApp(page)
    await expect
      .poll(async () => {
        const frameH = await page.locator('iframe.atlas-frame').evaluate((e) => e.offsetHeight)
        const contentH = await inner.evaluate(() => document.documentElement.scrollHeight)
        return Math.abs(frameH - contentH)
      })
      .toBeLessThanOrEqual(2)
  })

  test('dotknięcie modelu pokazuje pod nim nazwę i funkcję, „Opis” prowadzi do opisu', async ({ page }) => {
    const { frame, inner } = await openAtlasInApp(page)
    const bar = frame.locator('#selbar')
    await expect(bar).toBeHidden()
    // legenda kolorów płatów jest widoczna także na telefonie
    await expect(frame.locator('#lobeleg')).toBeVisible()
    await expect(frame.locator('#lobeleg')).toContainText('Płat czołowy')

    const box = await frame.locator('#gl').boundingBox()
    let hit = false
    for (const [fx, fy] of [[0.45, 0.45], [0.35, 0.4], [0.55, 0.35], [0.4, 0.55], [0.6, 0.5]]) {
      await page.touchscreen.tap(box.x + box.width * fx, box.y + box.height * fy)
      if (await inner.evaluate(() => !!window.ATLAS._state.region)) {
        hit = true
        break
      }
    }
    expect(hit, 'dotknięcie modelu nic nie wybrało').toBe(true)
    await expect(bar).toBeVisible()
    const title = (await frame.locator('#panel h2').textContent()).trim()
    await expect(frame.locator('#selbar-name')).toHaveText(title)
    await expect(frame.locator('#selbar-sum')).not.toBeEmpty()
    // pasek leży w widoku tuż pod modelem
    const barBox = await bar.boundingBox()
    expect(barBox.y + barBox.height, 'pasek wyboru poza ekranem').toBeLessThan(page.viewportSize().height + (await page.evaluate(() => scrollY)))

    // „Opis” przewija płynnie, a na serwerze CI (render 3D bez karty graficznej) klatki są rzadkie,
    // więc samo przewijanie trwa kilka sekund – stąd dłuższy limit niż domyślne 5 s.
    const before = await page.evaluate(() => scrollY)
    await frame.locator('#selbar-more').click()
    await expect
      .poll(async () => (await frame.locator('#panel h2').boundingBox()).y, { timeout: 20_000 })
      .toBeLessThan(page.viewportSize().height)
    expect(await page.evaluate(() => scrollY), '„Opis” nie przewinął strony').toBeGreaterThan(before)
    await frame.locator('#selbar-x').click()
    await expect(bar).toBeHidden()
    expect(await inner.evaluate(() => window.ATLAS._state.region)).toBeNull()
  })

  test('każda pozycja w każdej zakładce: panel z tytułem, zgodny pasek wyboru, nic nie wystaje', async ({ page }) => {
    const { inner } = await openAtlasInApp(page)
    // Klikanie dzieje się w samej stronie atlasu, jedno po drugim: prawdziwe kliknięcia w przyciski,
    // ale bez czekania na lot kamery i render 3D (bez karty graficznej to by trwało kilkanaście minut).
    const result = await inner.evaluate(() => {
      const problems = []
      let clicks = 0
      const W = document.documentElement.clientWidth
      const $ = (s) => document.querySelector(s)
      const overflowing = () => {
        const out = []
        if (document.documentElement.scrollWidth > W + 1) out.push(`strona ${document.documentElement.scrollWidth}px`)
        for (const el of document.querySelectorAll('#panel *, .stage *, .tabpanel:not([hidden]) > *')) {
          if (el.closest('.tablewrap, .viewscroll, nav.tabs, pre, #labels')) continue // przewijają się w bok celowo albo są przycinane
          const r = el.getBoundingClientRect()
          if (r.width && r.right > W + 1) out.push(`${el.tagName.toLowerCase()}.${el.className}: ${Math.round(r.right)}px`)
        }
        return out.slice(0, 3)
      }
      const check = (where) => {
        clicks++
        const h2 = $('#panel h2')?.textContent.trim()
        if (!h2) problems.push(`${where}: panel bez tytułu`)
        const s = window.ATLAS._state
        if (s.region || s.disorder || s.network || s.pathways.size) {
          if ($('#selbar').hidden) problems.push(`${where}: brak paska wyboru pod modelem`)
          else if ($('#selbar-name').textContent.trim() !== h2) problems.push(`${where}: pasek „${$('#selbar-name').textContent}” ≠ panel „${h2}”`)
        }
        for (const o of overflowing()) problems.push(`${where}: wystaje ${o}`)
      }
      const tab = (t) => $(`#tabs [data-tab="${t}"]`).click()
      const tabs = [
        ['dis', '#tab-dis [data-dis]'],
        ['reg', '#reglist [data-reg]'],
        ['net', '#netlist [data-net]'],
        ['nt', '#nttable button'],
        ['drugs', '#druglist button'],
      ]
      for (const [t, selector] of tabs) {
        tab(t)
        const n = document.querySelectorAll(selector).length
        if (!n) problems.push(`zakładka ${t}: pusta`)
        for (let i = 0; i < n; i++) {
          tab(t)
          const el = document.querySelectorAll(selector)[i]
          const label = el.textContent.trim().slice(0, 40)
          el.click()
          check(`${t} → ${label}`)
          // każdy przycisk w panelu po wybraniu (obszary, szlaki, sieci, „wróć”) też musi działać
          if (t === 'dis' || t === 'reg') {
            const inPanel = [...document.querySelectorAll('#panel button')].map((b, j) => j)
            for (const j of inPanel.slice(0, 6)) {
              const b = document.querySelectorAll('#panel button')[j]
              if (!b || b.id === 'selbar-x') continue
              const bl = b.textContent.trim().slice(0, 30)
              b.click()
              check(`${t} → ${label} → ${bl}`)
              tab(t)
              document.querySelectorAll(selector)[i].click()
            }
          }
        }
      }
      for (const b of document.querySelectorAll('#pw-btns [data-pw]')) {
        b.click()
        check(`szlak ${b.dataset.pw}`)
        b.click()
      }
      $('#selbar-x').click()
      if (!$('#selbar').hidden) problems.push('przycisk × nie chowa paska wyboru')
      $('#dim [data-dim="2d"]').click()
      for (const axis of ['x', 'z', 'y']) {
        $(`#sec-axis [data-axis="${axis}"]`).click()
        if (document.querySelectorAll('#flat .fr').length < 3) problems.push(`2D ${axis}: pusty przekrój`)
        const fr = document.querySelector('#flat .fr[data-r]:not(.rib)')
        if (fr) {
          fr.dispatchEvent(new MouseEvent('click', { bubbles: true }))
          check(`2D ${axis} → ${fr.getAttribute('data-label')}`)
        }
      }
      $('#dim [data-dim="3d"]').click()
      for (const t of ['cells', 'read', 'json']) {
        tab(t)
        for (const o of overflowing()) problems.push(`zakładka ${t}: wystaje ${o}`)
      }
      return { problems, clicks }
    })
    expect(result.clicks, 'bot prawie nic nie kliknął').toBeGreaterThan(50)
    expect(result.problems).toEqual([])
  })
})

test.describe('Bez obcych serwerów', () => {
  // Czcionki, three.js i siatki mózgu są w paczce: ani jedno zapytanie nie wychodzi poza aplikację.
  for (const [name, path] of [['aplikacja', './'], ['atlas', 'atlas/index.html?theme=night']]) {
    test(`${name} niczego nie pobiera z zewnątrz`, async ({ page, baseURL }) => {
      const outside = []
      page.on('request', (r) => {
        const url = r.url()
        if (!url.startsWith('data:') && !url.startsWith('blob:') && !url.startsWith(baseURL)) outside.push(url)
      })
      await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
      await page.goto(path)
      if (name === 'atlas') await page.waitForFunction(() => window.THREE?.OrbitControls && window.ATLAS, null, { timeout: 60_000 })
      else await expect(page.locator('main.page')).not.toBeEmpty()
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready
        return ['16px Geist', '16px Newsreader'].map((f) => document.fonts.check(f) && [...document.fonts].some((x) => f.includes(x.family.replace(/"/g, ''))))
      })
      expect(fonts, 'czcionki aplikacji się nie wczytały').toEqual([true, true])
      expect(outside).toEqual([])
    })
  }
})

// Klika na oślep to, co akurat widać, i co chwilę wraca przyciskiem „wstecz” albo „dalej”,
// tak jak ktoś, kto szuka po aplikacji. Losowanie ma stały początek, więc błąd da się powtórzyć.
function randomFrom(seed) {
  let s = seed
  return (n) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return Math.floor((s / 2147483648) * n)
  }
}

test.describe('Bot-wędrowiec', () => {
  test.setTimeout(120_000)
  for (const seed of [7, 42, 2025]) {
    test(`losowe chodzenie po aplikacji, wstecz i dalej (ziarno ${seed})`, async ({ page }) => {
      const pick = randomFrom(seed)
      const trail = []
      await open(page)
      for (let step = 0; step < 45; step++) {
        const roll = pick(10)
        if (roll < 2 && trail.length > 1) {
          await page.goBack()
          trail.push('wstecz')
        } else if (roll === 2 && trail.length > 1) {
          await page.goForward()
          trail.push('dalej')
        } else {
          // Atlas (ciężki render 3D) ma własnego bota.
          const did = await page.evaluate((r) => {
            const all = [...document.querySelectorAll('main.page a[href^="#/"], main.page button, .topbar a, .topbar button')].filter(
              (el) => el.getClientRects().length && !el.disabled && !/atlas/.test(el.getAttribute('href') || '')
                && !/drukuj|kopię|słuch|czytaj|odtw/i.test(`${el.textContent} ${el.getAttribute('aria-label') || ''}`),
            )
            const el = all[r % all.length]
            if (!el) return 'nic do kliknięcia'
            el.click()
            return (el.textContent.trim() || el.getAttribute('aria-label') || el.tagName).slice(0, 40)
          }, pick(1000))
          trail.push(did)
        }
        const where = () => `krok ${step}: ${page.url()} po: ${trail.slice(-6).join(' > ')}`
        await expect(page.locator('main.page'), where()).not.toBeEmpty()
        await expect(page.getByText('Nie ma takiej strony'), where()).toHaveCount(0)
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(wide, `jazda w bok, ${where()}`).toBeLessThanOrEqual(1)
      }
    })
  }

  test('szybkie przełączanie ekranów kończy się na ostatnim', async ({ page }) => {
    await open(page)
    for (const h of ['studia', 'powtorki', 'egzamin', 'postep', 'mapa', 'dopiski', 'szukaj', 'kursy']) {
      await page.evaluate((x) => { window.location.hash = `#/${x}` }, h)
    }
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kursy')
    await page.goBack()
    await expect(page).toHaveURL(/#\/szukaj$/)
  })
})
