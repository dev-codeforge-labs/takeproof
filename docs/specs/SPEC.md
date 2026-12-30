# Takeproof specification

Takeproof runs the Playwright tests a project already has and turns them into evidence: screenshots and small MP4 videos, organised by ticket. It explains why tests fail and, on request, proposes a better selector. It runs on the user's computer, from the command line or from a local web interface.

## 1. Goals and scope

### 1.1 Goals

- One command produces evidence that can be attached to a ticket, without changing the tests.
- Videos are small enough to attach.
- No password is ever requested or stored.
- A failing test is explained in plain language.
- A broken selector can be repaired with human approval.
- The command line, the web interface and the evidence summary are available in English, Spanish, French, German, Italian and Portuguese.

### 1.2 Out of scope

- Uploading to Jira or to any other service.
- Artificial intelligence of any kind.
- Changing the source code of the application under test, including adding `data-testid`.
- Shared or remote servers, user accounts and permissions.
- Playwright for Java, Python or .NET, and component testing.
- Writing new tests, and repairing assertions.
- Screenshots for every `test.step` without an explicit capture in the test.
- Editing evidence, masking video content or adding narration.
- Publishing to the npm registry. P6 leaves an installable package.

### 1.3 Terms

| Term | Meaning |
|---|---|
| Target project | The Playwright project whose tests are run |
| Bridge | Takeproof code that Playwright loads inside the target project's processes |
| Working folder | Temporary folder of one run, used as Playwright's `outputDir` |
| Delivery folder | Folder given with `--output`, where finished evidence is published |
| Session | Saved browser state of a person who has already signed in |
| Fingerprint | Description of an element used by a test that passed |
| Proposal | A suggested selector change, waiting for approval |

## 2. Rules that are never broken

| ID | Rule |
|---|---|
| R1 | `generate` never repairs, retries with another selector or hides a failure |
| R2 | Evidence of a failed test is never published next to evidence of passed tests |
| R3 | No file of the target project changes, except a repair that a person has approved |
| R4 | Playwright's `outputDir` is never the delivery folder or a folder of the target project. Playwright empties it at start |
| R5 | Takeproof deletes or replaces only folders and files that carry its own marker |
| R6 | Passwords are never requested, read or stored. Session content never appears in logs, responses, summaries or evidence |
| R7 | The web server listens only on `127.0.0.1`. No option changes this |
| R8 | A repair changes a locator expression only. It never changes an assertion, test data, waiting time or the order of steps |
| R9 | A proposal is applied only after a person approves that exact change |
| R10 | Takeproof makes no network request of its own, except to `127.0.0.1` and to the application under test when it opens or checks a session |

## 3. Functional requirements

### Generating evidence

**FR-1 Project discovery.** From the folder given with `--tests`, search upwards for `playwright.config` with extension `ts`, `js`, `mts`, `mjs`, `cts` or `cjs`. `--config` selects one explicitly. Resolve `@playwright/test` from the folder of that configuration, so that hoisted workspaces work. Takeproof never uses its own copy of Playwright. A missing configuration, missing dependency or unsupported version gives exit code 2 and says what to do.

**FR-2 Temporary configuration.** Run with a temporary configuration next to the original one, following section 5.2. It is removed on success, failure and cancellation. Leftovers of a process that no longer exists are removed at the next start, and only if they carry the marker.

**FR-3 Capture.** Record one video per test at 1280x720, and take a full-page screenshot at the end. Collect as well the images attached with `testInfo.attach` and the PNG files the test writes inside its own output folder. Images written to other paths cannot be detected, and the documentation says so.

**FR-4 Test selection.** Select by folder, `--grep`, `--ticket`, `--project` and, from the web interface, by individual tests. `takeproof list` shows the tests without running them. If nothing matches, exit code 2.

**FR-5 Ticket detection.** Use every match of the ticket pattern in the tags of the test. If there is none, use its full title. The default pattern is `[A-Z][A-Z0-9]+-\d+`, and it can be changed. A test with several tickets is published under each of them. Without a ticket, it goes to `no-ticket`.

