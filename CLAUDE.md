# CLAUDE.md

Guidance for working in this repository.

## What this is

A personal-use **Safari Web Extension (iOS 18+)** that translates Icelandic → English on web
pages and offers a select-a-word "Look Up" (gloss + Glosbe dictionary link + lazy BÍN
inflection table). Manifest V3, built from Xcode's Safari Extension App template. **Personal use
only** — no App Store goals, keep it minimal.

## Layout

```
Translate Icelandic/                     Host app (SwiftUI settings + onboarding)
  SettingsView.swift                     Key/region entry, toggles, "Test connection"
  SceneDelegate.swift                    Programmatic window → UIHostingController(SettingsView)
  SharedStore.swift                      App Group settings  ⚠️ MIRRORED (see below)
  TranslateIcelandic.entitlements        App Group

Translate Icelandic Extension/
  SafariWebExtensionHandler.swift        Native bridge (async); parses {type,payload}
  MessageRouter.swift                    Dispatch → services; returns {ok, ...}
  Services/TranslationProvider.swift     Pluggable backend protocol + errors
  Services/AzureTranslationProvider.swift   Default backend (Azure Translator v3)
  Services/FallbackTranslationProvider.swift Keyless fallback (MyMemory), sequential
  Services/InflectionService.swift       BÍN inflections via ylhyra.is (search → id)
  Shared/SharedStore.swift               App Group settings  ⚠️ MIRRORED (see below)
  TranslateIcelandicExtension.entitlements  App Group
  Resources/                             Web extension (FLAT — see "Resource layout")
    manifest.json
    messaging.js icelandic.js ui.js pageTranslator.js wordLookup.js content.js  (content scripts, in order)
    weaveWordsMore.js weaveWords.js weaver.js weaver.css   Mixes Icelandic words into English pages
    weaveContext.js weaveForms.json weaveMeanings.json   Background side of it: the form that fits the
                                         sentence, and the meanings on the card (both JSONs generated)
    background.js                        Service worker: router + cache + native bridge
    popup.html/js/css                    Toolbar quick toggles + backend status
    words.html/js/css                    "My words": every word met, search, un-learn, Anki export
    images/  _locales/                   Folder references (preserved verbatim)

chrome/                                  Desktop-Chrome build (Chromium: Edge/Brave/Opera too)
  src/manifest.json                      MV3; service_worker + host_permissions (no nativeMessaging)
  src/background.js                      Service worker: SAME router/cache as Safari; native() seam
                                           replaced by direct fetch() to the services below
  src/services/azure.js mymemory.js inflection.js   JS ports of the Swift services
  src/services/settings.js               Baked-config + defaults → status response
  src/package.json                       {"type":"module"} for Node tooling only (not shipped)
  config.example.js                      Tracked template; copy to config.local.js (gitignored)
  vendor/browser-polyfill.min.js         Mozilla webextension-polyfill (MPL-2.0), vendored
  dist/                                  Build output (gitignored) — load this unpacked
scripts/build-chrome.mjs                 Assembles chrome/dist/ from Resources/ + chrome/src/
scripts/build-words.mjs                  Validates the vocabulary, generates weaveWordsMore.js + words-evidence.tsv
scripts/words-exclude.txt                Words the generator must leave out
```

## Word mixing (`weaver.js`)

- On English pages (top frame only) a few words become `húsið (house)`. `content.js` `syncWeave()`
  turns it off on Icelandic pages and during page translation, since the two would undo each other.
- **Never show a form the sentence doesn't call for.** Words that never change (`og`, `ekki`) are
  swapped locally. The others go to the background with their whole sentence (`weave` message);
  Azure's word alignment gives the form, and `weaveContext.js` (shared by both backgrounds) accepts it
  only if `weaveForms.json` (from BÍN) lists it for the validated word and number. No key, no quota or
  no match: the word stays English.
