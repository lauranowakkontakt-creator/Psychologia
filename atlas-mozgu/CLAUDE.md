# Atlas mózgu i zaburzeń psychicznych

Moduł edukacyjny do aplikacji psychologicznej Laury (dla studentów i młodych specjalistów, PL). Interaktywny model 3D mózgu (three.js): obszary i ich funkcje, 17 zaburzeń z kodami ICD-11, mapy efektów ENIGMA, komórki, neuroprzekaźniki, sieci. Moduł jest edukacyjny, nie diagnostyczny (unikamy klasyfikacji jako wyrób medyczny wg EU MDR).

## Język i styl
- Cała treść dla użytkownika po polsku, z polskimi znakami. Liczby z przecinkiem dziesiętnym (−0,14).
- Teksty naturalne, bez nadmuchanych sformułowań i konstrukcji „nie X, tylko Y”.
- Laura woli krótkie, bezpośrednie odpowiedzi.

## Wersja 2 (zmiany)
- Wygląd jak w aplikacji Psycho: motyw `night`/`day` z `?theme=` lub wiadomości `{type:"psycho-theme",theme}` z aplikacji (ekran `#/atlas`, `src/views/AtlasView.jsx`, ramka z `public/atlas/index.html`).
- Tryb 3D i 2D (`renderFlat` w app.js: prawdziwy przekrój wyliczany z siatek modelu, `sliceGeo` i `chainLoops`). Bez WebGL atlas sam przechodzi w 2D (`has3d`).
- Przekroje (strzałkowy, czołowy, poziomy) z kolorowymi „zaślepkami” (stencil, `addCapSet`), kliknięcie w przekrój wykrywa strukturę (`insideAt`).
- Szlaki neuroprzekaźników (`PATHWAYS` w data.js: da, 5ht, na, ach, glu, gaba) z animowanymi cząsteczkami, świeceniem źródła i barwieniem celów; leki (`DRUGS`) podświetlają szlaki i pokazują mechanizm na rysunku synapsy.
- Sieci: węzły z etykietami i połączeniami; zaznaczenie obszaru pulsuje, kamera leci do widoku odpowiedniego dla obszaru.
- Treści uzupełnione z notatek z wykładów (neurofizjologia, psychiatria): sieci DAN/VAN, obwód Papeza, ciała kolankowate i suteczkowate, neurony lustrzane, komórki Schwanna, lateralizacja kory przedczołowej.
- `src/meaning.js`: `MEANING` (opis „co to znaczy” dla każdej pary zaburzenie:obszar) i `PW_NOTES` (jak zaburzenie wiąże się ze szlakiem). Każda para w `DISORDERS` musi mieć wpis w `MEANING` (pilnuje tego `e2e/atlas.spec.js`).
- Zaznaczenie obszaru to świecąca nakładka (`updateSelOverlay`), a rysowanie jest na żądanie (render tylko przy zmianie), żeby nie obciążać telefonu. Puls gaśnie po 4 s (`pulsing`), stale rysują się tylko płynące szlaki.
- Wybrane zaburzenie zostaje jako kontekst przy klikaniu obszarów i szlaków; szlaki w panelu zaburzenia pokazują się tylko, gdy `PATHWAYS[].disorders` je wymienia.
- Po zmianach w `src/` zawsze `python3 scripts/build.py` (kopiuje też do `../public/atlas/`, razem z `lib/`).
- three.js r128 i OrbitControls są w `lib/` (bez CDN): atlas działa bez internetu, pilnuje tego `e2e/boty.spec.js`.
- Telefon: pod modelem pasek wyboru `#selbar` (nazwa, pierwsza funkcja, „Opis” skacze do panelu, × czyści), uzupełniany
  razem z panelem w `showPanel()` (jedno miejsce, więc nazwa na pasku i w panelu zawsze się zgadza). Legenda kolorów leży pod modelem zamiast na nim.
- W aplikacji atlas wysyła swoją wysokość (`{type:"psycho-atlas-height",h}`), a `AtlasView` ustawia ją ramce,
  więc na telefonie przewija się jedna strona (na szerokim ekranie h=null i zostaje stała wysokość).
- Boty w `e2e/boty.spec.js`: klikają każdą pozycję w każdej zakładce i sprawdzają tytuł panelu, pasek wyboru i to,
  że nic nie wystaje za ekran.