**FR-6 Video compression.** Convert WebM to MP4: H.264, `yuv420p`, 12 frames per second, CRF 30, fast start. `--max-size <MB>` retries with CRF 34 and then 38, keeps the smallest result and warns if it is still larger. Find `ffmpeg` in this order: `--ffmpeg`, settings, the optional dependency `ffmpeg-static`, `PATH`. If there is none that can encode H.264, deliver WebM and warn. The `ffmpeg` that Playwright installs cannot encode H.264 and is never used.

**FR-7 Delivery layout.** Publish following section 6. Publishing replaces only the tests that were run. An interrupted run leaves the previous evidence untouched.

**FR-8 Evidence summary.** Write `summary.html` in each ticket folder: tests, result, date, duration, images, video, sizes and warnings. It is self-contained apart from the media files next to it, works from disk and makes no external request. Its language is chosen with `--evidence-lang`, and defaults to the language of the interface.

**FR-9 Honest results.** The summary and the console state these cases explicitly: test passed only after a retry; test without any assertion; test that is expected to fail; skipped test; page without video because the test created its own context. A test that is expected to fail and a skipped test produce no evidence.

**FR-10 Failure diagnosis.** Classify each failure following section 7. Show the cause, the location in the test, the selector, a plain explanation, a suggested next step and the original Playwright message. An unknown failure is reported as unknown, never guessed.

**FR-11 Cancelling.** Ctrl+C or the cancel button ends the process tree started by Takeproof, and nothing else. The temporary configuration is removed and nothing is published.

**FR-12 Settings.** Read settings from the user settings file and then from command options, which win. Settings: language, evidence language, ticket pattern, slow motion, frame size, CRF, maximum size, `ffmpeg` path, browser channel, port, session lifetime. `--json` prints a machine-readable result.

### Sessions

**FR-13 Opening a session.** `session login` opens a visible browser with the target project's Playwright at the given address. The person signs in by hand, including single sign-on or a second factor, and confirms in the terminal or web interface. Takeproof saves the state and closes the browser. `--channel chrome` or `--channel msedge` uses the installed browser with a new, empty profile. Closing the window without confirming saves nothing.

**FR-14 Session content.** Save cookies, `localStorage` and `IndexedDB` with Playwright's `storageState`, and also the `sessionStorage` of the open pages, which `storageState` leaves out.

**FR-15 Named sessions.** A session has a name, such as `admin`, a target project, an origin, a creation date and an expiry. `session list`, `session check` and `session delete` manage them. `session list` never shows content.

**FR-16 Using a session.** `generate --session <name>` starts every test already signed in. Before running, it checks the session. An expired session gives exit code 2 and asks for a new login. A session is used only if its origin matches the address of the tests.

**FR-17 Login projects.** Playwright projects that others depend on often sign in. They are never recorded or photographed. When a session is used, dependencies are not run.

### Web interface

**FR-18 Web server.** `takeproof web --port <n>` starts the interface and opens the browser. The default port is 4300, 0 chooses a free one, and `--no-open` does not open the browser. A port in use gives exit code 2 and suggests another one.

**FR-19 Project and session screens.** Choose the tests and delivery folders with a folder browser, keep a list of recent projects, and manage sessions.

**FR-20 Tests and run screens.** Search and filter tests by text, ticket and Playwright project, select several, start, follow progress live and cancel. Reloading the page recovers the current run. Only one run is active at a time.

**FR-21 Evidence screen.** Browse by ticket, view images, play videos, see sizes, and download a ticket as a ZIP file.

**FR-22 Failures screen.** Show the diagnosis and the screenshot of each failure. From P5, start a repair and review proposals.

**FR-23 Settings screen.** Edit the settings of FR-12. The port applies at the next start.

**FR-24 Languages.** English, Spanish, French, German, Italian and Portuguese in the command line, web interface and summary. The language is chosen in this order: `--lang`, settings, operating system or browser, English. The web interface changes language without reloading. Option names, JSON output and exit codes are not translated. Original Playwright messages stay as they are.

### Repair