- **This sends what the user reads to Azure.** Keep mail and chat hosts in `PRIVATE` (`weaver.js`),
  keep the sentence cache in `storage.session` only, and update `docs/PRIVACY.md` + `privacy.html`
  when this changes. `MONTHLY_CHARS` leaves part of the free quota for page translation.
- **Never ship an unconfirmed word.** Edit `weaveWords.js` (hand-picked) or `words-exclude.txt`, then
  run `scripts/build-words.mjs` (sources are listed in its header, ~200 MB, not in the repo). It
  requires the form in BÍN and two confirmations of the meaning. `check_js.mjs` fails on any word
  missing from `words-evidence.tsv`.
- The amount is a quota per sentence (`LEVELS`, named in the popup). Sentences with too few unlocked
  words borrow locked ones, so the quota is met.
- Words unlock with use (`START`, `UNLOCK_EVERY`) and the least-seen goes first. After `REVIEW_AT`
  sightings a word is tested when due (`REVIEW_DAYS`): shown without its English, except in links,
  where a tap can't reveal it. Reading past it counts as remembered, a tap as forgotten. Until it is
  due it only fills gaps, with its English; without that, swaps would die out as words get familiar.
- Phrases are listed in `weaveWords.js` (`PHRASES`), only ones that never change form.
- State is in `storage.local`, followed live by all tabs and shown on `words.html`: `weaveSeen`
  (counts), `weaveMemory` (word → [step, next review]), `weaveKnown` (marked as learned), `weaveRecallOff`, `weaveOff`, `weaveLevel`, `weaveSites` (popup), `weaveUsage` (characters sent this month).
- Swaps change Text-node values only; the underline is a CSS custom highlight, so no elements are added.

## How it fits together

- Content scripts share one isolated world; each file is an IIFE that exposes its API on
  `window.__TI__` (`TI.bg`, `TI.ice`, `TI.ui`, `TI.page`, `TI.word`). `content.js` runs last and
  wires them up.
- **JS never holds the API key and never calls translation/dictionary APIs directly.** Content
  scripts message `background.js`; only the background calls the native handler via
  `browser.runtime.sendNativeMessage`; only the native side (Swift) reads the key and makes
  network requests. This keeps the secret in the App Group and avoids CORS. (The Glosbe dictionary
  is just an external link the user opens — no API call, no message.)
- **Message protocol** (`{ type, payload }` → `{ ok, ... }`):
  - `translate` `{texts,from,to}` → `{ok, translations:[String], error?}` (`error`: only the cached
    texts could be served, the rest are `""`)
  - `inflect` `{word, wordClass?}` → `{ok, lemma, wordClass, forms:[{label, form}], sourceUrl}`
  - `weave` `{items:[{text, words:[{at, english, kind}]}]}` → `{ok, forms:[[String|null]], error?}`
    (background only; it calls the native `align` `{texts}` → `{ok, results:[{text, proj}]}`)
  - `meanings` `{kind, word}` → `{ok, meanings:[String]}` (background only, from `weaveMeanings.json`)
  - `status` → `{ok, provider, hasKey, region, useWiktionary, useBin, tapToTranslate, autoTranslate}`
    (`useWiktionary` is a legacy key name — it now gates the **Glosbe** dictionary link, not Wiktionary.)
  - On failure: `{ ok: false, error }` (JS rejects).
- **Caching** lives in `background.js`: translations are cached in `storage.local` (keyed by
  `from\nto\ntext`, capped, persisted); `inflect` is cached in memory per word.
- **Failed texts come back as `""`** from a provider, never as the source text: `background.js`
  caches any non-empty string, so echoing the source would make the failure permanent.
- **Per-node state in `pageTranslator.js` is weak** (`WeakMap`), because infinite feeds discard nodes
  constantly. A node counts as translated only while it still holds *our* English, so text the page
  rewrites (React) is picked up again and revert never overwrites it.

## Chrome build (the seam)

