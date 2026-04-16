import { test, expect } from '@playwright/test';

// Phase 4 — verify the structured /api/v1/health/ response.
// The full mount → register → entry → approve → publish flow is already
// covered in e2e/workflow-full-results.spec.ts; this spec only exercises
// the new health endpoint shape introduced in Phase 4.

const API_URL = process.env.PLAYWRIGHT_API_URL || 'http://localhost:8000';

test.describe('Backend health check', () => {
  test('/api/v1/health/ returns structured checks for database, redis, smtp', async ({ request }) => {
    const res = await request.get(`${API_URL}/api/v1/health/`);
    expect(res.status()).toBe(200);

    const body = await res.json();

    // Legacy keys preserved for existing frontend consumers.
    expect(body).toHaveProperty('version');
    expect(body).toHaveProperty('database');

    // New structured block.
    expect(body).toHaveProperty('status');
    expect(['ok', 'degraded']).toContain(body.status);

    expect(body).toHaveProperty('checks');
    expect(body.checks).toHaveProperty('database');
    expect(body.checks).toHaveProperty('redis');
    expect(body.checks).toHaveProperty('smtp');
  });

  test('database check reports ok when Django can connect', async ({ request }) => {
    const res = await request.get(`${API_URL}/api/v1/health/`);
    const body = await res.json();
    expect(body.checks.database).toBe('ok');
  });
});