**FR-25 Learning.** `generate --learn` saves a fingerprint of each element used by the tests that pass. It is off by default because it observes the test from inside.

**FR-26 Finding candidates.** `repair` takes failures diagnosed as `not-found` or `ambiguous`, runs those tests again with the probe, and looks for the element following section 8. If the element no longer exists, it says that this may be a real error of the application.

**FR-27 Trial.** A candidate is tried in memory, without changing any file. It must pass 3 consecutive runs of the test. The test must pass in full, not only the repaired action.

**FR-28 Proposal.** Show the file, line, diff, confidence, reasons, alternatives and the tests that use the same locator. Selectors built from variables, and selectors used only by an assertion, get an explanation and no editable proposal.

**FR-29 Applying.** Apply an approved proposal following section 8.4, then run every affected test. If one fails, restore the file and say so. Without an interactive terminal, `repair` only writes proposals. `repair --apply <id>` applies one.

## 4. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-1 | Windows 10 and 11 and current Ubuntu are tested in every phase. macOS uses the same code and is not verified |
| NFR-2 | Paths with spaces, accents and more than 200 characters work. File names are valid on Windows |
| NFR-3 | No command is built as shell text. Processes receive an argument list |
| NFR-4 | Playwright 1.50 or later is supported for evidence and diagnosis. Options that a version lacks are left out, following a tested capability table. Repair requires a version with `locator.normalize()` |
| NFR-5 | Web security of section 9 |
| NFR-6 | Session files can be read only by the current user, are kept outside every project, and are deleted when they expire |
| NFR-7 | Publishing 100 tests takes less than 5 seconds, without counting compression. Compression runs at most half the logical processors at a time, with a maximum of 4 |
| NFR-8 | The web interface meets WCAG 2.2 AA, works with a keyboard and works from 1024 pixels wide |
| NFR-9 | Every text exists in the six languages. A missing or unused key, or a different set of parameters, fails the build |
| NFR-10 | Every error says what happened and what to do. No stack trace without `--verbose` |
| NFR-11 | Results do not depend on the order of files or on the clock. Clocks and identifiers are injected |
| NFR-12 | No AI library and no telemetry |

## 5. Architecture

### 5.1 Packages

One repository with npm workspaces:

| Package | Responsibility | May depend on |
|---|---|---|
| `packages/contracts` | Types, JSON schemas, exit codes | nothing |
| `packages/i18n` | Six catalogues and the translator | `contracts` |
| `packages/bridge` | Code loaded by Playwright: configuration, reporter, session restore, probe | nothing at run time |
| `packages/core` | Discovery, runs, video, publishing, diagnosis, sessions, repair | `contracts`, `i18n`, `bridge` |
| `packages/server` | Local HTTP API and events | `core`, `contracts`, `i18n` |
| `packages/cli` | Commands. The only package that ends the process | all except `ui` sources |
| `packages/ui` | Angular application | `contracts`, `i18n` |

The command line and the server call the same functions of `core`. Neither contains rules of its own. A test enforces this table.

### 5.2 Bridge and temporary configuration

The temporary file is called `.takeproof-<run id>.config.<ext>`, with the extension of the original. Its first line is the marker with the process id. It imports the original configuration and passes it to the bridge. It lives next to the original so that relative paths keep their meaning. The bridge is a CommonJS bundle without dependencies, imported by absolute file URL. Its options come from a JSON file whose path is in `TAKEPROOF_OPTIONS`.

The bridge returns a new configuration and does not change the original object:

| Setting | Value |
|---|---|
| `outputDir` | The working folder, also in every project that sets its own |
| `reporter` | Only the Takeproof reporter |
| `updateSnapshots` | `none`. The Playwright default writes missing snapshots into the project |
| `workers` | 1, unless `--workers` |
| `timeout` | Three times the original when slow motion is on, in every project that sets its own |
| `use.video` | `on`, 1280x720, and 12 frames per second if the version supports `fps` |
| `use.screenshot` | `on`, full page |
| `use.trace` | `off`. A trace contains cookies and network traffic |
| `use.viewport` | 1280x720 for desktop projects. Mobile projects keep their viewport, and the video uses the same size |
| `use.launchOptions.slowMo` | 300 ms, merged with the other launch options |
| `use.storageState` | The session, when there is one |
| Everything else | Unchanged, including `webServer`, `globalSetup`, `retries`, `grep` and `dependencies` |

