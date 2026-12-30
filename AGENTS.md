# Execution protocol

Rules for every coding agent working on Takeproof. This file is the single source of truth.

## Read first

1. Your subtask in `docs/specs/PLAN.md`, the introduction of its phase and "Common definition of done".
2. In `docs/specs/SPEC.md`: sections 2 and 12, the requirements your subtask cites, and the section of the area you are changing.
3. `docs/specs/DECISIONS.md`.

## Mode

Work autonomously. Ask nothing except under "Stop conditions".

**Orchestrated.** When `tools/orchestrate.py` gives you a subtask ID, execute only that subtask and exit. If it is `IN_PROGRESS`, read its handoff in `docs/specs/PROGRESS.md` and continue from the working tree. Another tool may have started it.

**Manual.** Without the orchestrator:

1. Resume an `IN_PROGRESS` subtask, or take the first `TODO` whose dependencies are all `DONE`: lowest phase first, then ID order.
2. Mark it `IN_PROGRESS`.
3. Read the documents listed above.
4. Implement it and write its tests.
5. Run its tests, `npm run check` and the full unit suite. If it completes a phase, also run `npm run test:phase`.
6. When everything passes and the criteria are met, mark it `DONE` and update `PROGRESS.md`.
7. Repeat until the phase you were asked for is complete.

## Progress and handoff

- Use only these statuses: `TODO`, `IN_PROGRESS`, `VERIFY_E2E`, `DONE`, `BLOCKED`.
- Keep the table columns unchanged. Do not use the `|` character in notes.
- Before exiting without finishing, write in `Notes` what is done, what is left and what was tried.

## Product rules

- The rules of SPEC section 2 have no exceptions. Never add an option, variable or test hook that avoids one.
- When a check cannot decide, refuse and explain.
- Never ignore an error silently. Report what was left out.
- Never call evidence, a repair or a test "correct" or "guaranteed" in a visible text. Say what was checked.
- Every visible text goes through `packages/i18n`, in the six languages, in the same subtask.

## Tests

- Every subtask has passing tests, and the full unit suite passes after it.
- Take expected values from `SPEC.md`. Never copy them from the output.
- Every rule has a case that must match and a similar one that must not.
- Every bug fix has a test that failed before the fix.
- Never delete, skip, disable or weaken a test or an acceptance criterion. Never add retries.
- Never change a golden file without an entry in `DECISIONS.md` that explains why the new output is correct.
- If an existing test looks wrong, mark the subtask `BLOCKED` and explain why.
- Tests run only fixture projects from `tests/fixtures/`, copied to a temporary folder. Never run Takeproof against another project on this computer.
- Tests always set `TAKEPROOF_HOME`. Never read or change the user's own settings or sessions.
- If a browser cannot start because of your sandbox, finish the implementation and mark the subtask `VERIFY_E2E`.
- Keep tests short and independent, so that they run in parallel. Never remove coverage to gain speed.

## Failures and ambiguity

- Make at most 3 fix attempts per failure. Then mark the subtask `BLOCKED`, append the reason to `DECISIONS.md`, and exit. In manual mode, continue with an independent subtask.
- When something is ambiguous, choose the option most consistent with `SPEC.md` and `DECISIONS.md`. If it affects a rule of SPEC section 2, choose the stricter one. Append it as an assumption, and continue.

## Scope and protected files

- Implement only what the subtask asks.
- Never edit `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `orchestrator.json` or `tools/`. Put project scripts in `scripts/`.
- `DECISIONS.md` is append-only.
- Never change requirements. You may correct a plain mistake in `PLAN.md`, such as a wrong file or test name. Log it in `DECISIONS.md`.
- A new dependency needs an entry in `DECISIONS.md` with its purpose, licence and alternatives.

## Changes to the specification

Only the user changes requirements. When they do: log the change in `DECISIONS.md` with its reason and affected subtasks, update the traceability table, add new subtasks for changes to finished work, and never renumber existing IDs.

## Git

Never stage, commit, push, rebase, change Git configuration or delete branches. The orchestrator commits verified work. In manual mode, leave changes in the working tree.

## Reviews

When `docs/specs/reviews/<ID>.md` requests changes, fix every real defect. Under each finding, add a line saying what changed or why it is not a defect.

## Stop conditions

Only these justify stopping the run:

- A subtask needs credentials, a paid account or a program that is not installed and cannot be installed with `npm ci` or `npx playwright install chromium`.
- An irreversible or destructive operation outside the project is required, or something would be published.
- A contradiction in the specification affects more than one subtask.
- Every remaining subtask is `BLOCKED`.

Write the reason, what was tried and what is needed to `docs/specs/STOP.md`, then exit.

## Code conventions

- English everywhere, except in the language catalogues.
- TypeScript in strict mode. No `any` outside the bridge, where Playwright internals make it necessary.
- Inject clocks, identifiers, processes and file locations.
- Return typed errors with a code and parameters. Only `packages/cli` ends the process.
- Start processes with an argument list, never with a shell.
- Comments explain reasons, not syntax.
- Every command and path must work on Windows and Linux.

## Commands

From the repository root, the same on Windows and Linux. They exist from the end of P0.S1.

| Purpose | Command |
|---|---|
| Install | `npm ci` and `npx playwright install chromium` |
| Build | `npm run build` |
| Types, lint, format and package rules | `npm run check` |
| Full unit suite | `npm run test:unit` |
| Integration tests | `npm run test:integration` |
| One integration file | `npx vitest run --project integration tests/integration/<file>` |
| E2E tests | `npm run test:e2e` |
| Phase gate | `npm run test:phase` |
| Final gate | `npm run test:final` |
| Run the command line | `node packages/cli/dist/main.js --help` |

## Orchestrator

| Command | Effect |
|---|---|
| `python tools/orchestrate.py --phase P0` | Run one phase. Recommended: review the result before the next one |
| `python tools/orchestrate.py --only P1.S2` | Run one subtask |
| `python tools/orchestrate.py --provider claude,codex,gemini` | Run everything pending. The next tool takes over when one reaches its limit |
| `python tools/orchestrate.py --dry-run` | Show order, models and reviewers |
| `python tools/orchestrate.py --status` | Show progress |
| `--no-review` | Skip cross-tool reviews in this run |

After a stop, resolve the cause, delete `docs/specs/STOP.md` and run it again. Full guide: `tools/usage_orchestrate.md`.
