# Implicit invariants audit

Method: every invariant below is either proved by an executable test in
`test/invariants.test.ts` or `test/releaseInvariants.test.ts`, refuted by a
counterexample that failed on the pre-audit code and is now a regression test,
or marked as an external assumption about Obsidian, Howler, or the platform.
"Fixed" means the regression test failed before the change in the same commit
series and passes now. Counterexamples were first reproduced in a scratch
suite (8 of 8 failed on the base tree) before any fix was written.

## Checkbox mutations (`src/mutationHandler.ts`, `main.ts`)

- M1 (PROVED, was VIOLATED). A single attribute mutation fires `onCheck` iff
  the checkbox is now checked and was not checked before, `onUncheck` iff the
  reverse, and nothing otherwise. "Was checked" means the old `data-task`
  value is non-empty after trimming, because Obsidian renders every non-space
  status (`x`, `X`, `/`, `-`, ...) as a checked box with `data-task` set to
  the trimmed character and an empty value for space.
  Exhaustive test: old values `{null, '', ' ', 'x', 'X', '/'}` x checked
  `{true, false}`. Base counterexample: `oldValue='X'`, `checked=false` fired
  nothing, so unchecking a capital-X task was silent. Fixed by deriving
  was-checked from any non-empty trimmed value, matching Obsidian semantics.
  The handler also requires `attributeName === 'data-task'`, so records
  for other attributes are ignored rather than interpreted (test). A
  non-string `oldValue` counts as unchecked instead of throwing (test).
  Base code relied entirely on the observer's `attributeFilter` in
  `main.ts` for the attribute check and threw on `undefined` old values.
- M2 (PROVED, was VIOLATED). At most one callback per checkbox per observer
  delivery, and a record carrying no transition does not consume that slot.
  Base counterexample: batch `[{old:'x'}, {old:''}]` with `checked=true`
  fired nothing, because the first (non-transition) record marked the box
  processed. Fixed by marking only on an actual callback. The single-mutation
  special case in the old code was folded into the same loop.
  The dedup mark is recorded before the callback runs, so a throwing
  callback cannot re-fire the same box in that delivery. A throw still
  aborts the rest of that delivery, which the observer reports without
  killing future deliveries.
- M3 (PROVED). Non-attribute mutations, missing checkboxes, and empty batches
  fire nothing. Existing `test/mutationHandler.test.ts` tests.
- M4 (ASSUMPTION). A parent item resolves to its own checkbox via the first
  `.task-list-item-checkbox` descendant. This holds for Obsidian's rendered
  shape, where a task item's own input precedes its nested content. A task
  item rendered without its own input would resolve to a nested task's box.
- M5 (INSPECTION). The `MutationObserver` is disconnected via a `register`
  callback, and `onunload` tolerates a missing sound manager. This relies on
  Obsidian invoking registered callbacks on unload (external).
- M6 (BOUNDARY, not fixed). The handler sees only the final DOM state per
  delivery, so the guarantee is at most one sound per box per delivery, not
  one per transition. Two toggles inside one delivery collapse to at most
  one sound, fired when some record's old value straddles the final state.
  An intermediate excursion can therefore still fire once even when the net
  state is unchanged (checked, then unchecked, then checked within one
  delivery fires a check for the last record). Records carry no action
  source, so programmatic or
  sync-driven `data-task` changes fire exactly like clicks. Dedup identity
  is the resolved element: a re-rendered replacement element for the same
  logical task inside one delivery would not dedup (depends on Obsidian
  re-render behavior, external).
- M7 (BOUNDARY, not fixed). The observer attaches to `activeDocument.body`
  once at load, so tasks in popout windows opened later are never observed.
  This is the standard single-document plugin limitation.
- M8 (BOUNDARY, not fixed). Toggles that happen while `onload` awaits
  settings and sound loading are unobserved. The compensating invariant
  holds: no sound can fire before sounds are initialized, because the
  observer attaches only after `init` resolves.

## Persisted settings (`src/types.ts`, `main.ts`, `src/settings.ts`)

