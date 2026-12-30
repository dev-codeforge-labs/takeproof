# Takeproof execution plan

Phases run in sequence, and each one leaves something usable. The first usable version is complete at the end of P3.

## Model matrix

| Tier | Use for |
|---|---|
| T1 | Anything where a mistake damages the target project, exposes a session or produces false evidence |
| T2 | Standard features against an existing contract |
| T3 | Configuration, documentation, translations and work that follows an existing pattern |

```yaml
model_matrix:
  T1:
    claude-code: claude-opus-5-6
    codex: gpt-6.3-astra
    gemini: gemini-3.1-pro-preview
  T2:
    claude-code: claude-sonnet-5-6
    codex: gpt-6.2-sol
    gemini: gemini-3.8-flash
  T3:
    claude-code: claude-haiku-5-5
    codex: gpt-6-luna
    gemini: gemini-3.5-flash-lite
```

T1 subtasks are reviewed by a second tool. The orchestrator runs one subtask at a time; `parallelizable_with` only shows independence.

## Common definition of done

It applies to every subtask, in addition to its own criteria:

- [ ] All tests listed in the subtask exist and pass.
- [ ] The full unit suite of the whole project passes.
- [ ] `npm run check` and the build pass.
- [ ] Acceptance criteria are met.
- [ ] New visible texts exist in the six languages (from P1.S2).
- [ ] `PROGRESS.md` is updated, and changes are left in the working tree. The agent never commits.

## Phase overview

| Phase | Name | Usable result |
|---|---|---|
| P0 | Foundation | Build and every test level run |
| P1 | Running tests | Any fixture project runs with capture, without being changed |
| P2 | Evidence | `generate` and `list` |
| P3 | Sessions | Evidence of applications that need sign-in. First usable version |
| P4 | Web interface | Everything above from the browser |
| P5 | Repair | Selector proposals with approval |
| P6 | Release | Verified versions, languages, documents and package |

---

## Phase P0 — Foundation

**Goal:** an empty application that builds, with every test level running.

**Exit criteria:** `npm run test:final` passes on a clean checkout on Windows and Ubuntu.

**Phase tests:** `fixture-projects.test.ts`, `smoke.spec.ts`.

```mermaid
graph TD
  P0.S1 --> P0.S2
  P0.S1 --> P0.S3
  P0.S2 --> P0.S3
```

#### P0.S1 — Workspace skeleton

```yaml
id: P0.S1
requirements: [NFR-3, NFR-11, NFR-12]
depends_on: []
tier: T2
effort: medium
```

**Goal:** create the packages of SPEC 5.1 with the versions of SPEC 11 and all the commands of `AGENTS.md`.

**Scope:** in: npm workspaces, TypeScript project references, ESLint, Prettier, Vitest projects `unit` and `integration`, Angular application with an empty page, `takeproof --version` and `--help`, `scripts/run-parallel.mjs`. Out: any feature. **Files likely touched:** `package.json`, `tsconfig*.json`, `vitest.config.ts`, `eslint.config.js`, `packages/*/package.json`, `scripts/`.

**Implementation notes:** all packages are private. `test:unit` runs the root packages and `ui` at the same time through `run-parallel.mjs`, which prints each output in full and fails if one fails. Integration uses at most 4 workers. `test:phase` builds and then runs integration and E2E. `test:final` runs `check`, a clean build and every level. Until P0.S2 and P0.S3 add tests, a level without files passes. Record the lock file.

**Tests:**
- Unit: `architecture.test.ts` › `packages respect the allowed dependencies` — enforces SPEC 5.1.
- Unit: `architecture.test.ts` › `a forbidden dependency is detected` — on a sample tree.
- Unit: `architecture.test.ts` › `no AI library and no telemetry` — over the lock file.
- Unit: `architecture.test.ts` › `no process is started through a shell` — rejects `exec`, `execSync` and `shell: true`.
- Unit: `architecture.test.ts` › `clock and randomness are injected` — direct use only in the listed files.
- Unit: `main.test.ts` › `prints the version` and `rejects an unknown command with code 2`.
- Unit: `run-parallel.test.ts` › `fails when one command fails and shows both outputs`.
- Unit (UI): `app.spec.ts` › `renders the title`.

**Acceptance criteria:**
- [ ] Every command of `AGENTS.md` exists and ends with code 0.
- [ ] `node packages/cli/dist/main.js --version` prints the version.

#### P0.S2 — Demo application and fixture projects

```yaml
id: P0.S2
requirements: [FR-1, NFR-2]
depends_on: [P0.S1]
tier: T2
effort: high
```

**Goal:** a small web application and several Playwright projects that reproduce the cases Takeproof must handle.

**Scope:** in: a demo application on `node:http` with a list, a form, a dialog, a login that can keep its token in a cookie, `localStorage` or `sessionStorage`, and a switch that renames, duplicates, hides, disables, covers or removes a button; projects `basic-esm`, `basic-cjs`, `multi-project`, `mobile`, `login-setup`, `workspace` (hoisted dependencies), `page-object`, `outcomes`; test helpers. **Files likely touched:** `tests/fixtures/`, `tests/support/`.

**Implementation notes:** fixture tests are called `*.pw.ts` (SPEC 12). `outcomes` has tests that pass, fail, are skipped, pass on the second attempt, are expected to fail, have no assertion, create their own context, attach images, and write a PNG to `outputPath`. The helper `useFixture(name)` copies a project to a temporary folder, links the repository's Playwright and starts the application on a free port. The helper `expectUntouched(folder)` compares hashes. Buttons in forms must not reload the page by accident.

**Tests:**
- Integration: `fixture-projects.test.ts` › `every project behaves as documented with plain Playwright` — statuses of every test against a table.
- Integration: `fixture-projects.test.ts` › `the switch produces each button state`.
- Integration: `fixture-projects.test.ts` › `expectUntouched detects an added, changed and removed file`.
- Integration: `fixture-projects.test.ts` › `each login keeps its token where it says`.

**Acceptance criteria:**
- [ ] Two fixtures can run at the same time without sharing ports or folders.
- [ ] No fixture needs the Internet.

#### P0.S3 — E2E harness and continuous integration

```yaml
id: P0.S3
requirements: [NFR-1]
depends_on: [P0.S1, P0.S2]
tier: T3
effort: medium
```