`use` is applied to every project, because a project overrides the general values. Login projects get video and screenshots off. Selected tests are passed as an additional filter that never widens the filters of the original configuration.

Playwright runs as `node <project's @playwright/test>/cli.js test -c <temporary file>`, without a shell.

Playwright loads the configuration in every worker. This is how the bridge restores `sessionStorage` and installs the probe: it wraps `launch` and `newContext` of the browser types of the project's own `playwright-core`. This technique was tried on Playwright 1.66.1 with CommonJS and ESM projects. The wrap is installed only when a session has `sessionStorage`, with `--learn`, or in a repair. A normal `generate` runs without it.

### 5.3 Reporter and manifest

The reporter only writes `manifest.json` in the working folder. It never compresses or publishes, so that these steps can be repeated without running the tests. For each test: id, title path, tags, Playwright project, file, line, final status, outcome, attempts, duration, number of assertions, errors, attachments and output folder. Evidence comes from the last attempt. The manifest is written to a temporary name and then renamed.

It also sends progress events to the parent process through its standard output, one JSON object per line with a fixed prefix.

### 5.4 Data locations

| Data | Windows | Linux |
|---|---|---|
| Settings, recent projects | `%APPDATA%\Takeproof` | `$XDG_CONFIG_HOME/takeproof` |
| Sessions, fingerprints, proposals, backups | `%LOCALAPPDATA%\Takeproof` | `$XDG_DATA_HOME/takeproof` |
| Working folders | System temporary folder | System temporary folder |

macOS uses `~/Library/Application Support/Takeproof`. `TAKEPROOF_HOME` replaces all of them, and tests always set it. Working folders are deleted after publishing, or after 24 hours if the run failed.

## 6. Delivery folder

```text
<output>/
  TMA-102/
    summary.html
    invoice-creation/
      evidence.json
      01-new-invoice.png
      99-final.png
      video.mp4
    _failed/
      invoice-deletion/...
    _previous/
      invoice-creation/...
  no-ticket/
```

- `evidence.json` is the marker of R5. It holds the manifest entry, the tool version, sizes and warnings, without absolute paths.
- Folder names are the test title in lower case, without accents, at most 60 characters. A short hash of the test id is added when two names collide, a name is cut or a name is reserved on Windows. With several Playwright projects, the project name is added.
- Images keep the order in which they were attached. `99-final.png` is the final capture. Several pages give several videos and final captures, numbered.
- Publishing prepares the new folder next to the old one and exchanges them by renaming.
- When a test that had evidence fails now, its old evidence moves to `_previous`, because it no longer describes the current state. Only one previous version is kept.
- `_failed` and `_previous` never enter the ZIP file.

## 7. Diagnosis

The diagnosis reads the error message, its call log and the step that failed. Control characters are removed first.

| Code | Meaning | Evidence in the message |
|---|---|---|
| `not-found` | No element matches the selector | Waiting for the locator, without ever resolving it |
| `ambiguous` | Several elements match | Strict mode violation |
| `not-visible` | It exists but cannot be seen | Element is not visible |
| `disabled` | It exists but is disabled | Element is not enabled |
| `covered` | Another element receives the click | Intercepts pointer events |
| `unstable` | It keeps moving | Element is not stable |
| `assertion` | An expected value does not match | Failed `expect` whose locator was found |
| `navigation` | The page did not load | `page.goto` or `net::` error |
| `session` | The test ended on the login page | Final address equals the login address saved with the session |
| `timeout` | The test ran out of time in no specific action | Test timeout without a more specific cause |
| `browser` | The browser is missing or closed | Executable does not exist, target closed |
| `code` | Error in the test code | JavaScript error with a frame in the project |
| `unknown` | Anything else | None of the above |

