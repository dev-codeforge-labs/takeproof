# Decisions

Append-only log. Add entries at the end. Never edit an existing one.

Format: date, context, decision, alternatives, who decided, affected subtasks.

## D1 — Name
2026-12-27. The application is called Takeproof. The name was free on npm that day; no trademark search was made. Alternatives: Shotproof, Playwitness. Decided by: user. Affects: all.

## D2 — Scope and order
2026-12-27. Evidence, sessions and diagnosis first, then the web interface, then selector repair. No Jira upload and no AI. Decided by: user. Affects: all.

## D3 — Repair touches tests only
2026-12-27. The source code of the application is never changed, and `data-testid` is never added to it. That would need a rebuild and the client's approval. Alternative: editing components, discarded as fragile. Decided by: user. Affects: P5.

## D4 — Repair never runs inside `generate`
2026-12-27. A failing selector can be a real regression. Repairing it silently would produce false evidence. Every change needs approval. Decided by: user, on the agent's recommendation. Affects: P2, P5.

## D5 — Sessions instead of passwords
2026-12-27. The person signs in by hand and Takeproof reuses the browser state. Alternative: attaching to an open tab through CDP, discarded because the test runner creates new contexts, video cannot be turned on in an existing context, and Chrome restricts remote debugging of the normal profile. Decided by: user, on the agent's recommendation. Affects: P3.

## D6 — Angular
2026-12-27. The web interface uses Angular and is delivered already built. Alternative: no framework. Decided by: user. Affects: P4, P5.S7.

## D7 — Languages
2026-12-27. English, Spanish, French, German, Italian and Portuguese. Code and documents in English. Portuguese uses European spelling (assumption). Decided by: user, except the variant. Affects: P1.S2 and every visible text.

## D8 — Local only
2026-12-27. The server listens on `127.0.0.1`, with no option to change it. The port is configurable. Decided by: user, on the agent's recommendation. Affects: P4.

## D9 — Techniques checked before writing the specification
2026-12-27. Tried on Windows with Playwright 1.66.1, in small CommonJS and ESM projects:
- A temporary configuration next to the original changes video, screenshots and reporter without touching the tests.
- The configuration is loaded in the workers, so it can wrap the project's own `playwright-core`, add an init script to every context and see the page when an action fails.
- `normalize()` turns `.b2` into `getByRole('button', { name: ... })`. It fails if no element matches.
- The creation line of a locator inside a Page Object can be recovered from the stack, with TypeScript line numbers.
- A locator can be replaced in memory, and the test then passes without editing a file.
- Wrapping actions changes the location and the text of the reported error. That is why `generate` runs without the wrap.
- A context created by the test has screenshots but no video.
- `storageState` leaves out `sessionStorage`.
- The `ffmpeg` of Playwright has no H.264 encoder.
Decided by: agent. Affects: P1.S4, P3.S3, P5.

## D10 — Capture defaults
2026-12-27. 1280x720, 300 ms of slow motion, 12 frames per second, CRF 30. Text must stay readable, so quality is reduced through frames before resolution. Decided by: agent (assumption). Affects: P1.S4, P2.S1.

## D11 — Traces are off
2026-12-27. A trace helps with diagnosis but contains cookies and network traffic. The error message and its call log are enough for the codes of SPEC 7. Decided by: agent (assumption). Affects: P1.S4, P2.S3.

## D12 — Evidence that stops being true
2026-12-27. When a test that had evidence fails, its old evidence moves to `_previous`. Alternatives: leaving it, which would mislead, or deleting it. Decided by: agent (assumption). Affects: P2.S2.

## D13 — Session files are not encrypted
2026-12-27. They are protected with user-only permissions, kept outside projects, and expire after 12 hours by default. Encrypting with a key stored next to them would add little. Decided by: agent (assumption). Affects: P3.S1.

## D14 — Execution
2026-12-27. Claude Code first, then Codex and Gemini. T1 subtasks are reviewed by a second tool. The orchestrator commits each verified subtask, without a `Co-Authored-By` line, and never pushes. Decided by: user, following their other projects. Affects: all.

