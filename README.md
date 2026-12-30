# Takeproof

Takeproof runs existing Playwright test suites and turns them into ticket-ready evidence: screenshots, compact H.264 MP4 videos, plain-language failure diagnoses, and self-contained offline HTML summaries.

## Quick start

```bash
# List matching tests without launching a browser
takeproof list --tests ./tests

# Generate evidence organised by ticket
takeproof generate --tests ./tests --output ./evidence

# Generate evidence for a single ticket
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101
```

## Generating evidence

- Takeproof resolves `@playwright/test` from the target project's own configuration folder and never modifies target project files during `generate`.
- Each passing test produces screenshots (`01-...png`, `99-final.png`), a compressed H.264 MP4 video (`video.mp4`), `evidence.json`, and a ticket `summary.html` that opens directly from disk with no external network requests.
- Failed tests are placed strictly under `<ticket>/_failed/` and never mixed with passing evidence. If a previously passing test fails on a later run, its previous evidence is moved to `<ticket>/_previous/`.
- `takeproof generate` never retries with alternate selectors or hides failures.

### Capture limits and honest reporting

- Takeproof automatically captures a full-page final screenshot, images attached with `testInfo.attach(...)`, and PNG files written inside `testInfo.outputPath(...)`. Images written to arbitrary paths outside a test's output directory cannot be detected.
- Tests that create their own `browser.newContext()` do not receive automatic Playwright video recording; Takeproof explicitly flags these tests in the console and in `summary.html`.
- Tests that passed only after a retry, tests with zero recorded assertions, skipped tests, and expected failures are all reported explicitly. Skipped tests and expected failures produce no evidence folders.
- If no H.264-capable `ffmpeg` binary is available, Takeproof delivers the recorded `.webm` video with a warning.

## Authenticated sessions (without passwords)

Takeproof never asks for, reads, or stores passwords. Instead, you sign in manually once and Takeproof reuses the saved browser state (cookies, `localStorage`, `IndexedDB`, and `sessionStorage`):

```bash
# 1. Sign in manually in the opened browser window and press Enter to confirm
takeproof session login --tests ./tests --name admin --url https://app.example.com/login

# 2. Inspect saved sessions (metadata only; never displays tokens or cookies)
takeproof session list

# 3. Verify that a session is still active
takeproof session check admin --tests ./tests

# 4. Run tests already signed in (Playwright login setup dependencies are skipped)
takeproof generate --tests ./tests --output ./evidence --session admin

# 5. Delete a session when no longer needed
takeproof session delete admin
```

> **Security notice:** Session files are stored outside every project with user-only operating system permissions and expire automatically (12 hours by default). Anyone with access to your session file can act as your signed-in account until the session expires or is revoked. Delete sessions when finished and never copy them into a repository.

## Languages

Use `--lang <en|es|fr|de|it|pt>` for console output and `--evidence-lang <en|es|fr|de|it|pt>` for `summary.html`. Option names, `--json` output, exit codes, and original Playwright error messages stay unchanged.
