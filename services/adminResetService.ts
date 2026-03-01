import { 
    collection, 
    getDocs, 
    query, 
    where, 
    writeBatch, 
    doc,
    updateDoc
} from "firebase/firestore";
import { db, authReady } from "../firebaseConfig";
import { UserRole } from "../types";

/**
 * HELPER: Delete all documents in a collection via batch
 */
const wipeCollection = async (collectionName: string, batch: any) => {
    const snap = await getDocs(collection(db, collectionName));
    snap.forEach((d) => {
        batch.delete(d.ref);
    });
    return snap.size;
};

/**
 * OPTION A: Clear Student Activity
 * Wipes temporal data (Mounts, Regs, Results) and resets student profile flags.
 */
export const performActivityReset = async () => {
    await authReady;
    const batch = writeBatch(db);

    // 1. Wipe Activity Collections
    const counts = {
        mounts: await wipeCollection("mounted_courses", batch),
        registrations: await wipeCollection("registrations", batch),
        results: await wipeCollection("results", batch),
        assessments: await wipeCollection("tutor_assessments", batch)
    };

    // 2. Reset Student Profile Flags
    const studentsQuery = query(collection(db, "users"), where("role", "==", UserRole.STUDENT));
    const studentSnap = await getDocs(studentsQuery);
    
    studentSnap.forEach((d) => {
        batch.update(d.ref, {
            isRegistered: false,
            coursesRegistered: [],
            cgpa: 0, 
            failedCoursesCount: 0
        });
    });

    // 3. Reset Academic Deadline
    // We clear the close date so the "Expired" UI doesn't show after a wipe.
    const configRef = doc(db, "system_settings", "academic_config");
    batch.update(configRef, { 
        registrationCloseDate: "",
        isOpen: false // Close portal by default after a wipe
    });

    await batch.commit();

    // 4. Clear Local Storage Caches
    const storedUsers = localStorage.getItem('uniflow_all_users');
    if (storedUsers) {
        const users = JSON.parse(storedUsers);
        const updatedUsers = users.map((u: any) => {
            if (u.role === UserRole.STUDENT) {
                return { ...u, isRegistered: false, coursesRegistered: [], cgpa: 0, failedCoursesCount: 0 };
            }
            return u;
        });
        localStorage.setItem('uniflow_all_users', JSON.stringify(updatedUsers));
    }

    return { ...counts, studentsReset: studentSnap.size };
};

/**
 * OPTION B: Full Academic Reset
 * Wipes everything from Option A + the base Course Catalog.
 */
export const performFullAcademicReset = async () => {
    await authReady;
    
    // First, clear all activity (includes cleaning academic_config deadline)
    const activityReport = await performActivityReset();
    
    const batch = writeBatch(db);
    
    // Wipe Base Catalog
    const courseCount = await wipeCollection("courses", batch);
    
    // Wipe Schedules
    const scheduleCount = await wipeCollection("schedules", batch);

    // Wipe Service Requests
    const requestCount = await wipeCollection("service_requests", batch);

    await batch.commit();
    
    return {
        ...activityReport,
        catalogDeleted: courseCount,
        schedulesDeleted: scheduleCount,
        requestsDeleted: requestCount
    };
};