## D15 — Licence and distribution
2026-12-27. Packages are private and no licence is chosen. P6 leaves an installable file. `ffmpeg-static` is an optional dependency because its binary is GPL and its download can be blocked by a company proxy. Publishing needs a decision by the user. Decided by: agent (assumption). Affects: P0.S1, P6.S3.

## D16 — Supporting dependencies
2026-12-27. Added minimal supporting packages required by the stack of SPEC 11:
- `esbuild` 0.28.2 (MIT, dev): bundles `packages/bridge` into a zero-dependency CommonJS file for Playwright workers (SPEC 5.2). Alternative: Rollup, heavier for single-file Node bundles.
- `@fastify/cookie` 11.1.6 and `@fastify/static` 11.0.0 (MIT): official Fastify plugins for `HttpOnly` auth cookies and serving built UI files (SPEC 9). Alternative: custom cookie/static handlers, more error-prone.
- `@axe-core/playwright` 4.14.1 (MPL-2.0, dev): automated WCAG 2.2 AA checks in E2E tests (NFR-8). Alternative: manual checks only.
- `rxjs` 7.8.2 (Apache-2.0), `tslib` 2.8.1 (0BSD), `jsdom` 31.3.0 (MIT, dev), `@eslint/js` 10.0.1 (MIT, dev), `@types/node` 26.6.12 (MIT, dev), `@types/archiver` 8.0.0 (MIT, dev): peer/type dependencies required by Angular 22, Transloco 8, Vitest UI tests, ESLint 10 and Archiver 8.
Decided by: agent. Affects: P0.S1, P4, P6.

## D17 — Release review, multi-version aliases, and native-speaker status
2026-12-28.
- No native speaker has reviewed the six language catalogues or the six user guides (P6.S2 disclosure). All strings were checked against `docs/glossary.md`, formal tone, placeholder parity, and non-English uniqueness rules.
- Added development-only npm aliases (`playwright-test-150` -> `@playwright/test@1.50.1` and `playwright-test-156` -> `@playwright/test@1.56.1`, both Apache-2.0) to verify multi-version Playwright compatibility alongside `1.66.1` in `playwright-versions.test.ts` (P6.S1). Alternative: downloading versions dynamically at test time, discarded to keep tests deterministic and offline.
Decided by: agent. Affects: P6.S1, P6.S2.

## D18 — Corrections after the review of 2026-12-28
2026-12-28. Ten defects were corrected without changing a requirement. Choices that SPEC leaves open:
- **Selection (FR-4).** Any run that is not the whole listing is narrowed with the exact text of each selected test (project, file and titles), not with its title alone. Login projects are not narrowed, because the selected tests depend on them.
- **Folder of a test (FR-7, SPEC 6).** A test keeps the folder it already has in a ticket, found through the test id in `evidence.json`. A name used by another test counts as a collision even if that test is not part of the run. Alternative: always adding the hash, discarded because SPEC 6 adds it only on collisions.
- **Exit code (SPEC 10).** A failed login project gives code 1 and appears among the failures, but not in the counts or the delivery folder (FR-17). When Playwright fails for a reason that belongs to no test, the code is 1 and the reason is shown. When nothing could run because of the web server or the global setup, the code is 2.
- **Final capture (FR-3).** `99-final.png` is only the file Playwright names `test-finished-N.png` or `test-failed-N.png`. Any other image keeps its place among the attached ones, whatever its name.
- **Proposals.** They store the path of the configuration used in the search. The field is optional, so older proposals remain valid.
Decided by: agent (assumption), requested by the user. Affects: P1.S4, P1.S5, P2.S1, P2.S2, P2.S5, P5.S6.

## D19 — Second group of corrections after the review of 2026-12-28
2026-12-28. Seven more defects were corrected without changing a requirement. Choices that SPEC leaves open:
- **Session at the login address (FR-16).** When the application signs in and works at the same address, the address cannot tell whether the session is valid. The check then also opens that address without the session and compares the visible controls and headings. If they are the same, or both ask for a password, the session has expired. The comparison never reads field values and does not leave the process (R6). A page that looks the same with and without a session is taken as expired. Routes after the hash (`#/home`) are part of the address.
- **Data from Playwright.** Listings and the `baseURL` are read from a temporary file, never from the standard output. The `baseURL` comes from a small reporter (`base-url-reporter.cjs`), because the JSON report of older versions leaves it out.
- **Working folder.** Tests always run in the project folder. In the versions whose Chromium writes `debug.log` on Windows, only the browser starts in the working folder (R3).
- **Failures and trials.** The probe records the test and the attempt of each failure. Trials select the exact test. Proposals store that identity in an optional field, so older proposals remain valid and are selected by title.
Decided by: agent (assumption), requested by the user. Affects: P1.S4, P1.S5, P3.S3, P5.S1, P5.S4, P5.S6, P6.S1.

