
import { CourseType } from "../types";
import * as django from "./api";

/**
 * COURSE MOUNTING ID SCHEMA (kept for client-side matching/display)
 * Schema: ${academicYear}_${semester}_${courseCode}
 * Example: 2023_2024_1_HAP111
 */
export const getMountId = (academicYear: string, semester: string, courseCode: string): string => {
  const sanitizedYear = academicYear.replace(/[\/\s\-]/g, '_');
  const sanitizedSem = semester.replace(/[^0-9]/g, '');
  const sanitizedCode = courseCode.replace(/[^a-zA-Z0-9]/g, '');
  return `${sanitizedYear}_${sanitizedSem}_${sanitizedCode}`.toUpperCase();
};

export const mountCourseInstance = async (
  academicYear: string,
  semester: string,
  courseId: string,
  type: CourseType,
  tutorId: string = "",
  programmeId: string = "",
  level: number = 100
) => {
  // Parse year from academicYear string (e.g. "2023/2024" → 2023)
  const yearNum = parseInt(academicYear.replace(/[\/\s\-]/g, '_').split('_')[0], 10) || new Date().getFullYear();

  const offering = await django.createCourseOffering({
    course: courseId,
    semester,
    year: yearNum,
    type,
    level,
    tutor: tutorId || null,
    programme_id: programmeId,
  });

  return offering.id;
};

/**
 * Updates the assigned tutor for a specific mounted course instance.
 */
export const assignTutorToMountedCourse = async (mountId: string, tutorId: string) => {
  await django.updateCourseOffering(mountId, { tutor: tutorId || null });
};

export const unmountCourseInstance = async (mountId: string) => {
  await django.deleteCourseOffering(mountId);
};

export const fetchMountedInstances = async () => {
  const offerings = await django.getCourseOfferings();
  return offerings.map(o => {
    const year = (o as any).year as number | undefined;
    const coursePk = (o as any).coursePk;
    return {
      ...o,
      id: o.id,
      courseId: coursePk != null ? String(coursePk) : o.id,
      courseCode: o.course?.code || '',
      academicYear: year ? `${year}/${year + 1}` : '',
      semester: String((o as any).semester || ''),
      type: (o as any).type || 'CORE',
      level: (o as any).level || 100,
      tutorId: o.tutorId || '',
      programmeId: (o as any).programmeId || (o as any).programme_id || '',
      status: 'OPEN',
    };
  });
};

export const fetchMountedMetadata = async () => {
  const instances = await fetchMountedInstances();

  const ids: string[] = [];
  const types: Record<string, CourseType> = {};
  const assignments: Record<string, string> = {};
  const yearMap: Record<string, string> = {};

  instances.forEach(inst => {
    ids.push(inst.courseId);
    types[inst.courseId] = inst.type as CourseType;
    assignments[inst.id] = inst.tutorId;
    yearMap[inst.courseId] = inst.academicYear;
  });

  return { ids, types, assignments, yearMap, instances };
};