**Goal:** run the built command and web page in a browser, and run every level on Windows and Ubuntu.

**Scope:** in: `playwright.config.ts` for `tests/e2e`, helper that starts the built command, `.github/workflows/ci.yml`. Out: publishing. **Files likely touched:** `tests/e2e/`, `.github/`.

**Implementation notes:** the workflow has read-only permissions and no secrets. Split unit, integration and E2E into parallel jobs. Pin actions by commit.

**Tests:**
- E2E: `smoke.spec.ts` › `the built page loads without console errors`.
- E2E: `smoke.spec.ts` › `the built command prints its help`.

**Acceptance criteria:**
- [ ] `npm run test:phase` runs integration and E2E tests.
- [ ] The workflow file is valid YAML and covers both systems.

---

## Phase P1 — Running tests

**Goal:** run the tests of any fixture project with capture and obtain a reliable manifest.

**Exit criteria:** every fixture project runs through `core`, its files do not change, and the manifest matches its documented results.

**Phase tests:** `config-matrix.test.ts`, `capture.test.ts`, `reporter.test.ts`, `cancel.test.ts`.

```mermaid
graph TD
  P1.S1 --> P1.S2
  P1.S1 --> P1.S3
  P1.S1 --> P1.S4
  P1.S3 --> P1.S5
  P1.S4 --> P1.S5
```

#### P1.S1 — Contracts

```yaml
id: P1.S1
requirements: [FR-9, FR-12, NFR-10]
depends_on: [P0.S2]
tier: T1
effort: high
```

**Goal:** fix the types that the other packages share.

**Scope:** in: run options, manifest, progress events, `evidence.json`, diagnosis, session information, settings, error codes with parameters, exit codes, JSON schemas with validation, settings loading. Out: any use of them. **Files likely touched:** `packages/contracts/src/`, `packages/core/src/settings/`.

**Implementation notes:** follow SPEC 5.3, 6, 7 and 10. Every stored document has a `schemaVersion`. An unknown version is an error. Session information has no field that could hold session content. `outcome` separates `passed`, `passed-on-retry`, `failed`, `expected-failure` and `skipped`; only the first two are publishable evidence.

**Tests:**
- Unit: `schemas.test.ts` › `accepts valid samples and rejects each invalid field`.
- Unit: `schemas.test.ts` › `rejects an unknown schema version`.
- Unit: `outcome.test.ts` › `only passed and passed-on-retry are publishable`.
- Unit: `settings.test.ts` › `command options win over the settings file`.
- Unit: `settings.test.ts` › `an invalid setting names the field and the file`.
- Unit: `errors.test.ts` › `every error code has an exit code`.

**Acceptance criteria:**
- [ ] The types of SPEC 10.1 errors and SPEC 5.3 manifest exist in one place only.

#### P1.S2 — Languages

```yaml
id: P1.S2
requirements: [FR-24, NFR-9]
depends_on: [P1.S1]
parallelizable_with: [P1.S3, P1.S4]
tier: T2
effort: medium
```

**Goal:** a translator shared by the command line, server, summary and web interface, with six catalogues.

**Scope:** in: `packages/i18n/locales/{en,es,fr,de,it,pt}.json`, translator with named parameters, language detection, dates, numbers and sizes with `Intl`, catalogue check in `npm run check`. Out: Transloco (P4.S4). **Files likely touched:** `packages/i18n/`.

**Implementation notes:** English is the reference. Write sentences that need no plural forms, such as "Tests: 3". `pt-BR` and similar variants use their base language. Values are never interpreted as templates or HTML. Every error code of P1.S1 has a message that says what to do.

**Tests:**
- Unit: `catalogues.test.ts` › `the six catalogues have the same keys and parameters`.
- Unit: `catalogues.test.ts` › `a missing key, an unused key and a different parameter are detected` — on samples.
- Unit: `catalogues.test.ts` › `every error and diagnosis code has a message`.
- Unit: `translator.test.ts` › `chooses the language in the order of FR-24`.
- Unit: `translator.test.ts` › `a parameter that looks like a template stays as text`.

**Acceptance criteria:**
- [ ] Removing one key from one language makes `npm run check` fail.

#### P1.S3 — Project discovery

```yaml
id: P1.S3
requirements: [FR-1, NFR-4]
depends_on: [P1.S1]
parallelizable_with: [P1.S2, P1.S4]
tier: T2
effort: medium
```

**Goal:** find the configuration and the Playwright of a target project, and know what its version supports.

**Scope:** in: upward search, `--config`, resolution of `@playwright/test`, `cli.js` and `playwright-core`, capability table. Out: running. **Files likely touched:** `packages/core/src/discovery/`.

**Implementation notes:** resolve with `createRequire` from the configuration folder. Stop at the first folder with a configuration. Find in the official Playwright release notes the version that introduced `video.fps` and `locator.normalize()`, and write both with their source in the table.

**Tests:**
- Unit: `discovery.test.ts` › `finds each allowed extension` and `the nearest configuration wins`.
- Unit: `discovery.test.ts` › `explains a missing configuration, dependency and unsupported version`.
- Unit: `capabilities.test.ts` › `1.49 is rejected, 1.50 has the basic set and 1.66.1 has everything`.
- Integration: `discovery-projects.test.ts` › `resolves hoisted dependencies in a workspace`.

**Acceptance criteria:**
- [ ] No code path imports Playwright from Takeproof's own dependencies.

#### P1.S4 — Bridge configuration

```yaml
id: P1.S4
requirements: [FR-2, FR-3, FR-17, NFR-4]
depends_on: [P1.S1]
parallelizable_with: [P1.S2, P1.S3]
tier: T1
effort: high
```

**Goal:** turn any original configuration into the capture configuration of SPEC 5.2.

**Scope:** in: pure function of the bridge, temporary file writer and cleaner, bundle. Out: starting Playwright, reporter, probe. **Files likely touched:** `packages/bridge/src/config.ts`, `packages/core/src/run/temp-config.ts`.

**Implementation notes:** write the tests first, one per row of the table in SPEC 5.2. Accept `export default`, `module.exports` and nested `default`. Never change the original object. A project is a login project if another one names it in `dependencies` or `teardown`. Mobile means `isMobile` in the final `use`. Remove leftovers only with the marker and a process id that no longer exists.

