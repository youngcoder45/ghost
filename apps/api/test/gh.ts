import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { capturing } from './gh-capture.js';

/** The hostname the gh suite serves on port 443; set in CI, where /etc/hosts maps it. The suite is skipped without it. */
export const GH_E2E_HOST = process.env.GH_E2E_HOST;

const certDir = path.resolve(import.meta.dirname, '../.gh-e2e');
const certPath = path.join(certDir, 'cert.pem');

const ghEnv = (configDir: string, token?: string) => ({
  PATH: process.env.PATH ?? '',
  HOME: configDir,
  GH_CONFIG_DIR: configDir,
  GH_HOST: GH_E2E_HOST ?? '',
  GH_PROMPT_DISABLED: '1',
  GH_NO_UPDATE_NOTIFIER: '1',
  NO_COLOR: '1',
  GH_BROWSER: 'true',
  // gh and git trust the suite's self-signed certificate.
  SSL_CERT_FILE: certPath,
  GIT_SSL_CAINFO: certPath,
  ...(token && { GH_ENTERPRISE_TOKEN: token }),
});

export function tlsFiles() {
  return {
    key: readFileSync(path.join(certDir, 'key.pem')),
    cert: readFileSync(certPath),
    certPath,
  };
}

// gh honours some flags, such as `--template`, only when it can prompt; this gives it a terminal, whose output carries stderr too.
const inTerminal = path.resolve(import.meta.dirname, 'in-terminal.py');

/** Runs gh against the e2e host with its own config dir. Async because the server runs in this process. With `terminal`, gh runs on one and its editor keeps what gh writes in it. */
export function runGh(
  args: string[],
  {
    configDir,
    token,
    input,
    cwd,
    terminal,
  }: {
    configDir: string;
    token?: string;
    input?: string;
    cwd?: string;
    terminal?: boolean;
  },
) {
  const stopCapturing = capturing(args);
  const { GH_PROMPT_DISABLED, ...env } = ghEnv(configDir, token);
  const child = terminal
    ? spawn('python3', [inTerminal, 'gh', ...args], {
        env: { ...env, GH_EDITOR: 'true' },
        cwd,
      })
    : spawn('gh', args, { env: { ...env, GH_PROMPT_DISABLED }, cwd });
  child.on('close', stopCapturing);
  if (input !== undefined) child.stdin.end(input);
  else child.stdin.end();

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  return new Promise<{ stdout: string; stderr: string; code: number }>(
    (resolve) =>
      child.on('close', (code) =>
        resolve({ stdout, stderr, code: code ?? -1 }),
      ),
  );
}

export function startGh(
  args: string[],
  { configDir, token }: { configDir: string; token?: string },
) {
  const stopCapturing = capturing(args);
  const child = spawn('gh', args, { env: ghEnv(configDir, token) });
  child.on('close', stopCapturing);
  child.stdin.end();
  let stdout = '';
  let stderr = '';
  const waiters: Array<{
    pattern: RegExp;
    resolve: (match: RegExpMatchArray) => void;
    reject: (error: Error) => void;
  }> = [];
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
    for (const waiter of [...waiters]) {
      const match = stderr.match(waiter.pattern);
      if (match) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(match);
      }
    }
  });
  const done = new Promise<{ stdout: string; stderr: string; code: number }>(
    (resolve) =>
      child.on('close', (code) => {
        // gh exited before printing what a waiter expects: fail with its output instead of timing out.
        for (const waiter of waiters.splice(0))
          waiter.reject(
            new Error(`gh exited ${code} before ${waiter.pattern}:\n${stderr}`),
          );
        resolve({ stdout, stderr, code: code ?? -1 });
      }),
  );
  return {
    stderrUntil: (pattern: RegExp) =>
      new Promise<RegExpMatchArray>((resolve, reject) => {
        const match = stderr.match(pattern);
        if (match) resolve(match);
        else if (child.exitCode !== null)
          reject(
            new Error(
              `gh exited ${child.exitCode} before ${pattern}:\n${stderr}`,
            ),
          );
        else waiters.push({ pattern, resolve, reject });
      }),
    done,
  };
}
