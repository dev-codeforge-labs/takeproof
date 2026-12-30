# Using Takeproof

Takeproof runs the Playwright tests that a project already has and turns them into evidence for tickets: screenshots, small videos and an HTML summary. It also explains why a test fails and can propose a new selector for you to approve.

This document covers the daily work and lists every command. To install Takeproof, see [docs/install.md](docs/install.md).

- [Before you start](#before-you-start)
- [First run](#first-run)
- [Choose which tests to run](#choose-which-tests-to-run)
- [Read the evidence](#read-the-evidence)
- [Applications that need a login](#applications-that-need-a-login)
- [Repair a broken selector](#repair-a-broken-selector)
- [Web interface](#web-interface)
- [Settings](#settings)
- [Use it in a script](#use-it-in-a-script)
- [Build the package from source](#build-the-package-from-source)
- [Command reference](#command-reference)
- [Solve common problems](#solve-common-problems)

## Before you start

You need:

- Node.js 22.22.3 or later in version 22, 24.15.0 or later in version 24, or version 26 or later.
- A project with `@playwright/test` 1.50 or later, with its dependencies and browsers installed. To repair selectors, it needs 1.60 or later.
- The application under test running, unless the Playwright configuration starts it.

Run the examples from the folder of the project that has the tests. They are written on one line, so they work in PowerShell, Command Prompt and Bash.

Takeproof finds the Playwright configuration by searching upwards from the `--tests` folder. Use `--config` to choose another one. Environment variables that your tests need are passed on to them.

## First run

1. See which tests Takeproof finds. This does not run them:

   ```bash
   takeproof list --tests ./tests
   ```

   ```text
   Tests matched: 2
     - creates an invoice [TMA-101] — tests/invoices.pw.ts:3
     - opens and closes help dialog [TMA-102] — tests/invoices.pw.ts:10
   ```

2. Run them and publish the evidence:

   ```bash
   takeproof generate --tests ./tests --output ./evidence
   ```

   ```text
   Starting run (tests: 2)...
     [Passed] creates an invoice
     [Passed] opens and closes help dialog
   Run finished. Passed: 2, Failed: 0, Skipped: 0, Expected failure: 0.
   ```

3. Open `evidence/TMA-101/summary.html` in a browser.

Use a folder only for evidence as `--output`. Takeproof refuses the folder of the project itself and any folder that contains it. If you put it inside the repository, add it to `.gitignore`.

## Choose which tests to run

`list`, `generate` and `repair` accept the same filters. You can combine them, and a test must match all of them.

| Filter             | Selects                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `--tests <folder>` | Tests inside this folder                                                                        |
| `--ticket <id>`    | Tests of one ticket                                                                             |
| `--grep <text>`    | Tests whose title or tags match a text or regular expression. Upper and lower case are the same |
| `--project <name>` | Tests of one project of the Playwright configuration, such as `chromium`                        |

```bash
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101
takeproof generate --tests ./tests --output ./evidence --grep "invoice|customer"
```

### How a test gets its ticket

Takeproof looks for ticket codes, such as `TMA-101`, in the tags of the test. If the tags have none, it looks in the titles of the test and of its `describe` blocks. File names do not count.

```ts
test('creates an invoice', { tag: '@TMA-101' }, async ({ page }) => {
  // ...
});
```

A test with several codes is published under each ticket. A test without a code goes to `no-ticket`. If your codes look different, change the ticket pattern in [Settings](#settings).

## Read the evidence

```text
evidence/
  TMA-101/
    summary.html              Open this one
    creates-an-invoice/       A test that passed
      01-new-invoice.png      Images saved by the test, in order
      99-final.png            The full page when the test ended
      video.mp4
      evidence.json
    _failed/                  Tests that failed in the last run
    _previous/                Older evidence of tests that fail now
  no-ticket/
```

- A new run replaces only the evidence of the tests that it ran.
- A failed test is never placed next to the tests that passed.
- Skipped tests and tests that are expected to fail are counted, but produce no evidence.
- The summary and the console warn when a test passed only after a retry, or passed without checking anything.

### What Takeproof cannot capture

- **Images saved elsewhere.** It collects images added with `testInfo.attach()` and PNG files written inside `testInfo.outputPath()`. It cannot detect images saved in other folders.
- **Video of your own contexts.** If a test calls `browser.newContext()`, there is no video of that context. The summary says so.

### Make videos smaller or slower

```bash
takeproof generate --tests ./tests --output ./evidence --max-size 10
takeproof generate --tests ./tests --output ./evidence --slow-mo 600
```

`--max-size` is the target size of each video in MB. If a video is still larger after compressing it more, Takeproof keeps the smallest version and warns you. `--slow-mo` is the pause between actions in milliseconds, 300 by default. Use `0` for the fastest run.

MP4 videos need an `ffmpeg` that can encode H.264. Without one, you get WebM videos and a warning. See [docs/install.md](docs/install.md).

## Applications that need a login

Takeproof never asks for your password. You sign in yourself in a browser window, and it saves the resulting session.

1. Open the login page. Give the session any name:

   ```bash
   takeproof session login --tests ./tests --name admin --url https://app.example.com/login
   ```

2. Sign in as usual, including any second factor. Wait until the application shows that you are in.
3. Return to the terminal and press Enter. Closing the window instead saves nothing.
4. Run the tests with that session:

   ```bash
   takeproof generate --tests ./tests --output ./evidence --session admin
   ```

If your company requires an installed browser, add `--channel chrome` or `--channel msedge` to `session login`.

With a session, the Playwright projects that others depend on, which usually sign in, do not run. The address of the session must match the address of the tests.

```bash
takeproof session list
takeproof session check admin --tests ./tests
takeproof session delete admin
```

> **Protect your sessions.** Anyone who gets a session file can act as you in the application until the session ends. Takeproof stores the files outside your projects and restricts them to your user. They expire after 12 hours by default. Delete a session when you no longer need it.

## Repair a broken selector

When the application changes, a test can fail with `not-found` or `ambiguous` because its selector is out of date. `repair` looks for the element and proposes a new selector. `generate` never does this.

> **`repair` runs your tests several times against the real application.** Use a test environment, because each run repeats every action of the test.

1. While the tests still pass, save what their elements look like. This is optional, but gives better proposals:

   ```bash
   takeproof generate --tests ./tests --output ./evidence --learn
   ```

2. When a selector stops working, search for a repair:

   ```bash
   takeproof repair --tests ./tests --ticket TMA-101
   ```

   ```diff
   -  await page.getByRole('button', { name: 'Save invoice' }).click();
   +  await page.getByTestId('save-invoice').click();
   ```

3. Read the change, and check that the new selector points to the right element. Answer `y` to apply it. Any other answer changes nothing.
4. Review the changed file and commit it yourself.

Takeproof proposes a selector only after the test passes three times in a row with it. After you approve it, it runs the affected tests. If one fails, it restores the file.

You can also decide later:

```bash
takeproof repair --list
takeproof repair --apply prop-f676bf91ad40
takeproof repair --discard prop-f676bf91ad40
```

If the application needs a login, add `--session` both to search and to apply.

### When there is no proposal

- **No matching element was found.** The element may have been removed. Check whether it is an error of the application before you change the test.
- **Confirmation is required.** The best candidate is doubtful, or its name suggests an action such as deleting or paying. See the next section.
- **The selector cannot be edited.** Takeproof changes only selectors written as plain text on `page` or `this.page`. It does not edit assertions, selectors built from variables or selectors inside frames. Change those by hand.

### Confirm a doubtful or sensitive candidate

Takeproof does not try these candidates by itself. It shows the candidate and the reason, and waits for you:

- **In the terminal,** `repair` asks before trying it. Answer `y` to try it. Any other answer skips it.
- **In the web interface,** it appears on the Failures screen, under "Candidates that need your confirmation". Select **Try candidate**.

> **Trying a candidate performs its action.** The test runs up to three times in the real application. If the candidate is a "Delete" button, it deletes three times. Confirm it only in an environment where that does no harm.

Your confirmation is for that candidate in that test only. If the trial passes, you get a normal proposal, which you still have to approve. Without a terminal, or with `--json`, these candidates are never tried.

## Web interface

```bash
takeproof web
```

This opens the interface in your browser. It has a screen for each task: choose the project, manage sessions, select and run tests, see the evidence, review failures and repairs, and change the settings. You can also download the evidence of a ticket as a ZIP file, which leaves out failed tests.

- It works only on your own computer, at port 4300. Use `--port` to choose another, or `--port 0` for any free one.
- Open it with the address printed in the terminal, which includes an access key.
- Only one run or repair can be active at a time. You can reload the page without losing it.
- Press Ctrl+C in the terminal to stop it.

## Settings

Change them on the Settings screen of the web interface, or in the file `settings.json`. An option in the command line always wins.

| System  | File                                                                   |
| ------- | ---------------------------------------------------------------------- |
| Windows | `%APPDATA%\Takeproof\settings.json`                                    |
| Linux   | `$XDG_CONFIG_HOME/takeproof/settings.json`, usually inside `~/.config` |
| macOS   | `~/Library/Application Support/Takeproof/settings.json`                |

```json
{
  "schemaVersion": 1,
  "settings": {
    "lang": "en",
    "evidenceLang": "fr",
    "ticketPattern": "[A-Z][A-Z0-9]+-\\d+",
    "slowMo": 300,
    "maxSizeMb": 10
  }
}
```

| Setting                | Default                | Meaning                                                                             |
| ---------------------- | ---------------------- | ----------------------------------------------------------------------------------- |
| `lang`                 | Language of the system | Language of the console and the web interface: `en`, `es`, `fr`, `de`, `it`, `pt`   |
| `evidenceLang`         | Same as `lang`         | Language of `summary.html`                                                          |
| `ticketPattern`        | `[A-Z][A-Z0-9]+-\d+`   | Regular expression that recognises a ticket code                                    |
| `slowMo`               | `300`                  | Pause between actions, in milliseconds                                              |
| `viewportWidth`        | `1280`                 | Width of the page and the video                                                     |
| `viewportHeight`       | `720`                  | Height of the page and the video                                                    |
| `crf`                  | `30`                   | Video compression, from 0 to 51. A higher number gives a smaller, less sharp video  |
| `maxSizeMb`            | No limit               | Target size of each video, in MB                                                    |
| `ffmpegPath`           | Found automatically    | `ffmpeg` program to use                                                             |
| `channel`              | Browser of Playwright  | Installed browser to use, such as `chrome` or `msedge`, if the project chooses none |
| `port`                 | `4300`                 | Port of the web interface. It applies at the next start                             |
| `sessionLifetimeHours` | `12`                   | Hours until a new session expires                                                   |

To keep all the data of Takeproof in another folder, set the environment variable `TAKEPROOF_HOME`. Choose a private folder outside your projects.

## Use it in a script

Add `--json` to get a result that a program can read. The data goes to the standard output, and progress messages go to the standard error.

```bash
takeproof generate --tests ./tests --output ./evidence --json
```

| Exit code | Meaning                                                              |
| --------- | -------------------------------------------------------------------- |
| `0`       | Finished without failures                                            |
| `1`       | A test failed, or a repair was not possible                          |
| `2`       | Something must be fixed first: an option, the project or the session |
| `3`       | The run ended unexpectedly, or Takeproof had an internal error       |
| `130`     | Cancelled. Nothing was published                                     |

`session login` needs a person, so it does not work in a script. Without a terminal, `repair` only saves its proposals, and changes no file until someone runs `repair --apply`.

## Build the package from source

To generate the installable tarball `dist/takeproof-0.1.0.tgz` from the repository, install workspace dependencies once (`npm ci`) and run the build helper script for your operating system:

- **Windows (Command Prompt):**

  ```cmd
  build.cmd
  ```

- **Windows (PowerShell):**

  ```powershell
  .\build.cmd
  ```

- **Linux or macOS (Bash):**

  ```sh
  ./build.sh
  ```

Both scripts run the two npm steps defined in `package.json`:

```sh
npm run build
npm run package
```

_(In Windows PowerShell, use `npm.cmd run build` and `npm.cmd run package` if script execution policy blocks `npm.ps1`.)_

1. `npm run build` compiles the TypeScript packages (`build:ts`), builds the four zero-dependency CJS bridge bundles (`build:bridge`), and builds the Angular web interface (`build:ui`).
2. `npm run package` executes `scripts/package.mjs`, bundling the CLI, core, server, contracts, six language catalogues, and pure-JS runtime dependencies into `bin/takeproof.mjs`, adding `bridge/*.cjs`, `ui/`, `README.md`, `INSTALL.md`, and `THIRD-PARTY-NOTICES.md`, keeping only `ffmpeg-static` as an optional dependency, and packing `dist/takeproof-0.1.0.tgz`.

To run a full clean build, regenerate the package, and execute every static check and test suite, run `npm run test:final`. For installation instructions (including offline and corporate proxy setups), see [docs/install.md](docs/install.md).

## Command reference

### Options of every command

| Option                   | Meaning                                    |
| ------------------------ | ------------------------------------------ |
| `--lang <code>`          | Language of the console                    |
| `--evidence-lang <code>` | Language of `summary.html`                 |
| `--json`                 | Print the result as JSON                   |
| `--verbose`              | Show more details, to find a problem       |
| `--help`                 | Show the help of the command               |
| `--version`              | Show the version. Use it without a command |

### `takeproof generate`

Runs the tests and publishes their evidence.

| Option              | Meaning                                             |
| ------------------- | --------------------------------------------------- |
| `--tests <folder>`  | Required. Folder of the tests                       |
| `--output <folder>` | Required. Folder for the evidence                   |
| `--ticket <id>`     | Only the tests of this ticket                       |
| `--grep <text>`     | Only the tests whose title or tags match            |
| `--project <name>`  | Only this Playwright project                        |
| `--config <file>`   | Playwright configuration to use                     |
| `--session <name>`  | Start the tests signed in with this session         |
| `--max-size <MB>`   | Target size of each video                           |
| `--ffmpeg <file>`   | `ffmpeg` program to use                             |
| `--slow-mo <ms>`    | Pause between actions                               |
| `--workers <n>`     | Tests that run at the same time. The default is 1   |
| `--learn`           | Save what the elements look like, for later repairs |

### `takeproof list`

Lists the tests without running them. It accepts `--tests` (required), `--ticket`, `--grep`, `--project` and `--config`.

### `takeproof session`

| Command                                                    | Purpose                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------- |
| `session login --tests <folder> --name <name> --url <url>` | Sign in and save a session. Also accepts `--channel` and `--config` |
| `session list`                                             | List the saved sessions                                             |
| `session check <name> --tests <folder>`                    | Check that a session still works. Also accepts `--config`           |
| `session delete <name>`                                    | Delete a session                                                    |

### `takeproof repair`

| Command                   | Purpose                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| `repair --tests <folder>` | Search for repairs. Also accepts `--ticket`, `--grep`, `--project`, `--config` and `--session` |
| `repair --list`           | List the proposals and their state                                                             |
| `repair --apply <id>`     | Apply one proposal. Also accepts `--session`                                                   |
| `repair --discard <id>`   | Discard one proposal                                                                           |

### `takeproof web`

| Option       | Meaning                                                 |
| ------------ | ------------------------------------------------------- |
| `--port <n>` | Port to use. The default is 4300, and 0 is any free one |
| `--no-open`  | Do not open the browser                                 |

## Solve common problems

| Problem                                      | What to do                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| No Playwright configuration file was found   | Point `--tests` to a folder inside the Playwright project, or use `--config`                                                                 |
| Could not resolve `@playwright/test`         | Run `npm install` in the project that has the tests                                                                                          |
| The browser is missing (`browser`)           | Run `npx playwright install` in the project that has the tests                                                                               |
| No tests matched                             | Run `takeproof list` with fewer filters. With a session, login projects do not count                                                         |
| The session expired                          | Run `session login` again with the same name                                                                                                 |
| The session belongs to another origin        | Sign in at the address that the tests use, or check the `baseURL` of the project                                                             |
| The web server or global setup failed        | Check that the project works with `npx playwright test`                                                                                      |
| Videos are WebM, not MP4                     | Install an `ffmpeg` with H.264 and give its path with `--ffmpeg` or in the settings                                                          |
| The port is already in use                   | Run `takeproof web --port 0`                                                                                                                 |
| A test passes with Playwright but fails here | Takeproof uses its own page size, a pause between actions and one worker. Try `--slow-mo 0` first, then change the page size in the settings |

If the message is not enough, repeat the command with `--verbose`.
