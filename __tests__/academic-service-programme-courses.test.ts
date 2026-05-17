import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetch = vi.fn();
const fetchList = vi.fn();

vi.mock('../services/api/_shared', () => ({
    apiFetch: (...args: any[]) => apiFetch(...args),
    fetchList: (...args: any[]) => fetchList(...args),
    qs: (params: Record<string, unknown>) => {
        const pairs = Object.entries(params)
            .filter(([, value]) => value !== undefined && value !== null && value !== '')
            .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
        return pairs.length ? `?${pairs.join('&')}` : '';
    },
    GRADE_POINTS: {},
    mapCourseOffering: (row: any) => row,
    mapRegistration: (row: any) => row,
}));

import { getProgrammeCourses, saveProgrammeCourse } from '../services/api/academicService';

describe('programme course API helpers', () => {
    beforeEach(() => {
        apiFetch.mockReset();
        fetchList.mockReset();
    });

    it('keeps curriculum rows scoped to the selected programme', async () => {
        fetchList.mockResolvedValueOnce([
            { id: '1', programme: 'P1', course: 'C1', levelId: 100, semesterNumber: 1, isCompulsory: true },
            { id: '2', programme: 'P2', course: 'C2', levelId: 100, semesterNumber: 1, isCompulsory: true },
        ]);

        const rows = await getProgrammeCourses('P1');

        expect(fetchList).toHaveBeenCalledWith('/programme-courses/?programme=P1');
        expect(rows).toMatchObject([
            { id: '1', programmeId: 'P1', courseId: 'C1', levelId: 100, semesterNumber: 1, isCompulsory: true },
        ]);
    });

    it('returns the saved backend row so the UI keeps the real id', async () => {
        apiFetch.mockResolvedValueOnce({
            id: '42',
            programme: 'P1',
            course: 'C1',
            levelId: 100,
            semesterNumber: 1,
            isCompulsory: true,
        });

        const saved = await saveProgrammeCourse({
            programmeId: 'P1',
            courseId: 'C1',
            levelId: 100,
            semesterNumber: 1,
            isCompulsory: true,
        });

        expect(apiFetch).toHaveBeenCalledWith('/programme-courses/', {
            method: 'POST',
            body: JSON.stringify({
                programmeId: 'P1',
                courseId: 'C1',
                levelId: 100,
                semesterNumber: 1,
                isCompulsory: true,
            }),
        });
        expect(saved.id).toBe('42');
        expect(saved.programmeId).toBe('P1');
        expect(saved.courseId).toBe('C1');
    });
});