- **`background.js` is the only platform-specific file.** Content scripts, popup, detector, UI,
  `_locales`, icons, the message protocol, and the cache logic are **shared verbatim** with Safari —
  single-source in `Translate Icelandic Extension/Resources/`. The Chrome `background.js` is a
  structural copy of the Safari one with the `native()` seam (`sendNativeMessage` → Swift) swapped
  for direct `fetch()` to `chrome/src/services/*.js` (ports of the Swift services). Service workers
  may fetch cross-origin via `host_permissions` — no CORS, no native app.
- **Don't fork the content scripts.** Edit them in `Resources/` and rebuild; `scripts/build-chrome.mjs`
  copies them into `chrome/dist/`. The only build-time transform is injecting the polyfill `<script>`
  into `popup.html` and `words.html`.
- **`webextension-polyfill` is required**, not cosmetic: Chrome exposes `chrome.*` (not `browser.*`)
  and — unlike Safari — a Chrome `onMessage` listener that *returns a Promise* does **not** reply.
  The polyfill provides `browser.*` and the promise-returning-listener behaviour the shared code
  depends on. It's loaded first in `content_scripts`, `import`ed at the top of the SW, and injected
  into `popup.html` by the build.
- **No native side ⇒ no SharedStore/App Group.** The key/region are **baked** from
  `chrome/config.local.js` (gitignored; mirrors `Config/Secrets.xcconfig`) into `chrome/dist/config.js`
  at build time; feature toggles use `SharedStore`'s defaults in `services/settings.js`. No key →
  MyMemory fallback. There is **no options/settings UI** in Chrome (popup per-session toggles only).
- **`User-Agent` can't be set from `fetch()`** (forbidden header); the Swift services' descriptive UA
  is dropped — the browser's own UA satisfies ylhyra.
- **Action icon must be PNG** in Chrome (`images/icon-*.png`), not Safari's `toolbar-icon.svg`.

## Conventions & gotchas

- **Settings storage:** App Group UserDefaults (`group.arturkin.Translate-Icelandic-ios`), not the
  Keychain. Fine for a personal-use, low-value translator key; a shipping app should use the
  Keychain. The app writes; the extension reads.
- **Hard-coded key (env file):** `Config/Secrets.xcconfig` (gitignored; copy from
  `Config/Secrets.example.xcconfig`) feeds `AZURE_TRANSLATOR_KEY`/`AZURE_TRANSLATOR_REGION` into the
  extension's Info.plist (`$(…)`), which `MessageRouter.configuredKey/Region` read as a fallback.
  In-app settings take precedence. Public repo — never commit the real file. A fresh clone without
  it builds fine (the `$(…)` placeholder is guarded) and falls back to MyMemory.
- **`SharedStore.swift` is intentionally duplicated** in both targets and must be kept identical.
  Xcode 16 synchronized folder groups (`PBXFileSystemSynchronizedRootGroup`, objectVersion 77)
  can't share one file across targets without fragile project edits.
- **Synchronized project:** files added under a target folder are auto-included — usually no
  `project.pbxproj` editing needed. Swift files in subfolders compile fine.
- **Resource layout is FLAT.** Web resources in `Resources/` subfolders get path-flattened into
  the bundle (breaking `manifest.json` paths), so all JS/HTML/CSS live at `Resources/` root.
  Exceptions are `images/` and `_locales/`, which are folder references (`explicitFolders`).
- **Icelandic detection** (`icelandic.js`) has **two** heuristics, used in different places:
  - `isLikelyIcelandic(text)` — *sensitive*, for SHORT strings (one text node in the page
    translator, one selection). A single þ/ð/æ is enough; stopwords + accents also count.
  - `isLikelyIcelandicPage(text)` — *strict, density-based*, for the PAGE gate (`content.js`
    `activateForLanguage()` → the floating button + auto-enabling look-up). A lone þ/accent/`var` on an
    English page must NOT flip it, so this needs a real ratio of stopwords AND/OR þ/ð/æ over enough
    words. Tune both here; the translation API still does authoritative per-text detection.