The most specific code wins, in the order `session`, `ambiguous`, `covered`, `disabled`, `not-visible`, `unstable`, `not-found`, `navigation`, `browser`, `assertion`, `code`, `timeout`, `unknown`. An `expect` whose locator was never found is `not-found`, marked as belonging to an assertion.

## 8. Repair

### 8.1 Probe

The probe runs inside the worker and does two things:

- It records where each locator was created. The creation line is what a repair edits, and in a Page Object it differs from the line that fails.
- When an action fails, it describes the elements on the page: role, accessible name, label, placeholder, title, `data-testid`, `id`, tag, stable classes, visible text up to 80 characters, nearest heading or named container, and position among equals. It obtains a locator for each one with Playwright's `normalize()`.

The probe never records field values, `password` elements, cookies or storage. It returns the original error unchanged. It covers pages, frames and open shadow roots.

### 8.2 Ranking

With a fingerprint, compare the element with it. Without one, use only the hints in the failed selector and in the kind of action. Weights for an exact match:

| Signal | Weight |
|---|---|
| `data-testid` | 30 |
| Role | 20 |
| Accessible name, by similarity from 0 to 1 | 25 |
| Label, placeholder or title | 10 |
| Container | 10 |
| Tag and stable classes | 5 |

The score is the weight obtained divided by the weight of the signals present in the reference, from 0 to 100. Text similarity is 1 minus the normalised Levenshtein distance, after lower case and trimming.

| Confidence | Condition |
|---|---|
| High | There is a fingerprint, score of 85 or more, and 15 or more points above the next candidate |
| Medium | Score of 65 or more, and 10 or more points above the next one. This is the maximum without a fingerprint |
| Low | Any other candidate from 40 points |

Below 40 there is no candidate. A candidate must identify one element, accept the action, and have the role of the fingerprint when there is one. Equal scores never give a high or medium confidence.

### 8.3 Trial

A trial runs the real application, so choosing the wrong button could change data. Therefore:

- High and medium candidates are tried without asking. Low ones are tried only when the person chooses them.
- A candidate whose name suggests deleting, paying, sending, signing or cancelling always needs confirmation, unless the original selector or fingerprint has the same name. The word lists cover the six languages.
- The console and the interface say before starting that the tests will run again against the application.

### 8.4 Applying

- Edit with the syntax tree, never with text replacement. Replace only the expression that creates the locator, keep its root (`page`, `this.page`), and keep format and line endings.
- Only literal selectors on a page root can be edited. Templates with variables, computed values, frames and roots held in another variable give an explanation.
- The file must be inside the target project, outside `node_modules`, and have the same hash as when the proposal was made.
- Save a backup, write to a temporary name and rename.
- Affected tests are those that created a locator at that line during a run with the probe of the tests of the project files that import the edited file, directly or indirectly.
- If the same locator is also used by an assertion, the proposal says so prominently.

## 9. Web security

The server can run code and edit files. Any web page open in the browser could try to call it.

- Listen on `127.0.0.1`. Reject any `Host` other than `127.0.0.1:<port>` or `localhost:<port>`.
- At start, create a random 256-bit token. The address opened has it after `#`, so it is not sent or logged. The page exchanges it once for an `HttpOnly`, `SameSite=Strict` cookie. Every API request, file and event stream requires the cookie. `takeproof web` prints the address, so that another browser can be opened with a new token.
- Reject requests that change something without the exact `Origin` and `Content-Type: application/json`. No CORS headers.
- Validate every body against its schema. Limit it to 1 MB.
- Serve evidence only from delivery folders registered in this run of the server, after resolving links. Send `nosniff`. Serve `summary.html` with a sandboxing content security policy.
- The folder browser returns folder names only, never the content of files.
- The interface has a content security policy without inline scripts and without external origins.
- Everything that comes from tests is shown as text, never as HTML.

## 10. Commands