- T1 (PROVED, was VIOLATED). After load, settings always have exactly the ten
  declared keys with values of the declared types: booleans are boolean,
  sounds are strings, sound lists are arrays of unique non-empty strings, and
  volumes are finite numbers clamped to `[0, 1]`. Anything else falls back
  per field to the default. Base counterexamples, via the old
  `Object.assign({}, DEFAULT_SETTINGS, await loadData())`: volume `7`,
  `tickSoundEnabled: 'false'` (truthy string), `tickSounds: 'lorem'` (a
  string where random playback would index characters and the settings UI
  would call string methods that do not exist), duplicate list entries, and
  unknown extra keys carried forever. Fixed by `normalizeSettings` applied
  in `loadSettings` and to the field initializer.
- T2 (PROVED, was VIOLATED). `DEFAULT_SETTINGS` is never mutated through a
  loaded settings object: normalization always builds fresh arrays. Base
  counterexample: with empty persisted data, `settings.tickSounds` was the
  very array in `DEFAULT_SETTINGS`, so the settings UI toggling a sound
  pushed into the defaults for the rest of the session.
  Residual: the exported `DEFAULT_SETTINGS` object itself is not frozen, so
  external code could mutate it, but no shipped code writes to it (grep:
  only reads and spreads).
- T3 (INSPECTION). `SoundManager` captures the settings object once at
  construction. `plugin.settings` is reassigned only in `loadSettings`,
  whose single call site is `onload`, before the manager is constructed.
  Holds under current wiring. Calling `loadSettings` again later would
  silently detach the manager from live settings.
- T4 (PROVED). Slider round-trip: for every integer `k` in `1..100`,
  `setControlValue(k)` stores `k/100` and `getControlValue` returns `k`, for
  both volumes. Exhaustive test. Residual: a stored volume of `0` (reachable
  only by hand-editing `data.json`, since the slider minimum is 1) displays
  as slider value 0; Obsidian's slider clamps its own rendering (external).
  Stored values below `0.005` likewise round to slider `0`, and values not
  on the `1/100` grid (for example `0.015`) do not round-trip through the
  slider. The slider only edits on its own grid, so this is display-only.
- T5 (PROVED). Visibility truth table over `hasSounds x tickEnabled x untickEnabled x useRandomTick x useRandomUntick` (32 combinations): welcome
  group iff no sounds, tick/untick groups iff sounds, random controls iff
  enabled and random, single-sound controls iff enabled and not random,
  volume and preview iff enabled. Exhaustive test.
- T6 (PROVED). Random-list toggling maintains uniqueness given a normalized
  starting list, because sounds offered by the UI come from object keys
  (unique) and a name is pushed only when absent. The description line now
  counts only selections that are still loaded (PROVED by test); stale names
  deliberately remain in the persisted list so they return if the file
  returns, but they are never displayed as selected nor played (see P3).
- T7 (PROVED by existing tests). `downloadSampleSounds` reports exactly the
  fulfilled count with correct singular/plural for 0, 1, and 2, and per-file
  failures do not abort the other download (`Promise.allSettled`).
- T8 (FIXED, inspection proof). Opening the sounds folder awaited nothing:
  `mkdir` was fired and `openPath` called immediately, racing folder
  creation. Now awaited before `openPath`.
  Residual: a failed `mkdir` is still swallowed and the folder open is
  attempted anyway, which is correct for the common already-exists case;
  `openPath`'s own result is not observed.
- T9 (PROVED, was VIOLATED). `setControlValue` refuses keys outside the ten
  declared settings and sanitizes volume writes through the same
  `sanitizeVolume` used at load (finite clamp to `[0, 1]`, default on
  non-numbers), so direct calls cannot store `150`, `-5`, or `NaN` volumes
  or persist junk keys for the session (test). Base code stored
  `Number(value) / 100` and any key unchecked.
- T10 (PROVED, was VIOLATED by inspection). A failed `loadSettings` reload
  preserves the current in-memory settings instead of replacing them with
  defaults (test: good load, then rejecting `loadData`, volume survives).
  On first load the preserved value is the defaults initializer, so first
  load behavior is unchanged.

## Sound loading (`src/soundLoader.ts`)