**Tests:**
- Unit: `bridge-config.test.ts` › `applies each row of the table in general and in every project`.
- Unit: `bridge-config.test.ts` › `keeps web server, global setup, retries, grep and dependencies`.
- Unit: `bridge-config.test.ts` › `merges launch options`.
- Unit: `bridge-config.test.ts` › `mobile projects keep their viewport and the video uses it`.
- Unit: `bridge-config.test.ts` › `login projects have no video or screenshot`.
- Unit: `bridge-config.test.ts` › `leaves out options the version lacks`.
- Unit: `bridge-config.test.ts` › `does not change the original object`.
- Unit: `temp-config.test.ts` › `keeps files without the marker or of a live process`.

**Acceptance criteria:**
- [ ] The bundle has no `require` of a package outside Node.js.

#### P1.S5 — Runner and reporter

```yaml
id: P1.S5
requirements: [FR-2, FR-3, FR-4, FR-9, FR-11, NFR-2, NFR-3]
depends_on: [P1.S3, P1.S4]
tier: T1
effort: high
```

**Goal:** run or list the selected tests and obtain the manifest and live progress.

**Scope:** in: reporter, process start, selection, events, cancelling, working folder. Out: publishing and commands. **Files likely touched:** `packages/bridge/src/reporter.ts`, `packages/core/src/run/`.

**Implementation notes:** SPEC 5.2 and 5.3. Never put a Windows path in a Playwright argument without escaping it, because arguments are regular expressions. Pass individually selected tests as identifiers in the options file and filter them in the bridge, so that there is no command length limit. Cancelling ends only the process tree that was started. If Playwright ends without a complete manifest, that is an error and nothing is considered passed. A failure of the web server or global setup gives a clear error with the last lines of output.

**Tests:**
- Unit: `selection.test.ts` › `filters by folder, text, ticket, project and identifiers without widening the original filters`.
- Integration: `config-matrix.test.ts` › `every fixture project runs and stays untouched`.
- Integration: `config-matrix.test.ts` › `missing snapshots are not written`.
- Integration: `capture.test.ts` › `video and final screenshot exist for each test with a page, at the expected size`.
- Integration: `reporter.test.ts` › `the manifest of "outcomes" matches its documented results`.
- Integration: `reporter.test.ts` › `a run that dies halfway gives an error and no manifest`.
- Integration: `login-projects.test.ts` › `the login project produces no image or video`.
- Integration: `cancel.test.ts` › `ends the process tree, removes the temporary file and leaves other processes alone`.
- Integration: `hostile-paths.test.ts` › `works with spaces, accents, parentheses and long paths`.

**Acceptance criteria:**
- [ ] After success, failure and cancellation, the fixture folder is identical to the original.

---

## Phase P2 — Evidence

**Goal:** `takeproof generate` and `takeproof list`.

**Exit criteria:** one command on `outcomes` produces the folder of SPEC 6, with MP4 videos, correct results and a summary in each language.

**Phase tests:** `ffmpeg.test.ts`, `publish.test.ts`, `diagnosis-real.test.ts`, `cli-generate.test.ts`, `summary.spec.ts`.

```mermaid
graph TD
  P2.S1 --> P2.S5
  P2.S2 --> P2.S4
  P2.S3 --> P2.S4
  P2.S4 --> P2.S5
```

#### P2.S1 — Video compression

```yaml
id: P2.S1
requirements: [FR-6, NFR-7]
depends_on: [P1.S5]
parallelizable_with: [P2.S2, P2.S3]
tier: T2
effort: medium
```

**Goal:** convert WebM to small MP4 files.

**Scope:** in: `ffmpeg` search, H.264 check, conversion, `--max-size`, limited concurrency, WebM fallback. **Files likely touched:** `packages/core/src/video/`.

**Implementation notes:** `ffmpeg-static` is optional and its absence is normal. Check the encoder list once per run. Convert to a temporary name. Even dimensions are required by `yuv420p`, so round down mobile sizes. A failed conversion delivers WebM with a warning and never loses the video.

**Tests:**
- Unit: `video-plan.test.ts` › `searches in the order of FR-6` and `ignores the ffmpeg of Playwright`.
- Unit: `video-plan.test.ts` › `raises CRF to 34 and 38 and keeps the smallest result`.
- Unit: `video-plan.test.ts` › `never exceeds the concurrency of NFR-7`.
- Integration: `ffmpeg.test.ts` › `the result is H.264, yuv420p and 12 frames per second`.
- Integration: `ffmpeg.test.ts` › `without ffmpeg, or with a damaged video, delivers WebM and warns`.

**Acceptance criteria:**
- [ ] The integration tests use real `ffmpeg`, and fail with a clear message if it is missing.

#### P2.S2 — Tickets, names and publishing

```yaml
id: P2.S2
requirements: [FR-5, FR-7, FR-9, NFR-2, NFR-7]
depends_on: [P1.S5]
parallelizable_with: [P2.S1, P2.S3]
tier: T1
effort: high
```

**Goal:** publish evidence following SPEC 6 without ever damaging something else.

**Scope:** in: ticket detection, names, image order, exchange, `_failed`, `_previous`, `evidence.json`. **Files likely touched:** `packages/core/src/publish/`.

**Implementation notes:** write the tests first. A folder without `evidence.json` belongs to someone else: do not touch it, choose the name with the hash and warn. Refuse a delivery folder that is the project, contains it, or is a drive root. Do not follow links when replacing. If a file is open and cannot be renamed on Windows, keep the old evidence and report it.

**Tests:**
- Unit: `ticket.test.ts` › `tags win over the title, several tickets, custom pattern and none`.
- Unit: `naming.test.ts` › `accents, reserved names, length, trailing dots and collisions`.
- Unit: `naming.test.ts` › `names do not depend on the order of the tests`.
- Integration: `publish.test.ts` › `replaces only the tests that were run`.
- Integration: `publish.test.ts` › `never changes a folder without the marker`.
- Integration: `publish.test.ts` › `an interruption at each step leaves the old or the new evidence, never a mixture`.
- Integration: `publish.test.ts` › `a test that now fails moves its evidence to _previous`.
- Integration: `publish.test.ts` › `collects attached images and PNG files of the output folder without duplicates`.
- Integration: `publish.test.ts` › `refuses dangerous delivery folders`.
- Integration: `publish-performance.test.ts` › `publishes 100 tests in less than 5 seconds`.

