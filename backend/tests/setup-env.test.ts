import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

import { expect, it } from 'vitest';

it('sets the documented password only for explicit local demo installations', () => {
  const readme = readFileSync('../README.md', 'utf8');
  const password = readme.match(/DEMO_PASSWORD=(\w+)/)?.[1];

  expect(password).toBeTruthy();
  expect(readme).toContain('npm --prefix backend run setup:env -- --demo');
  expect(readme.split('| `' + password + '` |')).toHaveLength(6);

  for (const demo of [true, false]) {
    const cwd = mkdtempSync(join(tmpdir(), 'vynqe-setup-'));

    try {
      copyFileSync('.env.example', join(cwd, '.env.example'));
      const args = [resolve('scripts/setup-env.mjs')];
      if (demo) args.push('--demo');

      execFileSync(process.execPath, args, { cwd });
      const env = parseEnv(readFileSync(join(cwd, '.env'), 'utf8'));

      if (demo) expect(env.DEMO_PASSWORD).toBe(password);
      else expect(env.DEMO_PASSWORD).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
});