- L1 (PROVED). Only the eight supported extensions load, matched
  case-insensitively on the basename extension (`.MP3` loads as `audio/mpeg`).
- L2 (PROVED, was VIOLATED). A sound's name is its basename minus only the
  final extension. Base counterexamples: `my.sound.mp3` collapsed to `my`,
  and a hidden file `.mp3` collapsed to the empty name. Now `my.sound` and
  `.mp3` respectively.
  Dotfiles keep their leading dot (`.hidden.mp3` becomes `.hidden`).
- L3 (PROVED, was VIOLATED). Every supported file is reachable under a
  distinct key. Base counterexample: `ding.mp3` and `ding.wav` both mapped
  to `ding`, the second silently overwriting the first. Now the first keeps
  the stem and later collisions fall back to the full basename, then
  `stem-2`, `stem-3`, ... in adapter list order.
  Which colliding file owns the clean stem follows adapter list order, so
  the stem assignment is order-dependent across reloads (reachability is
  not). Switching all keys to full basenames would orphan every existing
  saved selection, so stem-first keys are kept deliberately.
- L4 (PROVED, was VIOLATED). Files named `__proto__` or `toString` load as
  ordinary sounds. Base counterexample: assigning `soundFiles['__proto__']`
  on a plain object invokes the prototype setter and stores nothing. The
  record is now null-prototype and uniqueness checks use `Object.hasOwn`.
- L5 (PROVED, was VIOLATED). One unreadable file does not abort the rest.
  Base counterexample: the single outer `try/catch` returned only the files
  read before the first failure. Per-file failures are now isolated: listing
  isolates metadata failures per file, and content reads happen lazily at
  first play, where one unreadable file does not affect the others.
- L6 (PROVED, was VIOLATED). Zero-byte files are not offered as playable
  sounds. Base behavior produced a `data:...;base64,` URI with an empty
  payload that Howler cannot play. Empty files are now skipped with an error,
  detected by a per-file `stat` at listing time.
- L7 (PROVED). The `MIME_TYPES` table is total over the supported set:
  lookup by lowercased basename extension yields the MIME type, and any
  other extension yields `undefined` and is skipped. Tests cover mp3, wav,
  and ogg outputs.
- L8 (PROVED by tests). Base64 encoding round-trips exactly: in the browser
  it uses `Buffer` when present and otherwise the chunked `btoa` path
  (24 KiB chunks, a multiple of 3, so only the final chunk can carry
  padding): loader tests decode data URIs produced on first play by
  `loadSoundData` and compare byte-for-byte with the mocked file contents,
  including content written through the non-`Buffer` path. The loader wraps
  the adapter's whole `ArrayBuffer`, so no offset-view case arises in the
  call path.
- L9 (PROVED by existing tests). A missing assets folder or an adapter
  failure yields an empty (now possibly partial, per L5) sound record instead
  of throwing.

## Playback (`src/soundManager.ts`)