**Acceptance criteria:**
- [ ] No failed test can appear outside `_failed`, proven over every outcome of P1.S1.

#### P2.S3 — Diagnosis

```yaml
id: P2.S3
requirements: [FR-10]
depends_on: [P1.S5]
parallelizable_with: [P2.S1, P2.S2]
tier: T2
effort: high
```

**Goal:** classify failures following SPEC 7.

**Scope:** in: classifier, explanation and next step in six languages. `session` is detected from P3.S3, so accept its data as optional input now. **Files likely touched:** `packages/core/src/diagnosis/`.

**Implementation notes:** Playwright changes its messages between versions. Collect real messages from the fixtures with the minimum version and with 1.66.1, and keep them as samples. Put all patterns in one file. When in doubt, return `unknown`.

**Tests:**
- Unit: `diagnosis.test.ts` › `each code from its samples in both versions`.
- Unit: `diagnosis.test.ts` › `the most specific code wins`.
- Unit: `diagnosis.test.ts` › `page text that imitates an error message does not change the code`.
- Unit: `diagnosis.test.ts` › `an unrecognised message is unknown and keeps the original`.
- Integration: `diagnosis-real.test.ts` › `each state of the demo button gives its code, file and line`.

**Acceptance criteria:**
- [ ] Every code except `session` has at least one real sample.

#### P2.S4 — Evidence summary

```yaml
id: P2.S4
requirements: [FR-8, FR-9, FR-24, NFR-8, NFR-11]
depends_on: [P2.S2, P2.S3]
tier: T2
effort: medium
```

**Goal:** `summary.html` for each ticket.

**Scope:** in: template, styles, print layout, six languages. **Files likely touched:** `packages/core/src/summary/`.

**Implementation notes:** no script. Escape everything that comes from tests. Show the warnings of FR-9 next to the result, not at the end. Rebuild it from the `evidence.json` files of the ticket, so that it is right after a partial run. List `_failed` tests as failed, with the diagnosis. Never include absolute paths, user names or session names.

**Tests:**
- Unit: `summary.test.ts` › `golden file in each language`.
- Unit: `summary.test.ts` › `escapes titles, errors and file names`.
- Unit: `summary.test.ts` › `contains no absolute path and no external address`.
- E2E: `summary.spec.ts` › `opens from disk, plays the video and makes no external request`.
- E2E: `summary.spec.ts` › `has no accessibility violations`.

**Acceptance criteria:**
- [ ] Two runs with the same data and clock give identical files.

#### P2.S5 — Commands `generate` and `list`

```yaml
id: P2.S5
requirements: [FR-4, FR-11, FR-12, NFR-10]
depends_on: [P2.S1, P2.S4]
tier: T2
effort: medium
```

**Goal:** connect everything in the command line.

**Scope:** in: both commands, options of SPEC 10, progress, final result, `--json`, exit codes, Ctrl+C. **Files likely touched:** `packages/cli/src/`, `packages/core/src/generate.ts`.

**Implementation notes:** `core` has one function `generate(options, events)` that the server will reuse. `--json` writes only JSON to standard output; everything else goes to standard error. If publishing fails after the run, say where the working folder is and keep it.

**Tests:**
- Integration: `cli-generate.test.ts` › `"outcomes" produces exactly the expected tree and code 1`.
- Integration: `cli-generate.test.ts` › `a ticket whose tests pass gives code 0`.
- Integration: `cli-generate.test.ts` › `JSON output matches its golden file`.
- Integration: `cli-generate.test.ts` › `no matching test, wrong folder and bad option give code 2 with advice`.
- Integration: `cli-generate.test.ts` › `each language changes the console text and not the JSON`.
- Integration: `cli-list.test.ts` › `lists without running a test or starting a browser`.
- E2E: `generate.spec.ts` › `the built command creates evidence with one line`.

**Acceptance criteria:**
- [ ] The command of SPEC 10 with only `--tests` and `--output` works on `basic-esm` and `basic-cjs`.

---

## Phase P3 — Sessions

**Goal:** evidence of applications that need sign-in, without passwords.

**Exit criteria:** the demo application works with its token in a cookie, `localStorage` and `sessionStorage`, and no log or evidence contains the token.

**Phase tests:** `session-login.test.ts`, `session-restore.test.ts`, `cli-session.test.ts`, `session-secrecy.test.ts`.

```mermaid
graph TD
  P3.S1 --> P3.S2
  P3.S2 --> P3.S3
  P3.S3 --> P3.S4
```

#### P3.S1 — Session store

```yaml
id: P3.S1
requirements: [FR-15, NFR-6]
depends_on: [P2.S5]
tier: T1
effort: medium
```

**Goal:** keep sessions so that only the current user can read them.

**Scope:** in: save, list, delete, expiry, permissions. **Files likely touched:** `packages/core/src/session/store.ts`.

**Implementation notes:** information and content are separate files, and the functions that list never open the content. File names come from a hash, never from the session name. On Linux use modes 700 and 600. On Windows remove inherited permissions and allow only the current user, with `icacls` and an argument list. If permissions cannot be set, save nothing. Delete expired sessions at every start. Refuse a location inside the target project.

**Tests:**
- Unit: `session-store.test.ts` › `listing never opens the content`.
- Unit: `session-store.test.ts` › `expired sessions are deleted and cannot be read`.
- Unit: `session-store.test.ts` › `a name with path characters stays inside the folder`.
- Unit: `session-store.test.ts` › `if permissions fail nothing remains on disk`.
- Integration: `session-permissions.test.ts` › `only the current user has access` — reads the real permissions on each system.

**Acceptance criteria:**
- [ ] No type outside the store contains session content.

#### P3.S2 — Login window

```yaml
id: P3.S2
requirements: [FR-13, FR-14]
depends_on: [P3.S1]
tier: T1
effort: high
```

**Goal:** open the browser, wait for the person and save the state.

**Scope:** in: helper process with the target project's Playwright, channel, confirm, cancel, capture of `sessionStorage`. **Files likely touched:** `packages/bridge/src/login.ts`, `packages/core/src/session/login.ts`.

**Implementation notes:** the helper sends the state to the parent through the process channel, never through a file or standard output. Use `indexedDB: true`. Read `sessionStorage` of every open page, by origin. Save the login address and the address at confirmation for the check of P3.S3. No screenshot, video or trace. Accept only `http` and `https`. Do not look at what the person types.