## D20 — Minor corrections after the review of 2026-12-28
2026-12-28. Ten minor defects, and a trial that passed without running its test, were corrected without changing a requirement. Choices that SPEC leaves open:
- **Final address (SPEC 5.2, 7).** With a session, the bridge saves the address where each test ends, without its query (R6). It listens to the notifications that the Playwright runner itself uses, so `playwright-core` is still not wrapped. They are internal to Playwright and were tried on 1.50.1, 1.56.1 and 1.66.1. If a version lacks them, a lost session is blamed for every failure of the run, as before. When the application signs in and works at the same address, a failure there is `session` only if the session is no longer valid.
- **Working folders (SPEC 5.4).** A cancelled run deletes its folder. A failed one keeps it, and the next run deletes the folders older than 24 hours that carry the marker of Takeproof (R5).
- **Fingerprints (FR-25).** The probe records the test of each fingerprint, and only those of tests that passed on the first attempt are saved.
- **Tickets (FR-5).** The full title is the describe titles and the title. The names of the file and of the Playwright project are not part of it. Evidence published before under a ticket found only in a file name stays where it was.
- **Browser channel (FR-12).** The channel of the settings is a default: it applies to Chromium projects whose configuration chooses neither a channel nor an executable.
- **Summary in the ZIP file (SPEC 6).** The copy inside the ZIP leaves out the media of the failed tests, which the ZIP never has, and says so. The failures and their diagnoses remain. The summary on disk does not change.
- **Reasons in every language (FR-24).** An error or a proposal keeps its reason in English for JSON and adds an optional code, with which the interfaces translate it. Older proposals show the English text. The answers `y` and `yes` are the same in every language.
Decided by: agent (assumption), requested by the user. Affects: P1.S4, P1.S5, P2.S2, P2.S3, P2.S4, P3.S3, P4.S3, P4.S5, P4.S8, P5.S1, P5.S2, P5.S4, P5.S5, P5.S6, P5.S7.

## D21 — Login projects with a session
2026-12-28. FR-17 says that dependencies do not run when a session is used, but `--no-deps` only stops Playwright from adding them: without a project filter, the login project was still selected and signed in again. With a session, the bridge now makes the projects that others depend on, and their teardown projects, select no test. This also applies to repairs. If only those projects are selected, the answer is `NO_TESTS_MATCHED`. Without a session nothing changes.
Decided by: agent (assumption), requested by the user. Affects: P1.S4, P1.S5, P3.S3.

## D22 — Confirming doubtful and sensitive candidates
2026-12-28. SPEC 8.3 lets a person choose a low confidence candidate and confirm a sensitive one, but neither interface offered it.
- **Scope of a confirmation.** It names one test and one locator, because a trial performs the action in the real application. The search runs only that test again and tries the candidate only if it is still the best one. The former option `allowManualCandidate`, which allowed every candidate of a search at once and which no interface used, no longer exists in the core or the API.
- **Console.** `repair` asks before the trial and again before applying. The default is no. It never asks with `--json` or without a terminal. Ctrl+C during a question cancels the command with code 130, and the session files of the search are deleted before asking (R6).
- **Web.** The candidates wait on the Failures screen until the next search or until the page is left or reloaded. They are not saved.
- **Selectors that cannot be edited.** They need no confirmation, because there is no trial. They get their explanation (FR-28).
- **Names in failed selectors.** The probe writes `getByRole("button", {"name":"Save"})`, and the ranking read only the form `{ name: 'Save' }`. Without a fingerprint, the name was ignored and any element with the same role matched in full. Both forms are read now.
Decided by: agent (assumption), requested by the user. Affects: P5.S3, P5.S4, P5.S6, P5.S7.