- P1 (PROVED by inspection plus tests). There is no cached `hasSounds`
  boolean: `playSound` and the direction wrapper (`playFor`) check whether
  the loaded record is empty at call time, so the gate cannot disagree
  with the record. `reloadSounds` swaps the record and disposes the cache
  in one synchronous block after its `await`, so no playback can observe a
  torn state. A playback issued during that `await` uses the old set, and
  its Howl may then be unloaded by the completing reload (bounded,
  documented race). Concurrent reloads apply in finish order, not call
  order (last resolver wins, disposing the other's Howls); the settings
  reload button disables itself during its reload, which covers the main
  UI path.
- P2 (PROVED, was VIOLATED). One cached `Howl` per sound name, created from
  the loaded data URI; volume is set on it at every play (sanitized, see
  P8). `init`, `reloadSounds`, and `unload` clear the Howl cache (tests).
  Base counterexamples with plain-object records: playing a loaded sound
  named `toString` returned `Object.prototype.toString` from the cache and
  crashed on `.volume`; playing an _unloaded_ `toString` or `constructor`
  was treated as found because the inherited member is truthy. Caches are
  now null-prototype and the loaded lookup uses `Object.hasOwn`. `init`
  now also disposes previous Howls (test): re-running `init` with a changed
  sound set previously kept playing the first set's decoded audio from
  cache indefinitely, because only `reloadSounds` disposed.
- P3 (PROVED, was VIOLATED). Random playback only ever plays a sound that is
  loaded. Selections pointing at deleted files are filtered out before the
  pick. Base counterexample: `tickSounds: ['gone', 'lorem']` with
  `Math.random() = 0` picked `gone` and played nothing despite `lorem`
  being loaded. Deterministic tests stub `Math.random` at 0 and 0.999.
  If no selection is loaded, the existing empty-random path runs (Notice
  plus silence) instead of an error per attempt.
- P4 (PROVED). Random index mapping: stubbed `Math.random` values
  `(i + 0.5) / n` select exactly `sounds[i]`, `0` selects the first, and
  values approaching 1 select the last. Relies on the platform guarantee
  `Math.random() in [0, 1)` (external). Uniformity over distinct sounds
  additionally relies on T1/T6 keeping lists duplicate-free.
- P5 (CHARACTERIZED, deliberately not fixed). Single-sound mode has no
  invariant that the selected name is loaded. Counterexample: select a
  sound, delete its file, reload. Result is bounded and safe: one
  `console.error` per attempt, no crash, no wrong sound, and the settings
  dropdown may display a value outside its options (rendering is Obsidian's,
  external). The stale selection is kept on purpose: if the file returns,
  the user's choice works again, whereas pruning on reload would silently
  rewrite their settings. Random mode needed the P3 filter because there a
  stale entry actively displaces a valid pick on most attempts.
- P6 (BOUNDARY, documented). A sound used for both tick and untick shares
  one `Howl`. Volume is set on it immediately before every `play()`, so
  each start uses its direction's volume. A still-playing long sound can
  be re-volumed mid-play by the opposite direction, because Howler volume
  is per-`Howl` (external).
- P7 (PROVED by existing tests). Disabled directions never reach playback,
  and empty random selections warn once per attempt via `getRandomSound`
  returning null.
- P8 (PROVED, was VIOLATED). `unload` is terminal until the next
  `init`/`reloadSounds`: it clears the loaded record, so `getSounds()` is
  empty and both playback gates stay shut (test). Base code disposed only
  the Howl cache, after which `playSound` passed the empty-check gate
  against the still-loaded record and recreated a Howl. Related guards
  (tests): the direction wrapper returns silently when no sounds are
  loaded, so random mode before `init` or with every file deleted no
  longer pops a Notice per attempt; and
  `playSound` sanitizes its volume argument (finite clamp to `[0, 1]`,
  fallback `1`), so `2`, `-1`, and `NaN` never reach Howler (base code
  cached `NaN` and re-set it on every play because `NaN !== NaN`).
  Residual external quirk: Howler treats a sole numeric argument to
  `volume()` as a sound ID when that ID exists in the Howl's pool, so
  raising the session's first-played sound to exactly `1.0` after it has
  played at a lower volume does not take effect (verified in the bundled
  Howler source). Creation-time setting is unaffected because the pool is
  still empty. No shipped-code workaround is applied for this narrow case.

## Release files (`package.json`, `manifest.json`, `versions.json`, `version.mjs`, build)

- R1 (PROVED). `package.json` version equals `manifest.json` version.
  Package `name`/`author`/`description` also equal manifest `id`/`author`/
  `description` (test).
- R2 (PROVED, was VIOLATED). `versions.json[currentVersion]` equals
  `manifest.minAppVersion`. Base values disagreed: `versions.json` said
  `1.9.0 -> 1.14.4` while `manifest.json` and the README both require
  `1.15.1`, so Obsidian would have offered 1.9.0 to 1.14.4-1.15.0 users
  against the manifest's own floor. Fixed to `1.15.1`.
- R3 (PROVED). Every `versions.json` key and value is a plain `x.y.z`
  version, minimum-app-versions are non-decreasing in semver order, and the
  greatest key is the current version.
- R4 (PROVED). Every sample sound named in `src/settings.ts` exists under
  `assets/` in this repo, and their stems cover both default sounds
  (`Task_Completed`), so a fresh sample download makes the defaults
  playable. Both download URLs also returned HTTP 200 when checked.
  Reachability of the remote `main` branch is external to CI.
- R5 (PROVED in a scratch copy). `node version.mjs` prints the package
  version; `node version.mjs bump patch` rewrites package, manifest, and
  `versions.json` consistently, taking the new `versions.json` entry from
  `manifest.minAppVersion` (the mechanism that maintains R2 going forward).
  Argument tokens may appear in any order (`major bump` works; the parser
  no longer stops at the first release-type token). Before writing
  anything, the script now validates the package version and
  `manifest.minAppVersion` and exits nonzero with a clean message on
  either being invalid (all proved in a scratch copy: order swap bumps to
  `2.0.0`; invalid version and missing `minAppVersion` both exit 1 with
  `package.json` untouched). Base code crashed with a `TypeError` on an
  invalid version, and a missing `minAppVersion` silently dropped the new
  `versions.json` entry after already bumping package and manifest. Other
  base leniencies kept deliberately: unknown tokens are ignored, so
  `bump nonsense` still means patch, and re-bumping onto an existing
  `versions.json` key overwrites its entry.
- R6 (PROVED by building). The production bundle builds with 0 errors,
  keeps `obsidian` (and `electron`) external, and contains no `console.`
  calls because the production config drops them. Note the consequence:
  the `console.error` diagnostics mentioned in P5/L6 are development-only
  in shipped builds.
- R7 (PRE-EXISTING, out of scope). CI runs `bun install` (unpinned),
  `bun run lint`, and `bun test`. With the Biome version `bun x` fetches
  today, `bun run lint` already fails on the base tree over formatting
  drift in Markdown files (`README.md`, `CODE_OF_CONDUCT.md`,
  `CONTRIBUTING.md`, `.github/` templates) and two workflow files, plus a
  deprecated `biome.json` field.
  `bun x biome check main.ts src test __mocks__`, `tsc`, and `bun test`.
  Fixing toolchain drift belongs to a separate change.
- R8 (DOCUMENTED, deliberately not fixed here). The parallel release/
  toolchain audits found more invariant violations that belong with their
  own changes rather than this one: `release.yml` never checks the git tag
  against the manifest version; `version.yml` hardcodes `prerelease: false` while offering pre-release bump types; Bun and Biome versions are
  unpinned (`latest`, `bun x`) against each other and `test.yml` installs
  without `--frozen-lockfile` unlike the release workflows; the `obsidian`
  type package is `1.14.4` while the manifest floor is `1.15.1`; the
  README's GitHub install steps describe a release zip that the workflows
  do not produce (they publish loose `main.js` and `manifest.json`); and
  the esbuild externals list contains unused template entries
  (`@codemirror/*`, `@lezer/*`, Node builtins). Within this change,
  `__mocks__` was added to the tsconfig `include` so the test mock is
  typechecked (tsc clean).

## External assumptions (not provable from this repo)

- Obsidian renders `data-task` as the trimmed status character, checked iff
  non-empty (M1), updates `checkbox.checked` before observer callbacks run,
  invokes `register` callbacks on unload, and round-trips `loadData` /
  `saveData` JSON (rapid consecutive saves are coalesced by the plugin into
  one trailing write carrying the full current settings object).
- The vault adapter's `list` returns the assets folder's files and
  `readBinary` returns the full file bytes.
  `list` is trusted to return the folder's direct files; the loader does
  not recurse into subfolders or verify containment of returned paths.
- The loader trusts each file's extension for its MIME type and does not
  sniff content bytes. Listing holds only file paths; file bytes and their
  base64 expansion exist only for sounds that have been played, inside
  Howler's cache. `Object.hasOwn` (ES2022) is used without a
  polyfill, relying on Obsidian's Electron runtime being modern enough.
- Howler: `Howl.volume()` is per-instance and accepts `[0, 1]` values this
  plugin produces after T1; `unload()` releases the instance's audio.
- `Math.random()` returns values in `[0, 1)`.
- Electron's `shell.openPath` and `FileSystemAdapter.getBasePath()` behave
  as documented for opening the sounds folder on desktop.