**Tests:**
- Integration: `session-login.test.ts` › `saves the token of each storage type` — the test plays the person through an injected driver, without a visible window.
- Integration: `session-login.test.ts` › `closing the window or cancelling saves nothing and leaves no process`.
- Integration: `session-login.test.ts` › `a missing browser or channel explains how to install it`.
- Unit: `login-messages.test.ts` › `state never reaches events, errors or verbose output`.

**Acceptance criteria:**
- [ ] The driver for tests cannot be reached from any command option or environment variable.

#### P3.S3 — Running with a session

```yaml
id: P3.S3
requirements: [FR-10, FR-14, FR-16, FR-17]
depends_on: [P3.S2]
tier: T1
effort: high
```

**Goal:** start tests already signed in and notice when the session is no longer valid.

**Scope:** in: check, `storageState`, `sessionStorage` restore, dependencies off, `session` diagnosis. **Files likely touched:** `packages/bridge/src/session.ts`, `packages/core/src/session/`.

**Implementation notes:** the check opens the confirmation address without a window. It is valid if the final address has the same origin and path and is not the login address. Restore `sessionStorage` with an init script that writes only on its own origin and only when empty, so that a sign-out inside the test is respected. The content reaches the worker through a private file with the same protection, deleted after the run. Use Playwright's `--no-deps`. A test that sets its own `storageState` keeps it.

**Tests:**
- Integration: `session-restore.test.ts` › `each storage type starts signed in`.
- Integration: `session-restore.test.ts` › `sessionStorage is not written on another origin or after signing out`.
- Integration: `session-restore.test.ts` › `without sessionStorage nothing is wrapped`.
- Integration: `session-check.test.ts` › `an expired session gives code 2 before running a test`.
- Integration: `session-check.test.ts` › `a different origin is refused`.
- Integration: `login-projects.test.ts` › `with a session the login project does not run`.
- Integration: `session-check.test.ts` › `a session lost halfway is diagnosed as session`.

**Acceptance criteria:**
- [ ] The private file does not exist after success, failure or cancellation.

#### P3.S4 — Session commands

```yaml
id: P3.S4
requirements: [FR-13, FR-15, FR-16]
depends_on: [P3.S3]
tier: T2
effort: medium
```

**Goal:** the `session` commands and `generate --session`.

**Scope:** in: commands, messages, first user guide in `README.md`. **Files likely touched:** `packages/cli/src/session.ts`, `README.md`.

**Implementation notes:** the guide explains, in English, evidence, sessions, limits of FR-3 and FR-9, and that whoever has a session file can act as that person until it expires.

**Tests:**
- Integration: `cli-session.test.ts` › `login, list, check, use and delete`.
- Integration: `cli-session.test.ts` › `login without an interactive terminal gives code 2`.
- Integration: `session-secrecy.test.ts` › `a known token appears in no output, manifest, evidence or temporary file` — with `--verbose` and with a failing test.

**Acceptance criteria:**
- [ ] `session list` shows name, project, origin, creation and expiry, and nothing else.

---

## Phase P4 — Web interface

**Goal:** everything so far, from the browser.

**Exit criteria:** a person can choose a project, sign in, run a ticket, view its evidence and download it without the terminal, in any of the six languages.

**Phase tests:** `server-security.test.ts`, `runs-api.test.ts`, `evidence-api.test.ts` and all of `tests/e2e`.

```mermaid
graph TD
  P4.S1 --> P4.S2
  P4.S1 --> P4.S3
  P4.S1 --> P4.S4
  P4.S2 --> P4.S6
  P4.S3 --> P4.S5
  P4.S4 --> P4.S5
  P4.S5 --> P4.S6
  P4.S6 --> P4.S7
  P4.S5 --> P4.S8
```

#### P4.S1 — Secure server

```yaml
id: P4.S1
requirements: [FR-18, NFR-5]
depends_on: [P3.S4]
tier: T1
effort: high
```

**Goal:** a local server that only the person who started it can use.

**Scope:** in: `takeproof web`, all of SPEC 9 that does not depend on evidence, static files, error format. **Files likely touched:** `packages/server/src/`, `packages/cli/src/web.ts`.

**Implementation notes:** write the security tests first. Apply the checks to every route by default, so that a new route is protected without doing anything; only the static files and `POST /api/auth` are listed as exceptions. Compare the token in constant time. Do not log the address with the token.

**Tests:**
- Integration: `server-security.test.ts` › `rejects a different host, a missing cookie, another origin and another content type`.
- Integration: `server-security.test.ts` › `every registered route is protected` — goes through the route table.
- Integration: `server-security.test.ts` › `a token works once`.
- Integration: `server-security.test.ts` › `is not reachable through another network address of the computer`.
- Integration: `server-security.test.ts` › `sends the security headers and no CORS headers`.
- Integration: `server-start.test.ts` › `custom port, port 0, port in use and invalid port`.

**Acceptance criteria:**
- [ ] There is no option, setting or variable for the listening address.

#### P4.S2 — Runs and events

```yaml
id: P4.S2
requirements: [FR-11, FR-20]
depends_on: [P4.S1]
parallelizable_with: [P4.S3, P4.S4]
tier: T2
effort: high
```

**Goal:** list, start, follow and cancel runs through the API.

**Scope:** in: `/api/tests`, `/api/runs`, `/api/events`, `/api/state`. **Files likely touched:** `packages/server/src/runs/`.

**Implementation notes:** reuse `generate` of `core`. Keep the last 1000 events for reconnection; if the client is further behind, send the full state. Closing the server cancels the run and waits for the cleaning.

**Tests:**
- Integration: `runs-api.test.ts` › `a run reports its progress and result`.
- Integration: `runs-api.test.ts` › `a second run gets 409`.
- Integration: `runs-api.test.ts` › `reconnecting misses and repeats no event`.
- Integration: `runs-api.test.ts` › `cancelling and closing the server leave no process or temporary file`.

**Acceptance criteria:**
- [ ] The API and the command line give the same result for the same options, compared by a test.

#### P4.S3 — Project, session, evidence and settings API

```yaml
id: P4.S3
requirements: [FR-19, FR-21, FR-22, FR-23, NFR-5]
depends_on: [P4.S1]
parallelizable_with: [P4.S2, P4.S4]
tier: T1
effort: medium
```

**Goal:** the remaining routes of SPEC 10.1, except repair.

