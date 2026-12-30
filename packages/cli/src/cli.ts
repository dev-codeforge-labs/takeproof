import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Command, CommanderError } from 'commander';
import {
  EXIT_CODES,
  TAKEPROOF_VERSION,
  TakeproofError,
  isLanguageCode,
  type ExitCode,
  type LanguageCode,
} from '@takeproof/contracts';
import {
  ProposalStore,
  SessionStore,
  TRIAL_CONSECUTIVE_RUNS,
  applyRepairProposal,
  checkSession,
  discoverProject,
  generate,
  listTests,
  resolveDataLocations,
  resolveSettings,
  searchRepairs,
  startSessionLogin,
  type CandidateConfirmation,
  type DataLocations,
} from '@takeproof/core';
import { createTranslator, detectLanguage } from '@takeproof/i18n';
import { startTakeproofServer } from '@takeproof/server';
import { askInTerminal } from './ask-line.js';

export interface CliIO {
  stdout(text: string): void;
  stderr(text: string): void;
  isTTY?: boolean;
  waitForEnter?: () => Promise<void>;
  askLine?: (prompt: string) => Promise<string>;
}

export interface CliRuntime {
  io?: CliIO;
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  locations?: DataLocations;
}

function parsePositiveNumberOption(raw: string, optionName: string): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    throw new TakeproofError('INVALID_OPTION', {
      option: optionName,
      reason: 'must be a positive number',
      reasonCode: 'positiveNumber',
    });
  }
  return num;
}

function parseNonNegativeIntOption(raw: string, optionName: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0) {
    throw new TakeproofError('INVALID_OPTION', {
      option: optionName,
      reason: 'must be a non-negative integer',
      reasonCode: 'nonNegativeInteger',
    });
  }
  return num;
}

function parseLangOption(raw: string | undefined, optionName: string): LanguageCode | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!isLanguageCode(trimmed)) {
    throw new TakeproofError('INVALID_OPTION', {
      option: optionName,
      reason: `unsupported language "${raw}" (expected one of: en, es, fr, de, it, pt)`,
      reasonCode: 'language',
    });
  }
  return trimmed;
}

