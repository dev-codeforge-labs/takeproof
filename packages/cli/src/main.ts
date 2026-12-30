#!/usr/bin/env node
import { runCli } from './cli.js';

const controller = new AbortController();
const handleSignal = () => {
  controller.abort();
};

process.on('SIGINT', handleSignal);
process.on('SIGTERM', handleSignal);

const exitCode = await runCli(process.argv, { signal: controller.signal });
process.exit(exitCode);