**Scope:** in: folders, projects, sessions, evidence, ZIP, failures, settings. **Files likely touched:** `packages/server/src/`.

**Implementation notes:** files are requested by ticket, test and file name taken from `evidence.json`, never by free path. Support byte ranges, needed to move through a video. The ZIP is streamed and excludes `_failed` and `_previous`. A login that nobody confirms ends after 15 minutes.

**Tests:**
- Integration: `evidence-api.test.ts` › `serves images and byte ranges of videos`.
- Integration: `evidence-api.test.ts` › `refuses paths outside, links that leave the folder and unregistered folders`.
- Integration: `evidence-api.test.ts` › `the ZIP contains only passed evidence and the summary`.
- Integration: `folders-api.test.ts` › `returns folder names and never files or content`.
- Integration: `sessions-api.test.ts` › `login, confirm, cancel, expiry and no secret in any response`.
- Integration: `settings-api.test.ts` › `validates and saves`.

**Acceptance criteria:**
- [ ] A test with a known token finds it in no response of the server.

#### P4.S4 — Interface shell and languages

```yaml
id: P4.S4
requirements: [FR-24, NFR-8, NFR-9]
depends_on: [P4.S1]
parallelizable_with: [P4.S2, P4.S3]
tier: T2
effort: medium
```

**Goal:** navigation, access, live connection, language and visual base.

**Scope:** in: layout with the sections Project, Session, Tests, Run, Evidence, Failures and Settings; API client; event service; Transloco with the catalogues of `packages/i18n`; light and dark themes; shared components for states, messages and confirmation. **Files likely touched:** `packages/ui/src/app/`.

**Implementation notes:** standalone components and signals. Fonts and icons are local. Texts in German and French are longer: no fixed widths. Set the `lang` attribute. Show clearly when the server has stopped.

**Tests:**
- Unit (UI): `language.service.spec.ts` › `changes without reloading and remembers the choice`.
- Unit (UI): `events.service.spec.ts` › `reconnects and recovers the state`.
- Unit (UI): `api.client.spec.ts` › `translates error codes`.
- E2E: `languages.spec.ts` › `each language shows every section without missing keys or cut text`.
- E2E: `accessibility.spec.ts` › `every section has no violations in both themes and works with the keyboard`.

**Acceptance criteria:**
- [ ] The page makes no request outside `127.0.0.1`.

#### P4.S5 — Project and session screens

```yaml
id: P4.S5
requirements: [FR-13, FR-15, FR-19]
depends_on: [P4.S3, P4.S4]
tier: T2
effort: medium
```

**Goal:** choose folders and manage sessions.

**Scope:** in: folder browser, recent projects, session list, login steps, check and delete. **Files likely touched:** `packages/ui/src/app/project/`, `packages/ui/src/app/session/`.

**Implementation notes:** say that the password is typed only in the application's own window and is not stored. Show when each session expires. Deleting asks for confirmation.

**Tests:**
- Unit (UI): `folder-browser.spec.ts` › `navigates, goes up and accepts a typed path`.
- E2E: `project.spec.ts` › `selects a project and finds it again among the recent ones`.
- E2E: `project.spec.ts` › `a folder without a configuration explains what is missing`.
- E2E: `session.spec.ts` › `signs in, confirms, checks and deletes`.

**Acceptance criteria:**
- [ ] No field of the interface asks for a user name or password.

#### P4.S6 — Tests and run screens

```yaml
id: P4.S6
requirements: [FR-11, FR-20]
depends_on: [P4.S2, P4.S5]
tier: T2
effort: medium
```

**Goal:** select tests, run them and follow them.

**Scope:** in: list with search and filters, selection, options, live progress, log, cancel. **Files likely touched:** `packages/ui/src/app/tests/`, `packages/ui/src/app/run/`.

**Implementation notes:** the list must stay fluid with 2000 tests. The selection survives a change of filter, and the number of selected hidden tests is visible. Before running, show the address of the application and a reminder that tests can change data.

**Tests:**
- Unit (UI): `test-list.spec.ts` › `combines filters and keeps the selection`.
- Unit (UI): `run-progress.spec.ts` › `represents each outcome with text and not only colour`.
- E2E: `run.spec.ts` › `runs a ticket and shows its result`.
- E2E: `run.spec.ts` › `reloading halfway recovers the run`.
- E2E: `run.spec.ts` › `cancelling publishes nothing`.

**Acceptance criteria:**
- [ ] The tests that run are exactly the selected ones, checked against the manifest.

#### P4.S7 — Evidence and failures screens

```yaml
id: P4.S7
requirements: [FR-21, FR-22]
depends_on: [P4.S6]
tier: T2
effort: medium
```

**Goal:** review evidence and understand failures.

**Scope:** in: ticket list, gallery, player, sizes, ZIP, failure detail. **Files likely touched:** `packages/ui/src/app/evidence/`, `packages/ui/src/app/failures/`.

**Implementation notes:** failed and previous evidence never appear mixed with valid evidence. Show the warnings of FR-9 on the card. Original messages are text.

**Tests:**
- Unit (UI): `gallery.spec.ts` › `order, keyboard and alternative text`.
- E2E: `evidence.spec.ts` › `views images, plays a video and downloads the ZIP`.
- E2E: `failures.spec.ts` › `shows cause, line, advice and screenshot`.
- E2E: `failures.spec.ts` › `a test title with HTML is shown as text`.

**Acceptance criteria:**
- [ ] The content of the downloaded ZIP matches the delivery folder without `_failed` and `_previous`.

#### P4.S8 — Settings screen

```yaml
id: P4.S8
requirements: [FR-12, FR-23, FR-24]
depends_on: [P4.S5]
parallelizable_with: [P4.S6]
tier: T3
effort: medium
```

**Goal:** edit the settings.

**Scope:** in: form, validation, default values, `ffmpeg` check. **Files likely touched:** `packages/ui/src/app/settings/`.

**Implementation notes:** follow the pattern of P4.S5. Explain each video option by its effect on size and sharpness.

**Tests:**
- Unit (UI): `settings-form.spec.ts` › `validates each field and restores default values`.
- E2E: `settings.spec.ts` › `saves, changes the language and warns that the port needs a restart`.

**Acceptance criteria:**
- [ ] A setting saved here applies to the command line.

---

## Phase P5 — Repair

