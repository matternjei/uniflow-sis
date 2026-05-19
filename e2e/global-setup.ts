import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export default async function globalSetup() {
  if (process.env.E2E_SKIP_SEED === '1') return;

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const venvPython = process.platform === 'win32'
    ? path.join(root, 'backend', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'backend', '.venv', 'bin', 'python');
  const python = process.env.PYTHON || (existsSync(venvPython) ? venvPython : 'python');

  const result = spawnSync(
    python,
    ['backend/manage.py', 'seed_e2e_release_gate'],
    {
      cwd: root,
      env: {
        ...process.env,
        ENVIRONMENT: process.env.ENVIRONMENT || 'local',
        DJANGO_DEBUG: process.env.DJANGO_DEBUG || 'true',
        LOCAL_PASSWORD_AUTH_ENABLED: process.env.LOCAL_PASSWORD_AUTH_ENABLED || 'true',
      },
      stdio: 'inherit',
      shell: false,
    },
  );

  if (result.status !== 0) {
    throw new Error(`E2E release-gate seed failed with exit code ${result.status}`);
  }
}
