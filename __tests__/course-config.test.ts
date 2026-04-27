/**
 * Tests for services/api/systemService.ts — fetchCourseConfig + saveCourseConfig.
 *
 * These guard the AssessmentComponent round-trip that powers the tutor
 * result-entry page's per-course quiz/midsem/exam max-score configuration.
 * Bug before this fix: saveCourseConfig tried to stuff {quizMax, midsemMax,
 * examMax} into a single AssessmentComponent row, and fetchCourseConfig
 * returned items[0] cast as that shape — so the UI always displayed the
 * hard-coded 100 defaults. The new implementation upserts three rows keyed
 * by (mount_id, component_id).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetch = vi.fn();
const fetchList = vi.fn();

vi.mock('../services/api/_shared', () => ({
    apiFetch: (...args: any[]) => apiFetch(...args),
    fetchList: (...args: any[]) => fetchList(...args),
    qs: (params: Record<string, unknown>) => {
        const pairs = Object.entries(params)
            .filter(([, v]) => v !== undefined && v !== null && v !== '')
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
        return pairs.length ? `?${pairs.join('&')}` : '';
    },
    GRADE_POINTS: {},
    checkDjangoBackendHealth: vi.fn(),
    mapStaffUser: (u: any) => u,
}));

// Mock the other modules systemService transitively imports so they don't
// bring in Firebase or HTTP globals we don't need for this test.
vi.mock('../services/api/academicService', () => ({ getCourseOfferings: vi.fn() }));
vi.mock('../services/api/studentService', () => ({ getStudents: vi.fn() }));
vi.mock('../services/api/governanceService', () => ({ updateRequestDocument: vi.fn() }));

import { fetchCourseConfig, saveCourseConfig } from '../services/api/systemService';

describe('fetchCourseConfig', () => {
    beforeEach(() => {
        apiFetch.mockReset();
        fetchList.mockReset();
    });

    it('shapes three AssessmentComponent rows into {quizMax, midsemMax, examMax}', async () => {
        fetchList.mockResolvedValueOnce([
            { id: 1, mount_id: 'OFF-1', component_id: 'quiz',   max_score: 20, weight: 15 },
            { id: 2, mount_id: 'OFF-1', component_id: 'midsem', max_score: 30, weight: 25 },
            { id: 3, mount_id: 'OFF-1', component_id: 'exam',   max_score: 100, weight: 60 },
        ]);
        const config = await fetchCourseConfig('OFF-1');
        expect(config).toEqual({ quizMax: 20, midsemMax: 30, examMax: 100 });
    });

    it('returns null when no components exist for the mount', async () => {
        fetchList.mockResolvedValueOnce([]);
        const config = await fetchCourseConfig('OFF-MISSING');
        expect(config).toBeNull();
    });

    it('tolerates camelCase keys from the apiFetch wrapper', async () => {
        fetchList.mockResolvedValueOnce([
            { id: 1, mountId: 'OFF-2', componentId: 'quiz',   maxScore: 15 },
            { id: 2, mountId: 'OFF-2', componentId: 'midsem', maxScore: 35 },
            { id: 3, mountId: 'OFF-2', componentId: 'exam',   maxScore: 80 },
        ]);
        const config = await fetchCourseConfig('OFF-2');
        expect(config).toEqual({ quizMax: 15, midsemMax: 35, examMax: 80 });
    });

    it('fills missing components with 100 but only when at least one exists', async () => {
        fetchList.mockResolvedValueOnce([
            { id: 1, mount_id: 'OFF-3', component_id: 'quiz', max_score: 25 },
        ]);
        const config = await fetchCourseConfig('OFF-3');
        expect(config).toEqual({ quizMax: 25, midsemMax: 100, examMax: 100 });
    });

    it('returns null on network failure rather than throwing', async () => {
        fetchList.mockRejectedValueOnce(new Error('boom'));
        const config = await fetchCourseConfig('OFF-ERR');
        expect(config).toBeNull();
    });
});

describe('saveCourseConfig', () => {
    beforeEach(() => {
        apiFetch.mockReset();
        fetchList.mockReset();
    });

    it('POSTs three new AssessmentComponents when none exist, with distinct component_ids and max_scores', async () => {
        fetchList.mockResolvedValueOnce([]);
        apiFetch.mockResolvedValue({});

        await saveCourseConfig('OFF-NEW', { quizMax: 20, midsemMax: 30, examMax: 70 });

        expect(apiFetch).toHaveBeenCalledTimes(3);

        const bodies = apiFetch.mock.calls.map(([, init]) => JSON.parse((init as any).body));
        const byComponent = Object.fromEntries(bodies.map(b => [b.component_id, b]));

        expect(byComponent.quiz).toMatchObject({ mount_id: 'OFF-NEW', component_id: 'quiz',   max_score: 20 });
        expect(byComponent.midsem).toMatchObject({ mount_id: 'OFF-NEW', component_id: 'midsem', max_score: 30 });
        expect(byComponent.exam).toMatchObject({ mount_id: 'OFF-NEW', component_id: 'exam',   max_score: 70 });

        // Each POST should target the collection endpoint, not an item.
        for (const [url, init] of apiFetch.mock.calls) {
            expect(url).toBe('/assessment-components/');
            expect((init as any).method).toBe('POST');
        }
    });

    it('PATCHes the existing row instead of creating duplicates', async () => {
        fetchList.mockResolvedValueOnce([
            { id: 42, mount_id: 'OFF-UP', component_id: 'quiz', max_score: 10 },
            { id: 43, mount_id: 'OFF-UP', component_id: 'midsem', max_score: 10 },
        ]);
        apiFetch.mockResolvedValue({});

        await saveCourseConfig('OFF-UP', { quizMax: 22, midsemMax: 33, examMax: 77 });

        // Two PATCHes (for existing quiz + midsem) and one POST (for missing exam).
        const methods = apiFetch.mock.calls.map(([, init]) => (init as any).method);
        expect(methods.sort()).toEqual(['PATCH', 'PATCH', 'POST']);

        // Quiz PATCH targets /assessment-components/42/.
        const quizPatch = apiFetch.mock.calls.find(([url]) => String(url).endsWith('/42/'));
        expect(quizPatch).toBeDefined();
        expect(JSON.parse((quizPatch![1] as any).body)).toEqual({ max_score: 22 });

        // Exam POST targets the collection with component_id=exam and max_score=77.
        const examPost = apiFetch.mock.calls.find(([, init]) =>
            (init as any).method === 'POST',
        );
        expect(JSON.parse((examPost![1] as any).body)).toMatchObject({
            component_id: 'exam',
            max_score: 77,
            mount_id: 'OFF-UP',
        });
    });

    it('propagates a rejection so the caller can show a toast', async () => {
        fetchList.mockResolvedValueOnce([]);
        apiFetch.mockRejectedValueOnce(new Error('backend-down'));

        await expect(
            saveCourseConfig('OFF-FAIL', { quizMax: 20, midsemMax: 30, examMax: 70 }),
        ).rejects.toThrow('backend-down');
    });
});