```text
takeproof generate --tests <folder> --output <folder> [--ticket <id>] [--grep <text>]
                   [--project <name>] [--config <file>] [--session <name>] [--max-size <MB>]
                   [--ffmpeg <file>] [--slow-mo <ms>] [--workers <n>] [--learn]
takeproof list     --tests <folder> [filters]
takeproof session  login --tests <folder> --name <name> --url <address> [--channel <name>]
takeproof session  list | check <name> | delete <name>
takeproof web      [--port <n>] [--no-open]
takeproof repair   --tests <folder> [filters] [--session <name>]
takeproof repair   --list | --apply <id> | --discard <id>
```

Global: `--lang`, `--evidence-lang`, `--json`, `--verbose`, `--help`, `--version`.

| Exit code | Meaning |
|---|---|
| 0 | Finished, and every selected test passed |
| 1 | Finished, and at least one test failed, or a repair was not possible |
| 2 | Incorrect use, configuration, environment or session |
| 3 | Internal error |
| 130 | Cancelled |

### 10.1 API

| Method and path | Purpose |
|---|---|
| `POST /api/auth` | Exchange the token |
| `GET /api/state` | Current run, project and settings |
| `GET /api/folders`, `GET /api/projects`, `POST /api/projects` | Folders and recent projects |
| `POST /api/tests` | List tests |
| `POST /api/runs`, `DELETE /api/runs/current` | Start and cancel |
| `GET /api/events` | Server-sent events with an increasing id. Reconnecting continues from the last one |
| `GET /api/sessions`, `POST /api/sessions/login`, `POST /api/sessions/login/confirm`, `DELETE /api/sessions/login`, `POST /api/sessions/:name/check`, `DELETE /api/sessions/:name` | Sessions |
| `GET /api/evidence`, `GET /api/evidence/file`, `GET /api/evidence/:ticket/zip` | Evidence |
| `GET /api/failures` | Failures of the last run |
| `GET /api/settings`, `PUT /api/settings` | Settings |
| `POST /api/repairs`, `GET /api/proposals`, `POST /api/proposals/:id/try`, `POST /api/proposals/:id/apply`, `DELETE /api/proposals/:id` | Repair, from P5 |

Errors use `{ "code": "...", "params": {...} }`. The interface translates the code. A second run while one is active returns 409.

## 11. Stack

Versions checked on 2026-12-27. Pin them exactly and commit the lock file.

| Element | Version | Use |
|---|---|---|
| Node.js | `^22.22.3 \|\| ^24.15.0 \|\| >=26.0.0` | Run and develop. This is the Angular 22 range |
| TypeScript | 6.0.3 | Angular 22 requires `>=6.0 <6.1`, so version 7 cannot be used |
| Angular, `@angular/build` | 22.3.x | Web interface |
| `@jsverse/transloco` | 8.4.1 | Language change without reloading |
| Fastify | 5.12.10 | Local server |
| commander | 15.1.0 | Commands |
| ts-morph | 29.1.1 | Safe edits of test files |
| archiver | 8.0.0 | ZIP files |
| ffmpeg-static | 5.3.0, optional | H.264. The binary is GPL-3.0-or-later and is downloaded at installation |
| Vitest | 5.1.2 | Unit and integration tests |
| `@playwright/test` | 1.66.1, development only | E2E tests and fixture projects |
| ESLint, typescript-eslint, Prettier | 10.17.0, 8.77.0, 3.10.3 | Style |

## 12. Test strategy

| Level | What | Location | Command |
|---|---|---|---|
| Unit | Functions and components in isolation, without a browser or `ffmpeg` | `packages/*/src/**/*.test.ts`, and `*.spec.ts` in `ui` | `npm run test:unit` |
| Integration | Real Playwright on fixture projects, real `ffmpeg`, real file system, real server | `tests/integration/**/*.test.ts` | `npm run test:integration` |
| E2E | The packaged command and web interface in a browser | `tests/e2e/**/*.spec.ts` | `npm run test:e2e` |
| Regression | Everything above, plus golden files | All | `npm run test:phase`, `npm run test:final` |

