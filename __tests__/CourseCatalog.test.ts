import { describe, expect, it } from 'vitest';

import {
  buildCourseProgrammeMap,
  COURSE_CATALOG_PAGE_SIZE,
  filterCourseCatalog,
  paginateCourseCatalog,
} from '../pages/CourseCatalog';
import type { CourseOffering, Programme, ProgrammeCourse } from '../types';

function course(index: number, department = 'Nursing'): CourseOffering {
  return {
    id: `course-${index}`,
    course: {
      code: `NSG ${String(index).padStart(3, '0')}`,
      title: `Nursing Course ${index}`,
      credits: 3,
      department,
    },
    tutorId: '',
    tutorName: 'Unassigned',
    semester: '1',
    year: 2026,
    enrolled: 0,
    capacity: 120,
    schedule: '',
    type: 'CORE',
  };
}

describe('CourseCatalog filtering and pagination', () => {
  it('builds programme mapping tags per course', () => {
    const programmes: Programme[] = [
      {
        id: '1',
        name: 'Diploma in Registered General Nursing',
        awardType: 'DIPLOMA',
        durationYears: 3,
        departmentId: '1',
        totalCreditsRequired: 120,
        minCGPAForGraduation: 1.5,
      },
      {
        id: '2',
        name: 'BSc in Registered General Nursing',
        awardType: 'BSC',
        durationYears: 4,
        departmentId: '1',
        totalCreditsRequired: 120,
        minCGPAForGraduation: 1.5,
      },
    ];
    const programmeCourses: ProgrammeCourse[] = [
      { id: 'pc-1', programmeId: '1', courseId: 'course-1', levelId: 100, semesterNumber: 1, isCompulsory: true },
      { id: 'pc-2', programmeId: '2', courseId: 'course-1', levelId: 100, semesterNumber: 2, isCompulsory: true },
    ];

    expect(buildCourseProgrammeMap(programmeCourses, programmes)['course-1']).toEqual([
      'BSc in Registered General Nursing · L100/S2',
      'Diploma in Registered General Nursing · L100/S1',
    ]);
  });

  it('filters by code, title, department, or programme without mutating search state', () => {
    const courses = [
      course(1, 'Nursing'),
      course(2, 'Midwifery'),
      { ...course(3, 'Public Health'), course: { ...course(3).course, title: 'Anatomy Basics', department: 'Public Health' } },
    ];
    const programmeMap = {
      'course-2': ['BSc in Registered General Nursing · L100/S1'],
    };

    expect(filterCourseCatalog(courses, 'nsg 001')).toHaveLength(1);
    expect(filterCourseCatalog(courses, 'anatomy')[0].course.title).toBe('Anatomy Basics');
    expect(filterCourseCatalog(courses, 'midwifery')[0].course.department).toBe('Midwifery');
    expect(filterCourseCatalog(courses, 'bsc', programmeMap)[0].id).toBe('course-2');
  });

  it('paginates large catalog results with a bounded safe page', () => {
    const courses = Array.from({ length: 60 }, (_, index) => course(index + 1));

    const firstPage = paginateCourseCatalog(courses, 1);
    expect(firstPage.visibleCourses).toHaveLength(COURSE_CATALOG_PAGE_SIZE);
    expect(firstPage.totalPages).toBe(3);

    const lastPage = paginateCourseCatalog(courses, 999);
    expect(lastPage.safePage).toBe(3);
    expect(lastPage.visibleCourses).toHaveLength(10);
  });
});