export async function runCli(
  argv: readonly string[],
  ioOrRuntime?: CliIO | CliRuntime,
): Promise<ExitCode> {
  const runtime: CliRuntime =
    ioOrRuntime && 'stdout' in ioOrRuntime ? { io: ioOrRuntime } : (ioOrRuntime ?? {});
  const io: CliIO = runtime.io ?? {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  };
  const env = runtime.env ?? process.env;
  const locations = runtime.locations ?? resolveDataLocations(env);

  let exitCode: ExitCode = EXIT_CODES.OK;
  let globalJson = false;
  let globalVerbose = false;
  let resolvedLang: LanguageCode = 'en';

  const getGlobalOptions = (cmd: Command) => {
    const opts = cmd.optsWithGlobals() as {
      lang?: string;
      evidenceLang?: string;
      json?: boolean;
      verbose?: boolean;
    };
    const lang = parseLangOption(opts.lang, '--lang');
    const evidenceLang = parseLangOption(opts.evidenceLang, '--evidence-lang');
    let settingsLang: LanguageCode | undefined;
    try {
      settingsLang = resolveSettings({}, locations).lang;
    } catch {
      // Settings errors will be surfaced by the command itself
    }
    resolvedLang = detectLanguage({
      cliLang: lang,
      settingsLang,
      systemLocale: env['LC_ALL'] ?? env['LANG'],
    });
    globalJson = Boolean(opts.json);
    globalVerbose = Boolean(opts.verbose);
    return { lang, evidenceLang, json: globalJson, verbose: globalVerbose };
  };

  const program = new Command();
  program
    .name('takeproof')
    .description(
      'Run Playwright tests to produce evidence, diagnose failures, and repair selectors.',
    )
    .version(TAKEPROOF_VERSION, '-V, --version', 'Output the version number')
    .option('--lang <code>', 'Interface language (en, es, fr, de, it, pt)')
    .option('--evidence-lang <code>', 'Evidence summary language')
    .option('--json', 'Print machine-readable JSON output')
    .option('--verbose', 'Show diagnostic details')
    .showHelpAfterError(false)
    .exitOverride()
    .configureOutput({
      writeOut: (str) => io.stdout(str),
      writeErr: (str) => io.stderr(str),
    });

  program
    .command('generate')
    .description('Run Playwright tests and publish ticket evidence')
    .requiredOption('--tests <folder>', 'Path to the tests folder')
    .requiredOption('--output <folder>', 'Delivery folder for published evidence')
    .option('--ticket <id>', 'Filter tests by ticket ID')
    .option('--grep <text>', 'Filter tests by title or tag pattern')
    .option('--project <name>', 'Filter by Playwright project name')
    .option('--config <file>', 'Explicit path to playwright.config')
    .option('--session <name>', 'Saved session name')
    .option('--max-size <MB>', 'Target maximum video size in MB')
    .option('--ffmpeg <file>', 'Explicit path to ffmpeg executable')
    .option('--slow-mo <ms>', 'Slow motion delay in milliseconds')
    .option('--workers <n>', 'Number of Playwright workers')
    .option('--learn', 'Save element fingerprints for passing tests')
    .action(async (cmdOpts: Record<string, string | boolean | undefined>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const writeInfo = (line: string) => {
        if (globals.json) {
          io.stderr(`${line}\n`);
        } else {
          io.stdout(`${line}\n`);
        }
      };

      const maxSizeMb =
        typeof cmdOpts['maxSize'] === 'string'
          ? parsePositiveNumberOption(cmdOpts['maxSize'], '--max-size')
          : undefined;
      const slowMo =
        typeof cmdOpts['slowMo'] === 'string'
          ? parseNonNegativeIntOption(cmdOpts['slowMo'], '--slow-mo')
          : undefined;
      const workers =
        typeof cmdOpts['workers'] === 'string'
          ? parsePositiveNumberOption(cmdOpts['workers'], '--workers')
          : undefined;

      const result = await generate(
        {
          testsDir: String(cmdOpts['tests']),
          outputDir: String(cmdOpts['output']),
          ...(typeof cmdOpts['ticket'] === 'string' ? { ticket: cmdOpts['ticket'] } : {}),
          ...(typeof cmdOpts['grep'] === 'string' ? { grep: cmdOpts['grep'] } : {}),
          ...(typeof cmdOpts['project'] === 'string' ? { project: cmdOpts['project'] } : {}),
          ...(typeof cmdOpts['config'] === 'string' ? { configPath: cmdOpts['config'] } : {}),
          ...(typeof cmdOpts['session'] === 'string' ? { sessionName: cmdOpts['session'] } : {}),
          ...(maxSizeMb !== undefined ? { maxSizeMb } : {}),
          ...(typeof cmdOpts['ffmpeg'] === 'string' ? { ffmpegPath: cmdOpts['ffmpeg'] } : {}),
          ...(slowMo !== undefined ? { slowMo } : {}),
          ...(workers !== undefined ? { workers: Math.floor(workers) } : {}),
          ...(cmdOpts['learn'] ? { learn: true } : {}),
          ...(globals.lang ? { lang: globals.lang } : {}),
          ...(globals.evidenceLang ? { evidenceLang: globals.evidenceLang } : {}),
          json: globals.json,
          verbose: globals.verbose,
        },
        {
          onEvent: (evt) => {
            if (evt.type === 'run-started') {
              writeInfo(tr.t('cli.runStarted', { count: evt.totalTests }));
            } else if (evt.type === 'test-finished') {
              const label = tr.t(`outcome.${evt.outcome}`);
              writeInfo(`  [${label}] ${evt.title}`);
            }
          },
          onLog: (line) => {
            if (globals.verbose) {
              io.stderr(`${line}\n`);
            }
          },
        },
        {
          locations,
          env,
          signal: runtime.signal,
        },
      );

      if (globals.json) {
        const jsonPayload = {
          schemaVersion: result.schemaVersion,
          command: 'generate',
          exitCode: result.exitCode,
          outputDir: result.outputDir,
          playwrightVersion: result.playwrightVersion,
          counts: result.counts,
          tickets: result.tickets.map((t) => ({
            ticket: t.ticket,
            passedCount: t.passedCount,
            failedCount: t.failedCount,
          })),
          failures: result.failures.map((f) => ({
            title: f.title,
            projectName: f.projectName,
            tickets: f.tickets,
            file: f.file,
            line: f.line,
            code: f.diagnosis.code,
            fromAssertion: f.diagnosis.fromAssertion,
          })),
          ...(result.runnerError !== undefined ? { runnerError: result.runnerError } : {}),
        };
        io.stdout(`${JSON.stringify(jsonPayload, null, 2)}\n`);
      } else {
        io.stdout(
          `${tr.t('cli.runFinished', {
            passed: result.counts.passed + result.counts.passedOnRetry,
            failed: result.counts.failed,
            skipped: result.counts.skipped,
            expectedFailure: result.counts.expectedFailure,
          })}\n`,
        );
        if (result.counts.passedOnRetry > 0) {
          io.stdout(`  - ${tr.t('warning.passed-on-retry')} (${result.counts.passedOnRetry})\n`);
        }
        if (result.counts.noAssertions > 0) {
          io.stdout(`  - ${tr.t('warning.no-assertions')} (${result.counts.noAssertions})\n`);
        }
        if (result.counts.ownContextNoVideo > 0) {
          io.stdout(
            `  - ${tr.t('warning.own-context-no-video')} (${result.counts.ownContextNoVideo})\n`,
          );
        }
        for (const f of result.failures) {
          io.stdout(
            `  ! ${f.title} [${f.diagnosis.code}] — ${tr.t(`diagnosis.${f.diagnosis.code}.title`)}\n`,
          );
          io.stdout(`    ${tr.t(`diagnosis.${f.diagnosis.code}.explanation`)}\n`);
          io.stdout(`    ${tr.t(`diagnosis.${f.diagnosis.code}.nextStep`)}\n`);
        }
        if (result.runnerError !== undefined) {
          io.stdout(`  ! ${tr.t('cli.runnerError', { reason: result.runnerError })}\n`);
        }
        io.stdout(`${tr.t('cli.published', { path: result.outputDir })}\n`);
      }

      exitCode = result.exitCode;
    });

  program
    .command('list')
    .description('List matching Playwright tests without running them')
    .requiredOption('--tests <folder>', 'Path to the tests folder')
    .option('--ticket <id>', 'Filter tests by ticket ID')
    .option('--grep <text>', 'Filter tests by title or tag pattern')
    .option('--project <name>', 'Filter by Playwright project name')
    .option('--config <file>', 'Explicit path to playwright.config')
    .action(async (cmdOpts: Record<string, string | undefined>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const listed = await listTests(
        {
          testsDir: String(cmdOpts['tests']),
          ...(cmdOpts['ticket'] ? { ticket: cmdOpts['ticket'] } : {}),
          ...(cmdOpts['grep'] ? { grep: cmdOpts['grep'] } : {}),
          ...(cmdOpts['project'] ? { project: cmdOpts['project'] } : {}),
          ...(cmdOpts['config'] ? { configPath: cmdOpts['config'] } : {}),
        },
        { locations, env },
      );

      if (listed.tests.length === 0) {
        throw new TakeproofError('NO_TESTS_MATCHED', { path: String(cmdOpts['tests']) });
      }

      if (globals.json) {
        io.stdout(
          `${JSON.stringify(
            {
              schemaVersion: 1,
              command: 'list',
              playwrightVersion: listed.playwrightVersion,
              tests: listed.tests,
            },
            null,
            2,
          )}\n`,
        );
      } else {
        io.stdout(`${tr.t('cli.testsListed', { count: listed.tests.length })}\n`);
        for (const t of listed.tests) {
          const tickets = t.tickets.length > 0 ? ` [${t.tickets.join(', ')}]` : '';
          const proj = t.projectName ? ` (${t.projectName})` : '';
          io.stdout(`  - ${t.title}${proj}${tickets} — ${t.file}:${t.line}\n`);
        }
      }
      exitCode = EXIT_CODES.OK;
    });

  const sessionCmd = program
    .command('session')
    .description('Manage saved browser sessions without storing passwords');

  sessionCmd
    .command('login')
    .description('Open a browser window to sign in manually and save the browser session')
    .requiredOption('--tests <folder>', 'Path to the tests folder')
    .requiredOption('--name <name>', 'Session name')
    .requiredOption('--url <address>', 'Login URL (http:// or https://)')
    .option('--channel <name>', 'Browser channel (e.g. chrome, msedge)')
    .option('--config <file>', 'Explicit path to playwright.config')
    .action(async (cmdOpts: Record<string, string | undefined>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const isInteractive = io.isTTY ?? Boolean(process.stdin.isTTY);
      if (!isInteractive && !io.waitForEnter) {
        throw new TakeproofError('SESSION_NON_INTERACTIVE');
      }

      const settings = resolveSettings(
        { ...(cmdOpts['channel'] ? { channel: cmdOpts['channel'] } : {}) },
        locations,
      );
      const project = discoverProject(String(cmdOpts['tests']), cmdOpts['config']);
      const store = new SessionStore({ locations });
      const active = await startSessionLogin({
        project,
        store,
        name: String(cmdOpts['name']),
        url: String(cmdOpts['url']),
        channel: cmdOpts['channel'] ?? settings.channel,
        lifetimeHours: settings.sessionLifetimeHours,
      });

      const promptMsg = tr.t('session.loginPrompt', { name: active.name });
      if (globals.json) {
        io.stderr(`${promptMsg}\n`);
      } else {
        io.stdout(`${promptMsg}\n`);
      }

      const waitConfirm =
        io.waitForEnter ??
        (() =>
          new Promise<void>((res) => {
            const rl = createInterface({ input: process.stdin, output: process.stderr });
            rl.once('line', () => {
              rl.close();
              res();
            });
          }));

      const outcome = await Promise.race([
        waitConfirm().then(() => 'enter' as const),
        active.waitUntilClosed().then(() => 'closed' as const),
      ]);

      if (outcome === 'closed') {
        if (globals.json) {
          io.stdout(`${JSON.stringify({ schemaVersion: 1, saved: false }, null, 2)}\n`);
        } else {
          io.stdout(`${tr.t('session.cancelled')}\n`);
        }
        exitCode = EXIT_CODES.OK;
        return;
      }

      const saved = await active.confirm();
      if (!saved) {
        if (globals.json) {
          io.stdout(`${JSON.stringify({ schemaVersion: 1, saved: false }, null, 2)}\n`);
        } else {
          io.stdout(`${tr.t('session.cancelled')}\n`);
        }
        exitCode = EXIT_CODES.OK;
        return;
      }

      if (globals.json) {
        io.stdout(
          `${JSON.stringify({ schemaVersion: 1, saved: true, session: saved }, null, 2)}\n`,
        );
      } else {
        io.stdout(`${tr.t('session.saved', { name: saved.name, origin: saved.origin })}\n`);
      }
      exitCode = EXIT_CODES.OK;
    });

  sessionCmd
    .command('list')
    .description('List saved sessions without reading their contents')
    .action((_cmdOpts: Record<string, unknown>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const store = new SessionStore({ locations });
      const sessions = store.list();

      if (globals.json) {
        io.stdout(
          `${JSON.stringify(
            {
              schemaVersion: 1,
              command: 'session list',
              sessions: sessions.map((s) => ({
                name: s.name,
                projectPath: s.projectPath,
                origin: s.origin,
                createdAt: s.createdAt,
                expiresAt: s.expiresAt,
              })),
            },
            null,
            2,
          )}\n`,
        );
      } else if (sessions.length === 0) {
        io.stdout(`${tr.t('session.listEmpty')}\n`);
      } else {
        io.stdout(`${tr.t('session.listHeader', { count: sessions.length })}\n`);
        for (const s of sessions) {
          io.stdout(
            `  - ${s.name} | ${s.projectPath} | ${s.origin} | ${tr.formatDate(s.createdAt)} -> ${tr.formatDate(s.expiresAt)}\n`,
          );
        }
      }
      exitCode = EXIT_CODES.OK;
    });

  sessionCmd
    .command('check <name>')
    .description('Check whether a saved session is still authenticated')
    .requiredOption('--tests <folder>', 'Path to the tests folder')
    .option('--config <file>', 'Explicit path to playwright.config')
    .action(async (name: string, cmdOpts: Record<string, string | undefined>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const project = discoverProject(String(cmdOpts['tests']), cmdOpts['config']);
      const store = new SessionStore({ locations });
      const checked = await checkSession({
        project,
        store,
        name,
        channel: resolveSettings({}, locations).channel,
      });

      if (globals.json) {
        io.stdout(
          `${JSON.stringify(
            {
              schemaVersion: 1,
              command: 'session check',
              name: checked.info.name,
              valid: checked.valid,
              origin: checked.info.origin,
              expiresAt: checked.info.expiresAt,
            },
            null,
            2,
          )}\n`,
        );
      } else if (checked.valid) {
        io.stdout(
          `${tr.t('session.valid', {
            name: checked.info.name,
            origin: checked.info.origin,
            expiresAt: tr.formatDate(checked.info.expiresAt),
          })}\n`,
        );
      } else {
        io.stderr(
          `${tr.t('session.expired', {
            name: checked.info.name,
            expiresAt: tr.formatDate(checked.info.expiresAt),
          })}\n`,
        );
      }

      exitCode = checked.valid ? EXIT_CODES.OK : EXIT_CODES.USAGE_OR_ENV;
    });

  sessionCmd
    .command('delete <name>')
    .description('Delete a saved session')
    .action((name: string, _cmdOpts: Record<string, unknown>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const store = new SessionStore({ locations });
      store.delete(name);
      if (globals.json) {
        io.stdout(
          `${JSON.stringify({ schemaVersion: 1, command: 'session delete', name, deleted: true }, null, 2)}\n`,
        );
      } else {
        io.stdout(`${tr.t('session.deleted', { name })}\n`);
      }
      exitCode = EXIT_CODES.OK;
    });

  program
    .command('web')
    .description('Start the local Takeproof web interface on 127.0.0.1')
    .option('--port <n>', 'Port on 127.0.0.1 (default 4300, 0 picks a free port)')
    .option('--no-open', 'Do not open the browser automatically')
    .action(async (cmdOpts: { port?: string; open?: boolean }, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      let port: number | undefined;
      if (cmdOpts.port !== undefined) {
        const parsed = Number(cmdOpts.port);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
          throw new TakeproofError('SERVER_INVALID_PORT', { port: cmdOpts.port });
        }
        port = parsed;
      }

      const handle = await startTakeproofServer({
        port,
        locations,
        env,
      });

      if (globals.json) {
        io.stdout(
          `${JSON.stringify({ schemaVersion: 1, url: handle.tokenizedUrl, port: handle.port }, null, 2)}\n`,
        );
      } else {
        io.stdout(`${tr.t('cli.serverListening', { url: handle.tokenizedUrl })}\n`);
        io.stdout(`${tr.t('cli.pressCtrlC')}\n`);
      }

      if (cmdOpts.open !== false) {
        const opener =
          process.platform === 'win32'
            ? { bin: 'rundll32', args: ['url.dll,FileProtocolHandler', handle.tokenizedUrl] }
            : process.platform === 'darwin'
              ? { bin: 'open', args: [handle.tokenizedUrl] }
              : { bin: 'xdg-open', args: [handle.tokenizedUrl] };
        try {
          const child = spawn(opener.bin, opener.args, {
            detached: true,
            stdio: 'ignore',
          });
          child.unref();
        } catch {
          // Non-fatal if browser opener is unavailable
        }
      }

      await new Promise<void>((resolveStop) => {
        if (runtime.signal?.aborted) {
          resolveStop();
          return;
        }
        runtime.signal?.addEventListener('abort', () => resolveStop(), { once: true });
      });

      await handle.close();
      exitCode = EXIT_CODES.OK;
    });

  program
    .command('repair')
    .description('Search for failing selector repairs and apply approved proposals')
    .option('--tests <folder>', 'Path to the tests folder')
    .option('--ticket <id>', 'Filter tests by ticket ID')
    .option('--grep <text>', 'Filter tests by title or tag pattern')
    .option('--project <name>', 'Filter by Playwright project name')
    .option('--config <file>', 'Explicit path to playwright.config')
    .option('--session <name>', 'Saved session name')
    .option('--list', 'List pending repair proposals')
    .option('--apply <id>', 'Apply a specific pending repair proposal')
    .option('--discard <id>', 'Discard a specific repair proposal')
    .action(async (cmdOpts: Record<string, string | boolean | undefined>, cmd: Command) => {
      const globals = getGlobalOptions(cmd);
      const tr = createTranslator(resolvedLang);
      const propStore = new ProposalStore(locations);

      if (cmdOpts['list']) {
        const proposals = propStore.list();
        if (globals.json) {
          io.stdout(
            `${JSON.stringify({ schemaVersion: 1, command: 'repair', proposals }, null, 2)}\n`,
          );
        } else if (proposals.length === 0) {
          io.stdout(`${tr.t('ui.failures.noProposals')}\n`);
        } else {
          for (const p of proposals) {
            io.stdout(
              `  - ${p.id} [${tr.t(`repair.status.${p.status}`)}] ${p.filePath}:${p.line} (${tr.t(`repair.confidence.${p.confidence}`)}, ${p.score})\n`,
            );
          }
        }
        exitCode = EXIT_CODES.OK;
        return;
      }

      if (typeof cmdOpts['discard'] === 'string') {
        const discarded = propStore.discard(cmdOpts['discard']);
        if (globals.json) {
          io.stdout(
            `${JSON.stringify({ schemaVersion: 1, command: 'repair', discarded: discarded.id }, null, 2)}\n`,
          );
        } else {
          io.stdout(`${tr.t('repair.proposalDiscarded', { id: discarded.id })}\n`);
        }
        exitCode = EXIT_CODES.OK;
        return;
      }

      if (typeof cmdOpts['apply'] === 'string') {
        const applied = await applyRepairProposal(
          {
            proposalId: cmdOpts['apply'],
            ...(typeof cmdOpts['session'] === 'string' ? { sessionName: cmdOpts['session'] } : {}),
            slowMo: 0,
          },
          { locations, signal: runtime.signal, env },
        );
        if (globals.json) {
          io.stdout(
            `${JSON.stringify(
              {
                schemaVersion: 1,
                command: 'repair',
                applied: applied.proposal.id,
                file: applied.proposal.filePath,
                verifiedCount: applied.verifiedCount,
              },
              null,
              2,
            )}\n`,
          );
        } else {
          io.stdout(
            `${tr.t('repair.proposalApplied', {
              id: applied.proposal.id,
              file: applied.proposal.filePath,
              count: applied.verifiedCount,
            })}\n`,
          );
          io.stdout(`${tr.t('repair.reviewAndCommit')}\n`);
        }
        exitCode = EXIT_CODES.OK;
        return;
      }

      if (typeof cmdOpts['tests'] !== 'string' || !cmdOpts['tests'].trim()) {
        throw new TakeproofError('INVALID_OPTION', {
          option: '--tests',
          reason: 'pass --tests <folder>, or use --list / --apply <id> / --discard <id>',
          reasonCode: 'repairCommand',
        });
      }

      const writeInfo = (msg: string) => {
        if (globals.json) io.stderr(`${msg}\n`);
        else io.stdout(`${msg}\n`);
      };
      writeInfo(tr.t('cli.repairNotice'));
      writeInfo(tr.t('repair.searching'));

      const isInteractive = io.isTTY ?? Boolean(process.stdin.isTTY);
      const askLine =
        io.askLine ??
        (isInteractive
          ? (prompt: string) =>
              askInTerminal(prompt, {
                input: process.stdin,
                output: process.stderr,
                signal: runtime.signal,
              })
          : undefined);
      // Every question is about one candidate or proposal, and the default is "no" (P5.S6)
      const askYesNo = async (question: string) => {
        const answer = (await askLine?.(`${question} `))?.trim().toLowerCase();
        return answer === 'y' || answer === 'yes';
      };
      const confirmCandidate = async (request: CandidateConfirmation) => {
        const { candidate, explanation } = request;
        writeInfo(
          tr.t('repair.candidateFound', {
            title: request.testTitle,
            selector: request.selectorText,
            locator: candidate.locatorExpression,
            confidence: tr.t(`repair.confidence.${candidate.confidence}`),
          }),
        );
        writeInfo(`  ! ${tr.t(`reason.${explanation.code}`, explanation.params)}`);
        writeInfo(`  ! ${tr.t('repair.candidateWarning', { count: TRIAL_CONSECUTIVE_RUNS })}`);
        return askYesNo(tr.t('repair.candidateQuestion', { locator: candidate.locatorExpression }));
      };

      const searchRes = await searchRepairs(
        {
          testsDir: cmdOpts['tests'],
          ...(typeof cmdOpts['ticket'] === 'string' ? { ticket: cmdOpts['ticket'] } : {}),
          ...(typeof cmdOpts['grep'] === 'string' ? { grep: cmdOpts['grep'] } : {}),
          ...(typeof cmdOpts['project'] === 'string' ? { project: cmdOpts['project'] } : {}),
          ...(typeof cmdOpts['config'] === 'string' ? { configPath: cmdOpts['config'] } : {}),
          ...(typeof cmdOpts['session'] === 'string' ? { sessionName: cmdOpts['session'] } : {}),
          ...(askLine && !globals.json ? { confirmCandidate } : {}),
          slowMo: 0,
        },
        { locations, signal: runtime.signal, env },
      );

      const appliedIds: string[] = [];
      let anyUnrepaired = false;

      for (const outcome of searchRes.outcomes) {
        if (outcome.status === 'no-candidates') {
          anyUnrepaired = true;
          writeInfo(
            tr.t('repair.noCandidates', {
              selector: outcome.selectorText ?? outcome.testTitle,
            }),
          );
          continue;
        }
        if (outcome.status === 'not-editable' || outcome.status === 'trial-failed') {
          anyUnrepaired = true;
          const { explanation } = outcome;
          const reason = explanation
            ? tr.t(`reason.${explanation.code}`, explanation.params)
            : (outcome.reason ?? outcome.status);
          writeInfo(`  ! ${outcome.testTitle}: ${reason}`);
          continue;
        }
        if (outcome.status === 'needs-confirmation') {
          anyUnrepaired = true;
          writeInfo(`  ! ${outcome.testTitle}: ${tr.t('repair.confirmationRequired')}`);
          continue;
        }
        if (outcome.status === 'proposal-created' && outcome.proposal) {
          const p = outcome.proposal;
          writeInfo(
            tr.t('repair.proposalCreated', {
              id: p.id,
              file: p.filePath,
              line: p.line,
              confidence: tr.t(`repair.confidence.${p.confidence}`),
            }),
          );
          if (p.usedInAssertion) {
            writeInfo(`  ! ${tr.t('repair.assertionWarning')}`);
          }
          if (!globals.json) {
            io.stdout(`${p.diff}\n`);
          }

          // Interactive terminal asks per proposal separately, default "no", NEVER "accept all" (P5.S6)
          if (askLine && !globals.json) {
            if (await askYesNo(tr.t('repair.applyQuestion', { id: p.id, file: p.filePath }))) {
              const applied = await applyRepairProposal(
                {
                  proposalId: p.id,
                  expectedDiffHash: p.diffHash,
                  ...(typeof cmdOpts['session'] === 'string'
                    ? { sessionName: cmdOpts['session'] }
                    : {}),
                  slowMo: 0,
                },
                { locations, signal: runtime.signal, env },
              );
              appliedIds.push(p.id);
              io.stdout(
                `${tr.t('repair.proposalApplied', {
                  id: p.id,
                  file: p.filePath,
                  count: applied.verifiedCount,
                })}\n`,
              );
              io.stdout(`${tr.t('repair.reviewAndCommit')}\n`);
            }
          }
        }
      }

      if (globals.json) {
        io.stdout(
          `${JSON.stringify(
            {
              schemaVersion: 1,
              command: 'repair',
              proposals: searchRes.proposals,
              outcomes: searchRes.outcomes.map((o) => ({
                testTitle: o.testTitle,
                status: o.status,
                proposalId: o.proposal?.id,
                reason: o.reason,
              })),
              appliedIds,
            },
            null,
            2,
          )}\n`,
        );
      }

      exitCode =
        anyUnrepaired && searchRes.proposals.length === 0 ? EXIT_CODES.FAILURE : EXIT_CODES.OK;
    });

  program.on('command:*', (operands: string[]) => {
    const tr = createTranslator(resolvedLang);
    io.stderr(`${tr.t('error.UNKNOWN_COMMAND', { command: operands.join(' ') })}\n`);
    throw new CommanderError(
      EXIT_CODES.USAGE_OR_ENV,
      'takeproof.unknownCommand',
      'Unknown command',
    );
  });

  if (argv.length <= 2) {
    io.stdout(program.helpInformation());
    return EXIT_CODES.OK;
  }

  try {
    await program.parseAsync([...argv]);
    return exitCode;
  } catch (err) {
    if (err instanceof CommanderError) {
      if (err.code === 'commander.helpDisplayed' || err.code === 'commander.version') {
        return EXIT_CODES.OK;
      }
      return EXIT_CODES.USAGE_OR_ENV;
    }
    if (err instanceof TakeproofError) {
      const tr = createTranslator(resolvedLang);
      const translated = tr.t(`error.${err.code}`, err.params);
      if (globalJson) {
        io.stdout(`${JSON.stringify({ error: err.toPayload() }, null, 2)}\n`);
        io.stderr(`${translated}\n`);
      } else {
        io.stderr(`${translated}\n`);
      }
      if (globalVerbose && err.stack) {
        io.stderr(`${err.stack}\n`);
      }
      return err.exitCode;
    }
    const tr = createTranslator(resolvedLang);
    const reason = err instanceof Error ? err.message : String(err);
    io.stderr(`${tr.t('error.INTERNAL_ERROR', { reason })}\n`);
    if (globalVerbose && err instanceof Error && err.stack) {
      io.stderr(`${err.stack}\n`);
    }
    return EXIT_CODES.INTERNAL;
  }
}