- **Look-up is SELECTION-DRIVEN** (`wordLookup.js`), deliberately *not* a press-and-hold — long-press
  is iOS's own text-selection gesture and stealing it fought normal selecting/copying. We never open
  anything on press and never touch the OS selection. Instead: the OS selects natively (a word via
  long-press, a phrase by dragging); when an Icelandic selection settles (`selectionchange`/`mouseup`/
  `touchend` → `onSelectionEnd`, 30ms debounce) we show an inline **"Look up"/"Translate" chip**
  (`TI.ui.showSelectionChip`, anchored above the selection); tapping the chip opens the look-up
  panel. A single token only needs to be *word-like* (≥2 letters) since the feature is already gated
  to Icelandic pages; multi-word selections keep the stricter `isLikelyIcelandic` filter. The chip's
  `pointerdown` does `preventDefault`+`stopPropagation` so pressing it doesn't collapse the selection.
  While active it force-enables `user-select` and `stopPropagation`s page `selectstart` handlers
  (never `preventDefault`) so drag-selection works where sites block it (Facebook). **Auto-enabled
  only on likely-Icelandic pages** (gated in `content.js` via `activateForLanguage()`); the popup toggle
  can force it on any page. All listeners are added/removed together in `TI.word.setEnabled`.
- **Look-up panel is cheap to open:** on open it only fetches the gloss (`translate`). The **Glosbe**
  dictionary is a plain external link (`https://glosbe.com/is/en/<word>`, no fetch). The **BÍN
  inflection table is lazy** — a "Show inflection table" disclosure that calls `inflect` (and fills
  the lemma line) only when tapped. Both sections are gated by the `useWiktionary` (now "dictionary
  link") and `useBin` settings respectively.
- After editing Swift, check LSP diagnostics; prefer LSP navigation over grep for code.

## Build & test

```sh
# Full QA harness: JS logic + config + live API contracts + build + unit tests
./scripts/qa.sh
./scripts/qa.sh --fast    # quick checks only (skip Xcode build/tests)

# E2E: real extension in Chromium against mocked APIs (~6s); optional name filter
node scripts/qa/e2e_chrome.mjs [filter]

# Chrome build (desktop) — assembles chrome/dist/, then Load unpacked in chrome://extensions
node scripts/build-chrome.mjs

# Or directly:
# Compile app + extension for the simulator (no signing)
xcodebuild -scheme "Translate Icelandic" -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build

# Unit tests (settings contract)
xcodebuild -scheme "Translate Icelandic" -sdk iphonesimulator \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  -only-testing:"Translate IcelandicTests" test
```

QA harness: `scripts/qa.sh` (+ `scripts/qa/check_js.mjs`, `check_chrome.mjs`, `e2e_chrome.mjs`,
`check_apis.py`). The e2e step needs Playwright's Chromium (`npx playwright install chromium`) and is
skipped without it.
On-device checklist: [`docs/QA.md`](docs/QA.md). The harness validates the Icelandic detector, JS
syntax, the Chrome build + MV3 manifest (`check_chrome.mjs`: builds `chrome/dist/`, checks
`host_permissions` and that every referenced file resolves), config validity, the live external-API
contracts, the build, and unit tests without a device.

**Iterating on the app** (where to edit, per-platform build/run/debug loops, change recipes):
[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## External APIs

- **Azure Translator** v3 `POST /translate?api-version=3.0&from=is&to=en` — headers
  `Ocp-Apim-Subscription-Key`, `Ocp-Apim-Subscription-Region`. Free F0: 2M chars/month.
- **MyMemory** `GET /get?q=&langpair=is|en` — keyless fallback, rate-limited.
- **BÍN / ylhyra** `GET /api/inflection?search={word}` → lemma + `BIN_id`, then
  `?id={BIN_id}&type=flat` → full paradigm (one entry per form). Falls back to a BÍN page link.
- **Glosbe** — *not an API call*: the look-up panel just links to `https://glosbe.com/is/en/{word}`
  (replaced the old Wiktionary definition fetch; Glosbe's bilingual examples are more useful and a
  link keeps the panel fast).