**Goal:** propose, try and apply better selectors with human approval.

**Exit criteria:** on `page-object`, a renamed button is repaired in the Page Object, a removed button is reported as a possible real error, and nothing changes without approval.

**Phase tests:** `probe.test.ts`, `learn.test.ts`, `trial.test.ts`, `apply.test.ts`, `cli-repair.test.ts`, `repair.spec.ts`.

```mermaid
graph TD
  P5.S1 --> P5.S2
  P5.S2 --> P5.S3
  P5.S1 --> P5.S5
  P5.S3 --> P5.S4
  P5.S4 --> P5.S6
  P5.S5 --> P5.S6
  P5.S6 --> P5.S7
```

#### P5.S1 — Probe

```yaml
id: P5.S1
requirements: [FR-26, NFR-4]
depends_on: [P4.S7, P4.S8]
tier: T1
effort: high
```

**Goal:** know where a locator was created and what was on the page when it failed.

**Scope:** in: wrap of locator creation and actions, element description, output to the working folder. Out: comparison and changes. **Files likely touched:** `packages/bridge/src/probe/`.

**Implementation notes:** SPEC 5.2, 8.1 and decision D9. Wrap every method that creates a locator, on pages, frames and locators, and every action with a target. A chain counts from its first call. Take the creation position from the first stack frame inside the project and outside `node_modules`. Return the same error object. If a Playwright internal is not as expected, turn the probe off and say that repair is not available; never let the test behave differently.

**Tests:**
- Integration: `probe.test.ts` › `creation line in a test, a Page Object and a chain, in ESM and CommonJS`.
- Integration: `probe.test.ts` › `describes elements in frames and open shadow roots`.
- Integration: `probe.test.ts` › `never records field values or password elements`.
- Integration: `probe.test.ts` › `the results of every fixture are the same with and without the probe`.
- Unit: `probe-guard.test.ts` › `an unexpected Playwright turns the probe off`.

**Acceptance criteria:**
- [ ] A normal `generate` does not load the probe, proven by a test.

#### P5.S2 — Fingerprints

```yaml
id: P5.S2
requirements: [FR-25]
depends_on: [P5.S1]
parallelizable_with: [P5.S5]
tier: T2
effort: medium
```

**Goal:** remember the elements of the tests that pass.

**Scope:** in: `--learn`, storage by project, test, creation position and order, update. **Files likely touched:** `packages/core/src/repair/fingerprints.ts`, `packages/bridge/src/probe/`.

**Implementation notes:** describe the element just before the action. Save only when the whole test passes at the first attempt. The key includes the text of the selector, so that moving lines does not lose it. Add a check box to the run options of the interface.

**Tests:**
- Unit: `fingerprint.test.ts` › `survives a line change and is replaced when the selector changes`.
- Integration: `learn.test.ts` › `saves only tests that pass at the first attempt`.
- Integration: `learn.test.ts` › `contains no field value and is kept outside the project`.

**Acceptance criteria:**
- [ ] Without `--learn`, no fingerprint is written.

#### P5.S3 — Ranking

```yaml
id: P5.S3
requirements: [FR-26, FR-28]
depends_on: [P5.S2]
parallelizable_with: [P5.S5]
tier: T1
effort: high
```

**Goal:** order candidates with explainable points.

**Scope:** in: all of SPEC 8.2, reasons, word lists of SPEC 8.3, "no candidate" result. **Files likely touched:** `packages/core/src/repair/ranking.ts`.

**Implementation notes:** pure functions. Write the tests first, with scores calculated by hand from the weights. Each reason is a code with parameters. Getting the wrong element is worse than finding none.

**Tests:**
- Unit: `ranking.test.ts` › `scores calculated by hand`.
- Unit: `ranking.test.ts` › `limits of each confidence level, just above and just below`.
- Unit: `ranking.test.ts` › `without a fingerprint never reaches high`.
- Unit: `ranking.test.ts` › `a tie is never high or medium`.
- Unit: `ranking.test.ts` › `"Save" replaced by "Delete" is not a candidate for automatic trial` — in the six languages.
- Unit: `ranking.test.ts` › `a removed element gives no candidate when only different ones remain`.

**Acceptance criteria:**
- [ ] The result does not depend on the order of the elements.

#### P5.S4 — Trial in memory

```yaml
id: P5.S4
requirements: [FR-27, FR-28]
depends_on: [P5.S3]
tier: T1
effort: high
```

**Goal:** check a candidate without editing files, and create the proposal.

**Scope:** in: replacement of the locator at its creation position, 3 runs, proposal storage. **Files likely touched:** `packages/bridge/src/probe/trial.ts`, `packages/core/src/repair/proposal.ts`.

**Implementation notes:** replace the locator only in actions, never in assertions. If an assertion uses the same locator, the trial fails there and the proposal explains it. A locator that is only in an assertion gets no proposal. If the candidate stops being unique, the trial fails. Trials publish no evidence. A proposal contains the hash of the file, position, old and new expression, confidence, reasons, alternatives and affected tests.

**Tests:**
- Integration: `trial.test.ts` › `a renamed button passes 3 runs and the project stays untouched`.
- Integration: `trial.test.ts` › `the repaired action works but the test fails: no proposal`.
- Integration: `trial.test.ts` › `never replaces a locator inside an assertion`.
- Integration: `trial.test.ts` › `low confidence and risky names are not tried without permission`.
- Unit: `proposal.test.ts` › `warns when an assertion uses the same locator`.

**Acceptance criteria:**
- [ ] The delivery folder is identical before and after a trial.

#### P5.S5 — Safe editing

```yaml
id: P5.S5
requirements: [FR-28, FR-29]
depends_on: [P5.S1]
parallelizable_with: [P5.S2, P5.S3]
tier: T1
effort: high
```

**Goal:** change exactly one expression in a file, or refuse.

**Scope:** in: SPEC 8.4 except running tests: location, checks, diff, backup, writing and restoring. **Files likely touched:** `packages/core/src/repair/edit.ts`.

**Implementation notes:** write the tests first. Compare the syntax tree before and after: only the expected node may differ. Write strings with the quotes used in the file. Keep CRLF, BOM and the absence of a final line break.