- `npm run test:unit` runs the root packages and `ui` at the same time. Integration files are independent, use their own temporary folders and ports, and run in parallel with at most 4 workers.
- **Non-regression.** The full unit suite runs after every subtask. Each phase gate runs the integration and E2E tests of all phases so far.
- **Bugs.** Every bug fixed gets a test that failed before the fix.
- **Golden files.** `summary.html` in the six languages, `--json` output, diagnosis output and repair diffs. Changing one needs an entry in `DECISIONS.md` that explains why the new output is correct.
- **Determinism.** Clocks, identifiers and locations are injected. The only server is the demo application on `127.0.0.1` with a free port. There is no Internet access.
- **Flaky tests.** A flaky test is a defect. Fix it or mark the subtask `BLOCKED`. Never add retries.
- **Integrity.** Tests are never removed, skipped or weakened.
- **Fixtures.** Fixture projects contain tests that fail or are skipped on purpose. They live in `tests/fixtures/` and are called `*.pw.ts`, with a matching `testMatch`, so that nobody takes them for tests of Takeproof.
- **Untouched project.** A helper compares the hash of every file of the fixture before and after. Every integration test that runs Playwright uses it.

### 12.1 Traceability

| Requirement | Main tests |
|---|---|
| FR-1 | `discovery.test.ts`, `discovery-projects.test.ts` |
| FR-2 | `bridge-config.test.ts`, `temp-config.test.ts`, `config-matrix.test.ts` |
| FR-3 | `capture.test.ts`, `publish.test.ts` |
| FR-4 | `selection.test.ts`, `cli-list.test.ts` |
| FR-5 | `ticket.test.ts` |
| FR-6 | `video-plan.test.ts`, `ffmpeg.test.ts` |
| FR-7 | `naming.test.ts`, `publish.test.ts` |
| FR-8 | `summary.test.ts`, `summary.spec.ts` |
| FR-9 | `outcome.test.ts`, `reporter.test.ts` |
| FR-10 | `diagnosis.test.ts`, `diagnosis-real.test.ts` |
| FR-11 | `cancel.test.ts`, `run.spec.ts` |
| FR-12 | `settings.test.ts`, `cli-generate.test.ts` |
| FR-13 | `session-login.test.ts`, `session.spec.ts` |
| FR-14 | `session-restore.test.ts` |
| FR-15 | `session-store.test.ts`, `cli-session.test.ts` |
| FR-16 | `session-check.test.ts`, `session-restore.test.ts` |
| FR-17 | `login-projects.test.ts` |
| FR-18 | `server-start.test.ts` |
| FR-19 | `project.spec.ts`, `session.spec.ts` |
| FR-20 | `runs-api.test.ts`, `run.spec.ts` |
| FR-21 | `evidence-api.test.ts`, `evidence.spec.ts` |
| FR-22 | `failures.spec.ts`, `repair.spec.ts` |
| FR-23 | `settings.spec.ts` |
| FR-24 | `translator.test.ts`, `languages.spec.ts` |
| FR-25 | `fingerprint.test.ts`, `learn.test.ts` |
| FR-26 | `probe.test.ts`, `ranking.test.ts` |
| FR-27 | `trial.test.ts` |
| FR-28 | `proposal.test.ts`, `edit.test.ts` |
| FR-29 | `apply.test.ts`, `cli-repair.test.ts` |
| NFR-1 | CI on Windows and Ubuntu |
| NFR-2 | `naming.test.ts`, `hostile-paths.test.ts` |
| NFR-3 | `architecture.test.ts`, `hostile-paths.test.ts` |
| NFR-4 | `capabilities.test.ts`, `playwright-versions.test.ts` |
| NFR-5 | `server-security.test.ts` |
| NFR-6 | `session-store.test.ts` |
| NFR-7 | `publish-performance.test.ts` |
| NFR-8 | `accessibility.spec.ts` |
| NFR-9 | `catalogues.test.ts` |
| NFR-10 | `errors.test.ts` |
| NFR-11 | `summary.test.ts`, `architecture.test.ts` |
| NFR-12 | `architecture.test.ts` |

## 13. Overridden defaults

- Node.js and TypeScript instead of Java and Maven, because Playwright runs in Node.js.
- TypeScript 6.0.3 instead of the latest version, because of Angular 22.
