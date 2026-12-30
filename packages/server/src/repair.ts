import { TakeproofError } from '@takeproof/contracts';
import {
  ProposalStore,
  applyRepairProposal,
  discoverProposalProject,
  runTrialInMemory,
  searchRepairs,
  trialFilterOf,
  type ConfirmedCandidate,
} from '@takeproof/core';
import type { RepairRouteRegistrar } from './index.js';

/** Reads the only candidate that may be tried without being a safe one. */
function parseConfirmed(value: unknown): ConfirmedCandidate | undefined {
  if (value === undefined) return undefined;
  const { test, locatorExpression } = (value ?? {}) as {
    test?: unknown;
    locatorExpression?: unknown;
  };
  const { projectName, file, titlePath } = (test ?? {}) as Record<string, unknown>;
  if (
    typeof locatorExpression !== 'string' ||
    typeof projectName !== 'string' ||
    typeof file !== 'string' ||
    !Array.isArray(titlePath) ||
    !titlePath.every((title) => typeof title === 'string')
  ) {
    throw new TakeproofError('INVALID_OPTION', {
      option: 'confirmed',
      reason: 'a test and a locator are required',
      reasonCode: 'required',
    });
  }
  return { test: { projectName, file, titlePath }, locatorExpression };
}

export function createRepairRouteRegistrar(): RepairRouteRegistrar {
  return {
    register({ app, acquireRunSlot, eventBus, locations, clock, env, getActiveProject }) {
      app.post('/api/repairs', async (req) => {
        const body = (req.body ?? {}) as {
          testsDir?: unknown;
          configPath?: unknown;
          ticket?: unknown;
          grep?: unknown;
          project?: unknown;
          selectedTestIds?: unknown;
          sessionName?: unknown;
          confirmed?: unknown;
        };
        const active = getActiveProject();
        const testsDir =
          typeof body.testsDir === 'string' && body.testsDir.trim()
            ? body.testsDir.trim()
            : active?.testsDir;
        if (!testsDir) {
          throw new TakeproofError('INVALID_OPTION', {
            option: 'testsDir',
            reason: 'testsDir is required',
            reasonCode: 'selectProject',
          });
        }

        const confirmed = parseConfirmed(body.confirmed);
        const slot = acquireRunSlot('repair', testsDir);
        try {
          eventBus.publish('phase-changed', {
            runId: slot.runId,
            timestamp: clock.isoNow(),
            phase: 'repairing',
          });
          const res = await searchRepairs(
            {
              testsDir,
              ...(typeof body.configPath === 'string' && body.configPath.trim()
                ? { configPath: body.configPath.trim() }
                : active?.configPath
                  ? { configPath: active.configPath }
                  : {}),
              ...(typeof body.ticket === 'string' && body.ticket.trim()
                ? { ticket: body.ticket.trim() }
                : {}),
              ...(typeof body.grep === 'string' && body.grep.trim()
                ? { grep: body.grep.trim() }
                : {}),
              ...(typeof body.project === 'string' && body.project.trim()
                ? { project: body.project.trim() }
                : {}),
              ...(Array.isArray(body.selectedTestIds)
                ? { selectedTestIds: body.selectedTestIds.map(String) }
                : {}),
              ...(typeof body.sessionName === 'string' && body.sessionName.trim()
                ? { sessionName: body.sessionName.trim() }
                : {}),
              ...(confirmed ? { confirmed } : {}),
              slowMo: 0,
            },
            {
              locations,
              clock,
              signal: slot.controller.signal,
              env,
            },
          );
          slot.finish('finished', res.proposals.length > 0 ? 0 : 1);
          return res;
        } catch (err) {
          slot.finish('failed', 1);
          throw err;
        }
      });

      app.get('/api/proposals', async () => {
        const store = new ProposalStore(locations);
        return { proposals: store.list() };
      });

      app.post('/api/proposals/:id/try', async (req) => {
        const params = req.params as { id: string };
        const body = (req.body ?? {}) as { locatorExpression?: unknown; sessionName?: unknown };
        const store = new ProposalStore(locations);
        const proposal = store.get(params.id);
        const slot = acquireRunSlot('repair', proposal.projectRoot);
        try {
          const project = discoverProposalProject(proposal);
          const expr =
            typeof body.locatorExpression === 'string' && body.locatorExpression.trim()
              ? body.locatorExpression.trim()
              : proposal.newExpression;
          const trial = await runTrialInMemory({
            project,
            filter: trialFilterOf(proposal),
            file: proposal.filePath,
            line: proposal.line,
            locatorExpression: expr,
            ...(typeof body.sessionName === 'string' && body.sessionName.trim()
              ? { sessionName: body.sessionName.trim() }
              : {}),
            slowMo: 0,
            deps: { locations, clock, signal: slot.controller.signal, env },
          });
          slot.finish('finished', trial.passedAll ? 0 : 1);
          return trial;
        } catch (err) {
          slot.finish('failed', 1);
          throw err;
        }
      });

      app.post('/api/proposals/:id/apply', async (req) => {
        const params = req.params as { id: string };
        const body = (req.body ?? {}) as { diffHash?: unknown; sessionName?: unknown };
        if (typeof body.diffHash !== 'string' || !body.diffHash.trim()) {
          throw new TakeproofError('REPAIR_DIFF_MISMATCH', { id: params.id });
        }
        const store = new ProposalStore(locations);
        const proposal = store.get(params.id);
        const slot = acquireRunSlot('repair', proposal.projectRoot);
        try {
          const applied = await applyRepairProposal(
            {
              proposalId: params.id,
              expectedDiffHash: body.diffHash,
              ...(typeof body.sessionName === 'string' && body.sessionName.trim()
                ? { sessionName: body.sessionName.trim() }
                : {}),
              slowMo: 0,
            },
            { locations, clock, signal: slot.controller.signal, env },
          );
          slot.finish('finished', 0);
          return applied;
        } catch (err) {
          slot.finish('failed', 1);
          throw err;
        }
      });

      app.delete('/api/proposals/:id', async (req) => {
        const params = req.params as { id: string };
        const store = new ProposalStore(locations);
        const discarded = store.discard(params.id);
        return { discarded: true, proposal: discarded };
      });
    },
  };
}
