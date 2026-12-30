# Takeproof User Guide

## Overview

Takeproof runs existing Playwright test suites on your computer and turns the results into ticket-ready evidence: screenshots, compact H.264 MP4 videos, plain-language failure diagnosis, and self-contained HTML summaries that open directly from disk without external network requests.

Takeproof operates locally from the command line or through a local web interface listening exclusively on `127.0.0.1`. It never alters the target project's files during evidence generation, never asks for or stores passwords, and never applies a selector repair without explicit human approval of the exact change.

## Installation

Prerequisites:

- Node.js `22.22.3+`, `24.15.0+`, or `26+`.
- An existing Playwright project (`@playwright/test` `1.50.0` or later for evidence and diagnosis; `1.60.0` or later with `locator.normalize()` for selector repair) with its own dependencies and browsers installed.

Install the packaged archive globally and verify the command:

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

Takeproof declares `ffmpeg-static` as an optional dependency for H.264 MP4 compression. Behind a corporate proxy or in an offline environment, install without optional dependencies and either place an H.264-capable `ffmpeg` on `PATH`, pass `--ffmpeg`, or configure the path in Settings:

```bash
npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
```

If no H.264-capable `ffmpeg` is available, Takeproof still runs and delivers recorded `.webm` videos with an explicit `webm-fallback` warning.

## Generating evidence

Takeproof discovers `playwright.config.*` upwards from `--tests` (or uses `--config`) and resolves `@playwright/test` from the target project. It runs with a temporary configuration file next to the original one, removes it when finished or cancelled, and keeps Playwright's working folder separate from both the target project and the delivery folder.

List matching tests without launching a browser, generate evidence for the full suite, or filter by ticket and maximum video size:

```bash
takeproof list --tests ./tests
takeproof generate --tests ./tests --output ./evidence
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101 --max-size 10
```

Delivery folder behaviour:

- Ticket identifiers are extracted from test tags first, or from the full title using the ticket pattern (default `[A-Z][A-Z0-9]+-\d+`). Tests without a ticket are published under `no-ticket/`.
- Each ticket folder contains `summary.html` and one subfolder per passing test with `evidence.json`, ordered PNG screenshots (`01-...png`, `99-final.png`), and `video.mp4` (1280x720, 12 fps, H.264 CRF 30 by default).
- Failed tests are placed only under `<ticket>/_failed/` and are never mixed with passing evidence or included in ticket ZIP downloads.
- If a test that previously had passing evidence fails on a later run, its older evidence moves to `<ticket>/_previous/`.
- `takeproof generate` never repairs selectors, never retries with another selector, and never hides failures.

## Capture limits and honest reporting

Takeproof reports what was actually observed and never hides limitations:

- **Screenshot detection:** Takeproof collects the automatic full-page final screenshot, images attached via `testInfo.attach(...)`, and PNG files written inside `testInfo.outputPath(...)`. Images saved to arbitrary paths outside the test output folder cannot be detected.
- **Custom browser contexts:** If a test creates its own context with `browser.newContext()`, Playwright does not record video for that context automatically. Takeproof flags this explicitly in the console and in `summary.html`.
- **Retries and assertions:** Tests that passed only after a retry and tests with zero recorded assertions are reported explicitly with warnings in both the console and `summary.html`.
- **Skipped and expected failure outcomes:** Skipped tests and tests marked as expected failure are counted in the summary and console output, and produce no passing evidence folders.
- **Failure diagnosis:** Each failure is classified (`not-found`, `ambiguous`, `not-visible`, `disabled`, `covered`, `unstable`, `assertion`, `navigation`, `session`, `timeout`, `browser`, `code`, or `unknown`) with a plain-language explanation, suggested next step, and the original Playwright error message. Unmatched failures are reported as `unknown` rather than guessed.

## Authenticated sessions

Takeproof never requests, reads, or stores passwords. Instead, you sign in manually in a visible browser window and Takeproof saves the resulting browser state (cookies, `localStorage`, `IndexedDB`, and `sessionStorage`) under a named session:

```bash
takeproof session login --tests ./tests --name admin --url https://app.example.com/login
takeproof session list
takeproof session check admin --tests ./tests
takeproof generate --tests ./tests --output ./evidence --session admin
takeproof session delete admin
```

Important security and lifecycle rules:

- Session files are stored outside every target project with user-only operating system permissions and expire automatically (12 hours by default).
- Anyone with access to a session file can act as that signed-in account until the session expires or is revoked. Delete sessions when finished and never copy them into a repository.
- `session list` shows only metadata (name, project, origin, creation time, expiry) and never prints tokens or cookies.
- When running with `--session`, Takeproof verifies the session before starting, confirms that the session origin matches the target origin, skips Playwright login dependency projects, and diagnoses redirects back to the login URL as `session`.

## Local web interface

Start the local web interface to select projects, manage sessions, filter and run tests, view evidence galleries and videos, inspect failure diagnosis, review repair proposals, and edit settings from your browser:

```bash
takeproof web
takeproof web --port 4300 --no-open
```

Security and operation notes:

- The server listens only on `127.0.0.1` and prints a one-time tokenized URL in the terminal. Opening that URL exchanges the token once for an `HttpOnly`, `SameSite=Strict` cookie.
- The interface makes no network requests outside `127.0.0.1`.
- Only one run or repair can be active at a time. Reloading the browser recovers live progress, and cancelling stops the run without publishing partial evidence.
- Evidence ZIP downloads contain only passing evidence and `summary.html`, excluding `_failed` and `_previous`.

## Repairing selectors

Selector repair is strictly opt-in and separated from `generate`. To record element fingerprints from tests that pass on their first attempt, run with `--learn`. When selectors later fail with `not-found` or `ambiguous`, run `repair` to inspect candidates, trial them in memory, and review proposals:

```bash
takeproof generate --tests ./tests --output ./evidence --learn
takeproof repair --tests ./tests --ticket TMA-101
takeproof repair --list
takeproof repair --apply <proposal-id>
takeproof repair --discard <proposal-id>
```

Safety rules enforced by `repair`:

- Candidates are trialled in memory without modifying any file and must pass 3 consecutive full runs of the test.
- Risky candidate names (such as delete, pay, submit, sign, or cancel) and low-confidence candidates require explicit confirmation before trial.
- Repair edits only a literal locator expression on a page root; it never edits assertions, test data, timeouts, or step order, and warns prominently when the same locator is also used in an assertion.
- Proposals are approved individually; there is no "accept all" option. After applying a proposal, Takeproof runs all affected tests and restores the original file automatically if any affected test fails.
- If no matching element is found, Takeproof reports that this may indicate a real change or defect in the application.

## Languages and settings

Takeproof supports six languages across the CLI, web interface, and evidence summaries: English (`en`), Spanish (`es`), French (`fr`), German (`de`), Italian (`it`), and European Portuguese (`pt`).

Language selection follows this order: `--lang`, saved Settings, operating system or browser language, and finally `en`. Use `--evidence-lang` to choose the language of `summary.html` independently. Option names, `--json` output, exit codes (`0` passed, `1` test failure or repair unavailable, `2` usage/configuration/session error, `3` internal error, `130` cancelled), and original Playwright messages remain untranslated:

```bash
takeproof generate --tests ./tests --output ./evidence --lang en --evidence-lang en
takeproof generate --tests ./tests --output ./evidence --ffmpeg /path/to/ffmpeg --json
```

Saved Settings (edited in the web interface or in the user settings file) include interface language, evidence summary language, ticket pattern, slow motion (`300` ms default), viewport size (`1280x720`), video CRF (`30`), maximum video size, custom `ffmpeg` path, default browser channel, local server port (`4300`, applied on restart), and session lifetime (`12` hours). Command-line options always override saved Settings for that invocation.