**Tests:**
- Unit: `edit.test.ts` › `golden diffs for a test, a Page Object, a chain, JavaScript and TypeScript`.
- Unit: `edit.test.ts` › `refuses variables, templates, frames and other roots, with a reason`.
- Unit: `edit.test.ts` › `refuses an assertion`.
- Unit: `edit.test.ts` › `a name with quotes, line breaks or code is written as a literal`.
- Unit: `edit.test.ts` › `keeps line endings, BOM and format`.
- Integration: `edit-files.test.ts` › `refuses a changed file, a link that leaves the project and node_modules`.
- Integration: `edit-files.test.ts` › `restoring gives the original bytes`.

**Acceptance criteria:**
- [ ] No code path writes to the target project outside this module.

#### P5.S6 — Command `repair`

```yaml
id: P5.S6
requirements: [FR-26, FR-27, FR-28, FR-29]
depends_on: [P5.S4, P5.S5]
tier: T1
effort: medium
```

**Goal:** the full process in the terminal.

**Scope:** in: `repair`, `--list`, `--apply`, `--discard`, affected tests, restore on failure. **Files likely touched:** `packages/cli/src/repair.ts`, `packages/core/src/repair/`.

**Implementation notes:** ask for each proposal separately, with "no" as the default answer. Never offer "accept all". Do not use Git. After applying, say that the change must be reviewed and committed by the person.

**Tests:**
- Integration: `cli-repair.test.ts` › `accepting repairs the Page Object and the tests pass`.
- Integration: `cli-repair.test.ts` › `rejecting, pressing Enter and having no terminal change nothing`.
- Integration: `cli-repair.test.ts` › `a removed button is reported as a possible real error with code 1`.
- Integration: `apply.test.ts` › `if another affected test fails the file is restored`.
- Integration: `apply.test.ts` › `an interruption while applying leaves the old or the new file`.
- Integration: `apply.test.ts` › `an old proposal is refused`.

**Acceptance criteria:**
- [ ] The only changed file of the project is the one shown in the approved diff.

#### P5.S7 — Repair in the web interface

```yaml
id: P5.S7
requirements: [FR-22, FR-28, FR-29, NFR-5]
depends_on: [P5.S6]
tier: T2
effort: medium
```

**Goal:** review proposals from the Failures screen.

**Scope:** in: repair routes of SPEC 10.1, diff, confidence, reasons, alternatives, accept and reject. **Files likely touched:** `packages/server/src/repair/`, `packages/ui/src/app/failures/`.

**Implementation notes:** the request to apply includes the hash of the diff that the person saw. If it differs, the server refuses. Repairs and runs share the same limit of one at a time.

**Tests:**
- Integration: `repair-api.test.ts` › `refuses a different diff hash and a second process`.
- Unit (UI): `diff-view.spec.ts` › `marks changes with text and symbols, and shows code as text`.
- E2E: `repair.spec.ts` › `accepts a proposal and the test passes`.
- E2E: `repair.spec.ts` › `rejecting leaves the project untouched`.
- E2E: `repair.spec.ts` › `explains a selector that cannot be edited`.

**Acceptance criteria:**
- [ ] There is no button that accepts several proposals at once.

---

## Phase P6 — Release

**Goal:** an installable package, checked with the supported versions.

**Exit criteria:** `npm run test:final` passes, and the package works after installing it in an empty folder.

**Phase tests:** all previous ones, `playwright-versions.test.ts`, `package.spec.ts`.

```mermaid
graph TD
  P6.S1 --> P6.S3
  P6.S2 --> P6.S3
```

#### P6.S1 — Playwright versions and hardening

```yaml
id: P6.S1
requirements: [NFR-1, NFR-2, NFR-4, NFR-5, NFR-7]
depends_on: [P5.S7]
parallelizable_with: [P6.S2]
tier: T1
effort: high
```

**Goal:** check the limits promised by the specification.

**Scope:** in: tests with Playwright 1.50, one intermediate version and 1.66.1; a review of every rule of SPEC 2 with its test; fixes. **Files likely touched:** `tests/integration/`, `docs/rules.md`.

**Implementation notes:** each version is a development dependency with an alias. Run versions in parallel. `docs/rules.md` maps R1 to R10 to the tests that prove them; add the missing ones.

**Tests:**
- Integration: `playwright-versions.test.ts` › `generate, diagnosis and sessions work in each version`.
- Integration: `playwright-versions.test.ts` › `repair works or explains why it is not available`.
- Unit: `rules.test.ts` › `each rule names existing tests`.

**Acceptance criteria:**
- [ ] R1 to R10 have at least one test each that fails when the rule is broken.

#### P6.S2 — Language review

```yaml
id: P6.S2
requirements: [FR-24, NFR-9]
depends_on: [P5.S7]
parallelizable_with: [P6.S1]
tier: T2
effort: medium
```

**Goal:** consistent and natural texts in the six languages.

**Scope:** in: glossary, review of all catalogues, user guide in the six languages. **Files likely touched:** `packages/i18n/locales/`, `docs/guide/`.

**Implementation notes:** `docs/glossary.md` fixes one term per concept and language. Use a formal, neutral tone. Record in `DECISIONS.md` that no native speaker has reviewed the texts.

**Tests:**
- Unit: `glossary.test.ts` › `catalogues use the agreed terms`.
- Unit: `guides.test.ts` › `the six guides have the same sections and commands`.
- Regression: `languages.spec.ts` — no cut text after the changes.

**Acceptance criteria:**
- [ ] No text is identical to English unless it is in a list of allowed cases.

#### P6.S3 — Package

```yaml
id: P6.S3
requirements: [FR-18, NFR-1, NFR-12]
depends_on: [P6.S1, P6.S2]
tier: T2
effort: medium
```

**Goal:** one file that can be installed with `npm install -g`.

**Scope:** in: a single package with the built interface and bridge, third-party notices, installation guide with company proxy advice. Out: publishing and choosing a licence. **Files likely touched:** `scripts/package.mjs`, `docs/install.md`.

**Implementation notes:** internal packages are included in the bundle. The installation must work when `ffmpeg-static` cannot download its binary. The package contains no tests, fixtures or absolute paths.

**Tests:**
- E2E: `package.spec.ts` › `installs in an empty folder and runs generate and web`.
- E2E: `package.spec.ts` › `installs without ffmpeg-static and delivers WebM with a warning`.
- Unit: `package-content.test.ts` › `contains only the expected files`.

**Acceptance criteria:**
- [ ] The file is in `dist/` and nothing has been published.
