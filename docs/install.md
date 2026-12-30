# Installing Takeproof

Takeproof is packaged as a single `.tgz` archive (`dist/takeproof-0.1.0.tgz`) that includes the command-line tool, local server, Playwright bridge bundles, six language catalogues, and the pre-built Angular web interface.

## Prerequisites

- **Node.js** `22.22.3+`, `24.15.0+`, or `26+`
- An existing Playwright project (`@playwright/test` `1.50.0` or later; `1.60.0+` for selector repair) with its own dependencies and browsers installed.

## Building the package from source

To generate `dist/takeproof-0.1.0.tgz` from a clone of this repository, install the workspace dependencies once and run the build script for your platform:

```cmd
npm ci
build.cmd
```

On PowerShell (Windows):

```powershell
npm.cmd ci
.\build.cmd
```

On Linux or macOS:

```bash
npm ci
chmod +x build.sh
./build.sh
```

You can also run the underlying npm scripts directly (use `npm.cmd` instead of `npm` in PowerShell if execution policy blocks `npm.ps1`):

```bash
npm run build
npm run package
```

What each step does:

1. **`npm run build`** compiles all TypeScript workspace packages (`build:ts`), creates the four zero-dependency CJS Playwright bridge bundles (`build:bridge`), and builds the Angular web interface (`build:ui`).
2. **`npm run package`** runs `scripts/package.mjs`, which bundles the CLI, core, server, contracts, six language catalogues, and pure-JS runtime dependencies into a single `bin/takeproof.mjs` entrypoint, copies `bridge/*.cjs`, the compiled `ui/`, `README.md`, `INSTALL.md`, and generated `THIRD-PARTY-NOTICES.md` into a standalone staging directory (with only `ffmpeg-static` declared as an optional dependency), packs `dist/takeproof-0.1.0.tgz`, and removes the temporary staging folder.

To clean previous outputs, rebuild, package `dist/takeproof-0.1.0.tgz`, and run all static checks and automated test suites in one command, run `npm run test:final`.

## Global installation from the package file

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

## Corporate proxies and offline environments

Takeproof declares `ffmpeg-static` as an **optional dependency** so MP4 (H.264) compression works out of the box when network access permits.

If your corporate proxy blocks GitHub binary downloads or you are installing offline:

1. **Install without optional dependencies:**
   ```bash
   npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
   ```
2. **Use a local `ffmpeg` binary (optional):**
   - Put an H.264-capable `ffmpeg` on `PATH`, or
   - Pass `--ffmpeg /path/to/ffmpeg`, or
   - Set the `ffmpeg` path in the Takeproof Settings screen.
3. **Without H.264 `ffmpeg`:**
   - Takeproof still runs normally and delivers recorded `.webm` videos with an explicit warning (`webm-fallback`).

## Licensing and third-party notices

See `THIRD-PARTY-NOTICES.md` bundled inside the archive for the list of included third-party packages and their licences. `ffmpeg-static` downloads a GPL-3.0-or-later `ffmpeg` binary when installed.
