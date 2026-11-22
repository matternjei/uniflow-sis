import {afterEach, expect, it, vi} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {declarations, expression, nodes, source} from './wp7c-source';
import {getStudents} from '../services/api/studentService';
import {SystemIntegrity} from '../services/api/systemService';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const raw = {id: 7, student_id: 'FX2B', firebase_uid: 'uid-fx2b', email: 'fx2b@example.com',
  name: 'Student', gpa: 1, cgpa: 3.25, credits_earned: 17, status: 'Active'};
const json = (data: unknown) => new Response(JSON.stringify(data), {headers: {'Content-Type': 'application/json'}});

async function dashboard(mode: string, profile: any = raw) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('sessionStorage', {getItem: () => 'local:fx2b'});
  const fetch = vi.fn(async () => {
    if (mode === 'refused') return new Response(JSON.stringify({detail: 'Denied'}), {status: 403});
    return json({count: mode === 'missing' ? 0 : 1, next: null, previous: null,
      results: mode === 'missing' ? [] : [profile]});
  });
  vi.stubGlobal('fetch', fetch);
  const env: any = {React, isStudent: true, user: {id: 'FX2B', email: 'fx2b@example.com', cgpa: 4, creditsEarned: 99},
    studentProfile: null, metrics: {gpa: '0.00', creditsEarned: 0},
    fetchStudents: getStudents, getStudentRegistrationConfig: async () => null,
    setIsRegistered: vi.fn(), setShowRegistrationNotice: vi.fn(), setResitRegistrationCount: vi.fn(),
    setUpcomingExams: vi.fn(), processScheduleQueue: vi.fn(), ResultStatus: {PUBLISHED: 'PUBLISHED', APPROVED: 'APPROVED'},
    fetchStudentResults: async () => [{status: 'PUBLISHED', courseCode: 'PAST', grade: 'F', isActiveForGpa: false},
      {status: 'PUBLISHED', courseCode: 'PAST', grade: 'A', isActiveForGpa: true},
      {status: 'APPROVED', courseCode: 'NEW', grade: 'D', isActiveForGpa: true}],
    fetchActiveCoursesForEntry: async () => [{course: {code: 'NEW', credits: 2}}]};
  env.setStudentProfile = (value: any) => { env.studentProfile = value; };
  env.setMetrics = (fn: any) => { env.metrics = fn(env.metrics); };
  if (mode !== 'loading') {
    await declarations('pages/Dashboard.tsx', ['initScheduleMonitoring'], env).initScheduleMonitoring();
    const legacy = nodes('pages/Dashboard.tsx', n => ts.isVariableDeclaration(n) && n.name.getText() === 'loadStudentMetrics');
    if (legacy.found.length) await declarations('pages/Dashboard.tsx', ['loadStudentMetrics'], env).loadStudentMetrics();
  }
  const wanted = ['studentMetricsKnown', 'studentGpa', 'studentCredits', 'creditsTarget', 'creditProgress', 'gpaProgress'];
  const names = nodes('pages/Dashboard.tsx', n => ts.isVariableDeclaration(n) && wanted.includes(n.name.getText()))
    .found.map(n => (n as ts.VariableDeclaration).name.getText());
  Object.assign(env, declarations('pages/Dashboard.tsx', names, env));
  const cards: any[] = [];
  env.KpiCard = (props: any) => {cards.push(props); return React.createElement('span', null, props.value, props.footer);};
  const ast = source('pages/Dashboard.tsx');
  function visit(n: ts.Node) {
    if (ts.isJsxSelfClosingElement(n) && n.tagName.getText(ast) === 'KpiCard'
      && /label="(Current GPA|Credits Earned)"/.test(n.getText(ast))) {
      renderToStaticMarkup(expression(n.getText(ast), env));
    }
    ts.forEachChild(n, visit);
  }
  visit(ast);
  return {cards, env, fetch};
}

it('Dashboard loader uses serializer-shaped profile CGPA/credits, not result arithmetic', async () => {
  const {cards, fetch} = await dashboard('success');
  expect(fetch.mock.calls.length).toBeGreaterThan(0);
  expect(cards[0].value).toBe('3.25'); expect(cards[1].value).toBe('17/120');
});
it.each(['loading', 'missing', 'refused'])('Dashboard paired unknown values omit progress: %s', async mode => {
  const {cards, env} = await dashboard(mode);
  expect(cards.map(c => c.value)).toEqual(['—', '—']);
  expect(cards.every(c => c.progress === undefined)).toBe(true);
  expect(cards.map(c => c.footer).join(' ')).not.toMatch(/NaN|0% completed/);
  expect(env.creditProgress).toBeUndefined(); expect(env.gpaProgress).toBeUndefined();
});
it('Dashboard retains genuine zero values from one successful load', async () => {
  const {cards} = await dashboard('success', {...raw, cgpa: 0, credits_earned: 0});
  expect(cards.map(c => c.value)).toEqual(['0.00', '0/120']);
  expect(cards.map(c => c.progress)).toEqual([0, 0]);
});
it('Dashboard does not show a half-known pair from an incomplete profile', async () => {
  const {cards} = await dashboard('success', {...raw, credits_earned: null});
  expect(cards.map(c => c.value)).toEqual(['—', '—']);
});
it('real scan handler displays true duplicate total and capped labels through transport', async () => {
  vi.stubGlobal('sessionStorage', {getItem: () => 'local:fx2b'});
  vi.stubGlobal('fetch', vi.fn(async () => json({orphaned_results: [], ghost_registrations: 0,
    duplicate_emails: [], missing_auth_mappings: [], missing_profile_mappings: [], identity_conflicts: [],
    multiple_active_results: ['FX2B:PASS'], counts: {multiple_active_results: 22}})));
  const showToast = vi.fn();
  await declarations('pages/user-management/index.tsx', ['executeConfirmAction'], {
    confirmAction: {type: 'scan'}, setConfirmAction: vi.fn(), setIsProcessing: vi.fn(), SystemIntegrity, showToast,
    extractErrorMessage: (e: any) => e.message,
  }).executeConfirmAction();
  const message = showToast.mock.calls[0]?.[0];
  expect(showToast.mock.calls[0]?.[1]).toBe('success');
  expect(message).toContain('Multiple Active Published Results: 22'); expect(message).toContain('FX2B:PASS');
});
