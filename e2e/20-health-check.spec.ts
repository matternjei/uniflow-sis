import { test, expect } from '@playwright/test';

const API_URL = process.env.PLAYWRIGHT_API_URL || 'http://localhost:8000';

test.describe('Backend health check', () => {
  test('/api/v1/health/ returns liveness without diagnostic details', async ({ request }) => {
    const res = await request.get(`${API_URL}/api/v1/health/`);
    expect(res.status()).toBe(200);

    const body = await res.json();

    expect(body).toHaveProperty('version');
    expect(body).toHaveProperty('database');
    expect(body).toHaveProperty('status');
    expect(['ok', 'degraded']).toContain(body.status);
    expect(body).not.toHaveProperty('checks');
  });

  test('/api/v1/health/diagnostics/ is not public', async ({ request }) => {
    const res = await request.get(`${API_URL}/api/v1/health/diagnostics/`);
    expect([401, 403]).toContain(res.status());
  });
});