## Struktura
- `src/template.html` — HTML + CSS (tokeny kolorów w `:root`, jasny i ciemny motyw), w miejsca `/*DATA*/ /*EXTRAS*/ /*APP*/` build wkleja kod. Czcionki bierze z `../fonts/` aplikacji.
- `src/data.js` — treść: `REGIONS` (id → nazwa, łacina, funkcje, uszkodzenie, chemia), `DISORDERS` (regiony z kierunkiem zmiany i siłą dowodów), `CELLS`, `PATHWAYS`, `NETWORKS`, `SOURCES`.
- `src/app.js` — scena three.js, mapowanie anatomii (`PARCEL`, `REGION_PARCELS`, `SCTX`, `MARKERS`), kolorowanie, wybieranie myszą, panel szczegółów, zakładki.
- `src/extras.js` — rysunek neuronu (SVG), tabela neuroprzekaźników, lista źródeł, eksport JSON, przełączanie zakładek.
- `data/geo.json` — siatki w base64: kora lh/rh (fsaverage5, 10242 wierzchołki/półkulę, etykiety Desikan-Killiany 1–35, sulc), podkorowe sctx_lh/rh (ENIGMA Toolbox; 8 struktur), móżdżek i pień (z szablonu MNI152 + tekstura T1).
- `data/enigma.json` — Cohen's d na obszar dla 8 zaburzeń (mdd, bd, scz, ocd, adhd, asd, an, asp), z ENIGMA Toolbox.
- `dist/index.html` + `dist/geo.js` — gotowa strona (ok. 240 KB) i osobno siatki z mapami ENIGMA (ok. 4 MB, zmieniają się rzadko, więc zostają w pamięci telefonu). Nie edytuj ich ręcznie: zmieniaj `src/` i przebuduj.
- `scripts/` — budowanie i potok danych (patrz niżej).

## Budowanie
```
python3 scripts/build.py      # src + data → dist/index.html
open dist/index.html          # podgląd; three.js r128 leży w lib/ i jest kopiowany obok strony (działa offline)
```

## Regeneracja siatek (rzadko potrzebna)
`data/geo.json` i `data/enigma.json` już są gotowe. Żeby je odtworzyć:
```
pip install nibabel nilearn scikit-image scipy numpy matplotlib
git clone --depth 1 https://github.com/MICA-MNI/ENIGMA.git vendor/ENIGMA
python3 scripts/build_cerebellum.py   # móżdżek + pień → data/cs.pkl (+ data/seg_check.png do kontroli)
python3 scripts/build_geo.py          # wszystko → data/geo.json, data/enigma.json
```
Ścieżkę do danych ENIGMA można też podać przez `ENIGMA_DATASETS`.

## Ważne szczegóły
- Układ współrzędnych: MNI (x prawo, y przód, z góra) → three.js przez `toV(x,y,z) = (x, z−10, −(y+18))`.
- Etykiety kory: indeksy w `DK` w app.js (kolejność tabeli kolorów FreeSurfer; 4 = corpuscallosum, 0 = ściana przyśrodkowa). Klucze ENIGMA: `L_<nazwa>`, `R_<nazwa>`; podkorowe `Lhippo`, `Ramyg`, `LLatVent` itd.
- Kolejność struktur sctx (liczby wierzchołków lh): accumbens 867, amygdala 1419, caudate 3012, hippocampus 3784, pallidum 1446, putamen 4003, thalamus 3726, ventricles 7653.
- Małe jądra (VTA, miejsce sinawe, jądra szwu, podwzgórze itp.) to kulki w przybliżonych współrzędnych MNI (`MARKERS`).
- Każdy nowy region w `DISORDERS`/`NETWORKS` musi istnieć w `REGIONS` i mieć reprezentację 3D (parcel, sctx, marker, pień lub móżdżek).
- Twierdzenia naukowe muszą mieć źródło w `SOURCES`. Wielkości efektów przy zaburzeniach bez danych ENIGMA nie wymyślamy.

- Wybrany obszar musi być widoczny: kamera i przezroczystość kory dobierają się w `focusRegion`, a `e2e/atlas.spec.js` liczy
  to promieniami (`ATLAS._exposed()`). Obszar głęboki albo zasłonięty (jak wyspa) wymaga wpisu w `DEEP`, `MEDIAL` lub warunku w `focusRegion`.
- Widok z góry i przekrój poziomy mają przód u góry; lewa półkula jest po lewej. Szlaki rysujemy w jednej (lewej) półkuli.
- Podpisy rozsuwa `placeLabels` (wspólne dla 3D i 2D). Test sprawdza, że nie nachodzą na siebie.

## Licencje danych
- ENIGMA Toolbox (siatki podkorowe, fsaverage5, statystyki): BSD-3, Larivière i in. 2021, Nature Methods.
- fsaverage5 / atlas Desikan-Killiany: FreeSurfer.
- Szablon MNI152 ICBM 2009 (przez nilearn): wolny do użytku z podaniem źródła (Fonov i in. 2011).
- three.js r128: MIT.
- Nie używać grafik ani modeli z BrainFacts.org (prawa autorskie SfN); wolno tylko linkować.

## Pomysły na dalszą pracę
- Przeniesienie do frameworka aplikacji (np. komponent React z `@react-three/fiber`), dane jako osobny JSON.
- Mapy ENIGMA dla kolejnych zaburzeń (PTSD, uzależnienia), gdy będą dostępne publiczne statystyki.
- Test na telefonach (wydajność ~200 tys. trójkątów).
