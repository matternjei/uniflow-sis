import { test, expect } from '@playwright/test';
import { login, navigateTo, clearPWACache, setupAppCheckDebug } from '../helpers';

test.describe('Visual: Student pages', () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await setupAppCheckDebug(page);
    await page.goto('/');
    await clearPWACache(page);
    await login(page, 'student');
    await page.waitForTimeout(5_000);
  });

  const pages: { name: string; route: string; wait?: number }[] = [
    { name: 'dashboard', route: '#/', wait: 8_000 },
    { name: 'courses', route: '#/courses' },
    { name: 'results', route: '#/results' },
    { name: 'payments', route: '#/payments' },
    { name: 'clinical-dashboard', route: '#/clinical/dashboard' },
    { name: 'clinical-portal', route: '#/clinical/portal' },
    { name: 'clinical-skills', route: '#/clinical/skills' },
    { name: 'timetable', route: '#/timetable' },
    { name: 'exam-timetable', route: '#/exam-timetable' },
    { name: 'calendar', route: '#/calendar' },
    { name: 'gpa-predictor', route: '#/gpa-predictor' },
    { name: 'degree-audit', route: '#/degree-audit' },
    { name: 'announcements', route: '#/announcements' },
    { name: 'requests', route: '#/requests' },
    { name: 'evaluation', route: '#/evaluation' },
    { name: 'profile', route: '#/profile' },
  ];

  for (const { name, route, wait } of pages) {
    test(`student-${name}`, async ({ page }) => {
      if (route !== '#/') {
        await navigateTo(page, route);
      }
      await page.waitForTimeout(wait ?? 3_000);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
      await page.waitForTimeout(1_000);
      await expect(page).toHaveScreenshot(`student-${name}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
        timeout: 30_000,
      });
    });
  }
});
