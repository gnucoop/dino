#!/usr/bin/env node

import {spawn} from 'node:child_process';

import {default as esMain} from 'es-main';
import {default as shell} from 'shelljs';

import {packages} from './build-config.mjs';

// The app is served and reached on an explicit IPv4 address, not on `localhost`: in a container
// `localhost` can also resolve to ::1, so the dev server and its clients may end up on different
// addresses.
const appHost = '127.0.0.1';
const appUrl = `http://${appHost}:4200`;

const runE2eApp = async () => {
  // Detached, so the app gets its own process group: killing the group stops `ng serve` too,
  // which would otherwise outlive the `yarn` and `sh` processes that start it. Its output goes
  // to the log, so a dev server that fails to start says why.
  const app = spawn('yarn', ['-s', 'dinoapp:e2e', '--host', appHost], {
    detached: true,
    stdio: 'inherit',
  });
  let exitCode = null;
  app.on('exit', (code, signal) => (exitCode = code ?? signal));
  const stop = () => {
    try {
      process.kill(-app.pid, 'SIGTERM');
    } catch {}
  };
  // Wait for the dev server to answer rather than for one of its messages, which change with
  // the builder.
  let lastFailure = 'no attempt';
  for (let i = 0; i < 300; i++) {
    if (exitCode !== null) {
      throw new Error(`The e2e app exited before answering (${exitCode})`);
    }
    try {
      const response = await fetch(`${appUrl}/`);
      if (response.ok) {
        return stop;
      }
      lastFailure = `HTTP ${response.status}`;
    } catch (err) {
      lastFailure = `${err.message} (${err.cause?.code ?? err.cause?.message ?? 'no cause'})`;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  stop();
  throw new Error(`The e2e app did not answer on ${appUrl} within 5 minutes: ${lastFailure}`);
};

const runPackageE2e = async pkg => {
  const res = shell.exec(
    `NO_COLOR=1 CYPRESS_BASE_URL=${appUrl} yarn -s ng run ${pkg}:cypress-run-ci`,
    {
      async: true,
      silent: false,
    },
  );
  let stdErr = '';
  return new Promise((resolve, reject) => {
    res.stderr.on('data', data => (stdErr = `${stdErr}${data}`));
    res.on('close', code => {
      if (code === 0) {
        resolve();
      } else {
        reject(stdErr);
      }
    });
  });
};

const e2eCi = async () => {
  const stopE2eApp = await runE2eApp();
  for (const pkg of packages) {
    try {
      await runPackageE2e(pkg);
    } catch (err) {
      stopE2eApp();
      shell.exit(1);
    }
  }
  stopE2eApp();
  shell.exit(0);
};

if (esMain(import.meta)) {
  e2eCi();
}
