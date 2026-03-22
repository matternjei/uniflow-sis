
import { doc, setDoc, deleteDoc, getDocs, collection, query, serverTimestamp, updateDoc, getDoc } from "firebase/firestore";
import { db, authReady } from "../firebaseConfig";
import { CourseType } from "../types";

/**
 * COURSE MOUNTING ID SCHEMA
 * Schema: ${academicYear}_${semester}_${courseCode}
 * Example: 2023_2024_1_HAP111
 *
 * Robust sanitization ensures consistency across different data entry methods.
 */
export const getMountId = (academicYear: string, semester: string, courseCode: string): string => {
  // 1. Sanitize Year: Convert separators (/, -, space) to underscores
  // Example: "2023/2024" -> "2023_2024"
  const sanitizedYear = academicYear.replace(/[\/\s\-]/g, '_');

  // 2. Sanitize Semester: Keep only numeric values
  const sanitizedSem = semester.replace(/[^0-9]/g, '');

  // 3. Sanitize Course Code: Remove all non-alphanumeric characters
  // Example: "HAP 111" -> "HAP111"
  const sanitizedCode = courseCode.replace(/[^a-zA-Z0-9]/g, '');

  // 4. Combine and force uppercase for database uniformity
  return `${sanitizedYear}_${sanitizedSem}_${sanitizedCode}`.toUpperCase();
};

export const mountCourseInstance = async (
  academicYear: string,
  semester: string,
  courseId: string,
  type: CourseType,
  tutorId: string = "",
  programmeId: string = ""
) => {
  await authReady;

  // Resolve official code from Firestore course catalog
  let code = courseId;
  try {
    const courseDoc = await getDoc(doc(db, "courses", courseId));
    if (courseDoc.exists()) {
      const data = courseDoc.data();
      code = data?.course?.code || data?.code || courseId;
    }
  } catch {
    // Fall through with courseId as code
  }

  const mountId = getMountId(academicYear, semester, code);

  await setDoc(doc(db, "mounted_courses", mountId), {
    academicYear,
    semester,
    courseId,
    courseCode: code,
    type,
    tutorId,
    programmeId,
    status: 'OPEN',
    mountedAt: serverTimestamp()
  }, { merge: true });

  return mountId;
};

/**
 * Updates the assigned tutor for a specific mounted course instance.
 */
export const assignTutorToMountedCourse = async (mountId: string, tutorId: string) => {
    await authReady;
    const ref = doc(db, "mounted_courses", mountId);
    await updateDoc(ref, { 
        tutorId,
        assignedAt: serverTimestamp()
    });
};

export const unmountCourseInstance = async (mountId: string) => {
  await authReady;
  await deleteDoc(doc(db, "mounted_courses", mountId));
};

export const fetchMountedInstances = async () => {
  await authReady;
  const snap = await getDocs(collection(db, "mounted_courses"));
  const instances: any[] = [];
  snap.forEach(d => instances.push({ id: d.id, ...d.data() }));
  return instances;
};

export const fetchMountedMetadata = async () => {
    await authReady;
    const instances = await fetchMountedInstances();
    
    const ids: string[] = [];
    const types: Record<string, CourseType> = {};
    const assignments: Record<string, string> = {};
    const yearMap: Record<string, string> = {};

    instances.forEach(inst => {
        ids.push(inst.courseId);
        types[inst.courseId] = inst.type;
        assignments[inst.id] = inst.tutorId; // Map tutor by MOUNT ID not course ID
        yearMap[inst.courseId] = inst.academicYear;
    });

    return { ids, types, assignments, yearMap, instances };
};
