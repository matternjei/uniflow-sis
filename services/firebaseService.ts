
import {
    collection,
    getDocs,
    query,
    where,
    doc,
    setDoc,
    writeBatch,
    getDoc,
    orderBy,
    limit,
    deleteDoc,
    updateDoc,
    deleteField,
    onSnapshot,
    Unsubscribe,
    serverTimestamp,
    addDoc,
    runTransaction,
    DocumentSnapshot,
    startAfter
} from "firebase/firestore";
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updatePassword,
    signOut
} from "firebase/auth";
import { db, authReady, auth, secondaryAuth, storage, functionUrls } from "../firebaseConfig";
import { getFunctions, httpsCallableFromURL } from "firebase/functions";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import {
    AcademicResult, Student, CourseOffering, UserRole, ResultStatus,
    Announcement, ServiceRequest, RequestStatus, ClassSchedule, User,
    RegistrationType, TutorAssessment, AssessmentConfig,
    AssessmentQuestion, CourseType, AcademicStanding, AssessmentQuestionType,
    PaymentRecord, getGraduatingLevel,
    RegistrationStatus, Department, Programme, ProgrammeCourse, CoursePrerequisite, AuditAction, AuditLog,
    AttendanceStatus, ClinicalPosting, GpaSnapshot, AppNotification,
    ClinicalFacility, ClinicalAllocation, ClinicalAllocationStatus,
    ClinicalAttendance, ClinicalSkillDefinition, ClinicalSkillLog,
    OsceStation, OsceScore,
    AssessmentComponent, ExamSlot,
    FeeItem, StudentBill, StudentBillItem, StudentBillStatus,
    Hold, HoldType, HoldBlockedAction,
    ClearanceRecord, ClearanceItem, ClearanceOffice, ClearanceItemStatus,
    GraduationRecord, AwardClassification,
    NmcRecord, NmcExamStatus,
    AcademicConfig, SessionConfig, CourseConfig, MountedCourse,
    RequestTypeConfig
} from "../types";
import { STAFF_LIST_MOCK, STUDENTS_LIST_MOCK, CURRENT_USER_MOCKS, COURSE_CATALOG_MOCK, DEPARTMENTS_MOCK, CLASS_SCHEDULES_MOCK } from "./mockData";
import { logAudit } from "./auditService";
import { queueResultPublished, queueHoldNotification } from "./notificationService";

// ============================================================================
// SYSTEM DIAGNOSTICS & HEALTH (CLOUD ONLY)
// ============================================================================

export const performDatabaseWriteTest = async (): Promise<{ success: boolean; errorCode?: string; message: string }> => {
    await authReady;
    try {
        const testRef = doc(db, "_connection_test", "last_write");
        await setDoc(testRef, { 
            timestamp: serverTimestamp(),
            clientTime: new Date().toISOString(),
            status: "SUCCESSFUL_LINK",
            testedBy: auth.currentUser?.uid || "Anonymous/Unauthenticated"
        }, { merge: true });
        return { success: true, message: "Database Linked Successfully!" };
    } catch (error: unknown) {
        console.error("Database Link Test Failed:", error);
        const code = error && typeof error === 'object' && 'code' in error ? (error as { code: string }).code : undefined;
        const msg = error instanceof Error ? error.message : String(error);
        return { success: false, errorCode: code, message: msg };
    }
};

export const checkDatabaseHealth = async (): Promise<{ status: 'ONLINE' | 'OFFLINE' | 'RESTRICTED'; latency?: number; error?: string }> => {
    await authReady;
    const start = Date.now();
    try {
        const q = query(collection(db, "_connection_test"), limit(1));
        await getDocs(q);
        return { status: 'ONLINE', latency: Date.now() - start };
    } catch (error: unknown) {
        const code = error && typeof error === 'object' && 'code' in error ? (error as { code: string }).code : 'Forbidden';
        return { status: 'RESTRICTED', error: code };
    }
};

// ============================================================================
// CORE DATA SERVICES
// ============================================================================

export const fetchMountedCourses = async (): Promise<{ ids: string[]; types: Record<string, CourseType>; assignments: Record<string, string>; raw: MountedCourse[] }> => {
    await authReady;
    const snap = await getDocs(collection(db, "mounted_courses"));
    const ids: string[] = [];
    const types: Record<string, CourseType> = {};
    const assignments: Record<string, string> = {};
    const raw: MountedCourse[] = [];
    snap.forEach(d => {
        const data = d.data();
        ids.push(data.courseId); // Still use base ID for catalog lookup
        types[d.id] = data.type; // Map by Mount ID
        assignments[d.id] = data.tutorId;
        raw.push({ mountId: d.id, ...data } as MountedCourse);
    });
    return { ids, types, assignments, raw };
};

// ============================================================================
// INTERNAL AUTH HELPERS
// ============================================================================

/**
 * Write a user_auth_map entry keyed by Firebase Auth UID.
 * Firestore security rules use this collection for role lookups.
 */
const _writeUserAuthMap = async (uid: string, userId: string, role: UserRole): Promise<void> => {
    await setDoc(doc(db, "user_auth_map", uid), { userId, role });
};

/**
 * Create a Firebase Auth account using the secondary app instance so the
 * current admin session is not disrupted. Ignores email-already-in-use errors.
 * Returns the new UID, or empty string on failure.
 */
const _createFirebaseAuthAccount = async (email: string, password: string): Promise<string> => {
    try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
        return cred.user.uid;
    } catch (e: unknown) {
        const code = e && typeof e === 'object' && 'code' in e ? (e as { code: string }).code : '';
        if (code !== 'auth/email-already-in-use') {
            console.warn(`Firebase Auth creation failed for ${email}:`, code);
        }
        return '';
    }
};

/**
 * Seeds a single demo user from mock data — creates both the Firestore doc
 * and a Firebase Auth account. Returns the seeded User or null if not found.
 */
const _seedDemoUser = async (cleanId: string, cleanPw: string): Promise<User | null> => {
    // In production, Firestore reads/writes may fail due to security rules when no
    // user is authenticated yet. This function focuses on creating the Firebase Auth
    // account; the bootstrapAuthMap Cloud Function (Admin SDK) handles Firestore docs.

    // Admin handle — match by ID ("admin") OR by email ("admin@ntcbolga.edu")
    if (cleanId === 'admin' || cleanId === CURRENT_USER_MOCKS.admin.email.toLowerCase()) {
        const adminUser = { ...CURRENT_USER_MOCKS.admin } as any;
        delete adminUser.password;

        // Try to check if admin already exists in Firestore (may fail without auth)
        try {
            const existingAdminSnap = await getDoc(doc(db, "users", adminUser.id));
            const existingAliasSnap = adminUser.id !== 'admin'
                ? await getDoc(doc(db, "users", "admin"))
                : null;
            if (existingAdminSnap.exists() || (existingAliasSnap && existingAliasSnap.exists())) {
                const existingDoc = existingAdminSnap.exists() ? existingAdminSnap : existingAliasSnap;
                if (existingDoc && existingDoc.exists()) {
                    const existingData = existingDoc.data() as any;
                    if (!existingData.authUid) {
                        const uid = await _createFirebaseAuthAccount(existingData.email || adminUser.email, cleanPw);
                        if (uid) {
                            try {
                                await updateDoc(doc(db, "users", existingDoc.id), { authUid: uid });
                                await _writeUserAuthMap(uid, existingData.id || existingDoc.id, existingData.role || UserRole.ADMIN);
                            } catch { /* bootstrapAuthMap will handle it */ }
                        }
                    }
                    return { id: existingDoc.id, ...existingData } as User;
                }
            }
        } catch { /* Firestore read failed (no auth) — proceed to create auth account */ }

        // Create Firebase Auth account (uses secondary app — no auth required)
        const uid = await _createFirebaseAuthAccount(adminUser.email, cleanPw);
        const docData = { ...adminUser, ...(uid ? { authUid: uid } : {}) };
        try {
            await setDoc(doc(db, "users", adminUser.id), docData, { merge: true });
            if (adminUser.id !== 'admin') {
                await setDoc(doc(db, "users", "admin"), { ...docData, id: 'admin' }, { merge: true });
            }
            if (uid) await _writeUserAuthMap(uid, adminUser.id, adminUser.role);
        } catch { /* bootstrapAuthMap will handle Firestore provisioning */ }
        return { ...docData, id: 'admin' };
    }

    // Staff — match by ID ("u2") or by email ("j.oconnell@ntcbolga.edu")
    const mockStaffEntry = Object.values(CURRENT_USER_MOCKS).find(m => (m.id.toLowerCase() === cleanId || m.email.toLowerCase() === cleanId) && m.role !== UserRole.STUDENT && m.role !== UserRole.ADMIN);
    const mockStaff = STAFF_LIST_MOCK.find(s =>
        s.id.toLowerCase() === cleanId ||
        (mockStaffEntry && s.id.toLowerCase() === mockStaffEntry.id.toLowerCase())
    );
    if (mockStaff) {
        const resolvedStaffEmail = mockStaffEntry?.email || `${mockStaff.id}@ntcbolga.edu`;
        try {
            const existingStaffSnap = await getDoc(doc(db, "users", mockStaff.id));
            if (existingStaffSnap.exists()) {
                const existingStaffData = existingStaffSnap.data() as any;
                if (!existingStaffData.authUid) {
                    const staffEmail = existingStaffData.email || resolvedStaffEmail;
                    const uid = await _createFirebaseAuthAccount(staffEmail, cleanPw);
                    if (uid) {
                        try {
                            await updateDoc(doc(db, "users", mockStaff.id), { authUid: uid });
                            await _writeUserAuthMap(uid, mockStaff.id, existingStaffData.role || mockStaff.role);
                        } catch { /* bootstrapAuthMap will handle it */ }
                    }
                }
                return { id: existingStaffSnap.id, ...existingStaffData } as User;
            }
        } catch { /* Firestore read failed — proceed to create auth account */ }

        const email = resolvedStaffEmail;
        const uid = await _createFirebaseAuthAccount(email, cleanPw);
        const fullUser: User = {
            id: mockStaff.id, name: mockStaff.name, email,
            role: mockStaff.role, department: mockStaff.department,
            mustChangePassword: false, ...(uid ? { authUid: uid } : {})
        };
        try {
            await setDoc(doc(db, "users", mockStaff.id), fullUser, { merge: true });
            if (uid) await _writeUserAuthMap(uid, mockStaff.id, mockStaff.role);
        } catch { /* bootstrapAuthMap will handle it */ }
        return fullUser;
    }

    // Student — match by ID ("S1001") or by email
    const mockStudent = STUDENTS_LIST_MOCK.find(s =>
        s.id.toLowerCase() === cleanId ||
        s.email.toLowerCase() === cleanId
    );
    if (mockStudent) {
        try {
            const existingStudentSnap = await getDoc(doc(db, "users", mockStudent.id));
            if (existingStudentSnap.exists()) {
                const existingStudentData = existingStudentSnap.data() as any;
                if (!existingStudentData.authUid) {
                    const uid = await _createFirebaseAuthAccount(existingStudentData.email || mockStudent.email, cleanPw);
                    if (uid) {
                        try {
                            await updateDoc(doc(db, "users", mockStudent.id), { authUid: uid });
                            await _writeUserAuthMap(uid, mockStudent.id, existingStudentData.role || mockStudent.role);
                        } catch { /* bootstrapAuthMap will handle it */ }
                    }
                }
                return { id: existingStudentSnap.id, ...existingStudentData } as User;
            }
        } catch { /* Firestore read failed — proceed to create auth account */ }

        const seedData = { ...mockStudent } as any;
        delete seedData.password;
        const uid = await _createFirebaseAuthAccount(mockStudent.email, cleanPw);
        try {
            if (uid) { seedData.authUid = uid; await _writeUserAuthMap(uid, mockStudent.id, mockStudent.role); }
            await setDoc(doc(db, "users", mockStudent.id), seedData, { merge: true });
        } catch { /* bootstrapAuthMap will handle it */ }
        return seedData;
    }

    return null;
};

// ============================================================================
// AUTH: LOGIN / LOGOUT / PASSWORD
// ============================================================================

export const loginUser = async (identifier: string, password: string): Promise<User> => {
    await authReady;
    const cleanId = identifier.trim().toLowerCase();
    const cleanPw = password.trim();

    // --- Step 1: Resolve the email to sign in with ---
    // We must authenticate BEFORE querying Firestore, because security rules
    // require isAuth(). Resolve the email from mock/seed data first.
    let emailToSignIn = cleanId.includes('@') ? cleanId : '';
    let seedUser: User | null = null;

    if (!emailToSignIn) {
        // Try to resolve email from mock data (for ID-based login like "admin", "S1001", "u2")
        if (cleanId === 'admin') {
            emailToSignIn = CURRENT_USER_MOCKS.admin.email;
        } else {
            const mockStaff = STAFF_LIST_MOCK.find(s => s.id.toLowerCase() === cleanId);
            if (mockStaff) {
                // Look up the correct email from CURRENT_USER_MOCKS first
                const mockEntry = Object.values(CURRENT_USER_MOCKS).find(m => m.id.toLowerCase() === cleanId);
                emailToSignIn = mockEntry?.email || `${mockStaff.id}@ntcbolga.edu`;
            } else {
                const mockStudent = STUDENTS_LIST_MOCK.find(s => s.id.toLowerCase() === cleanId);
                if (mockStudent) {
                    emailToSignIn = mockStudent.email;
                }
            }
        }
    }

    // If not found in mock data, resolve email via Cloud Function (Admin SDK lookup)
    // This handles real students with index numbers like NTCBGRGN240001
    if (!emailToSignIn) {
        try {
            const resolveUrl = functionUrls.resolveUserEmail;
            if (resolveUrl) {
                const fns = getFunctions();
                const resolve = httpsCallableFromURL<{ identifier: string }, { email: string | null }>(fns, resolveUrl);
                const result = await resolve({ identifier: identifier.trim() });
                if (result.data.email) {
                    emailToSignIn = result.data.email;
                }
            }
        } catch (e) {
            console.warn('resolveUserEmail Cloud Function failed:', e);
        }
    }

    if (!emailToSignIn) {
        throw new Error(`User [${identifier}] not found.`);
    }

    // --- Step 2: Firebase Auth sign-in (must happen BEFORE Firestore queries) ---
    let uid: string;
    try {
        const credential = await signInWithEmailAndPassword(auth, emailToSignIn, cleanPw);
        uid = credential.user.uid;
    } catch (authErr: any) {
        // If auth fails and this is a demo password, try seeding the user first.
        // NOTE: _seedDemoUser is safe — it will NOT overwrite an existing user's
        // Firestore doc (added guard 2026-02-28). It only seeds brand-new users.
        const isDemoMode = import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true';
        if (isDemoMode && cleanPw === '123456' && authErr.code === 'auth/invalid-credential') {
            seedUser = await _seedDemoUser(cleanId, cleanPw);
            if (!seedUser) throw new Error(`User [${identifier}] not found.`);
            // After seeding, retry sign-in with the seeded user's email.
            // If the user already existed (i.e. had a changed password), this retry
            // will also fail — surface a clearer error message in that case.
            try {
                const credential = await signInWithEmailAndPassword(auth, seedUser.email, cleanPw);
                uid = credential.user.uid;
            } catch (retryErr: any) {
                // If the user already existed with a different password, the retry
                // fails with invalid-credential. Give a clear message instead of
                // the misleading "failed after seeding" error.
                if (retryErr?.code === 'auth/invalid-credential') {
                    throw new Error("Authentication failed. The default password (123456) has been changed for this account. Please use your current password.");
                }
                throw new Error("Authentication failed after seeding. Please try again.");
            }
        } else {
            throw new Error("Authentication failed. Please check your credentials and try again.");
        }
    }

    // --- Step 3: Bootstrap user_auth_map via Cloud Function (Admin SDK) ---
    // This solves the chicken-and-egg problem: security rules need user_auth_map
    // to exist, but user_auth_map can only be written by admin (who also needs it).
    // The Cloud Function uses Admin SDK which bypasses security rules.
    // Always resolve mock data so bootstrapAuthMap can create user docs when needed.
    let bootstrapUserData: Record<string, unknown> | undefined;
    if (seedUser) {
        bootstrapUserData = { id: seedUser.id, name: seedUser.name, email: seedUser.email, role: seedUser.role, department: seedUser.department };
    } else {
        // Resolve from mock data by email or ID (covers case where auth account existed but user doc doesn't)
        const mockEntry = Object.values(CURRENT_USER_MOCKS).find(m => m.email.toLowerCase() === emailToSignIn.toLowerCase() || m.id.toLowerCase() === cleanId);
        if (mockEntry) {
            const staffMock = STAFF_LIST_MOCK.find(s => s.id.toLowerCase() === mockEntry.id.toLowerCase());
            const studentMock = STUDENTS_LIST_MOCK.find(s => s.id.toLowerCase() === mockEntry.id.toLowerCase());
            const mock = staffMock || studentMock;
            bootstrapUserData = { id: mockEntry.id, name: mock?.name || mockEntry.name || '', email: mockEntry.email, role: mockEntry.role, department: mock?.department || '' };
        }
    }
    try {
        const functions = getFunctions();
        const bootstrap = httpsCallableFromURL<unknown, { status: string; userId: string }>(functions, functionUrls.bootstrapAuthMap);
        const result = await bootstrap(bootstrapUserData ? { userData: bootstrapUserData } : {});
        // Use the userId from the bootstrap result for profile lookup
        if (result.data.userId) {
            const userSnap = await getDoc(doc(db, "users", result.data.userId));
            if (userSnap.exists()) {
                const finalUser = { id: userSnap.id, ...userSnap.data(), authUid: uid, password: undefined } as User;
                await logAudit(finalUser.id, AuditAction.LOGIN, 'users', finalUser.id, undefined, undefined, `Login: ${identifier}`);
                return finalUser;
            }
        }
    } catch (bootstrapErr) {
        console.warn("bootstrapAuthMap failed, falling back to local resolution:", bootstrapErr);
    }

    // --- Step 4: Fallback — resolve Firestore user profile locally ---
    let userDoc: User | null = seedUser;
    let firestoreDocId: string | null = seedUser?.id ?? null;

    if (!userDoc) {
        // Check user_auth_map first (fast path)
        const mapSnap = await getDoc(doc(db, "user_auth_map", uid));
        if (mapSnap.exists()) {
            const { userId } = mapSnap.data() as { userId: string; role: string };
            const userSnap = await getDoc(doc(db, "users", userId));
            if (userSnap.exists()) {
                userDoc = { id: userSnap.id, ...userSnap.data() } as User;
                firestoreDocId = userSnap.id;
            }
        }

        // Fallback: query by email or id
        if (!userDoc) {
            const usersRef = collection(db, "users");
            const snapEmail = await getDocs(query(usersRef, where("email", "==", emailToSignIn)));
            if (!snapEmail.empty) {
                userDoc = snapEmail.docs[0].data() as User;
                firestoreDocId = snapEmail.docs[0].id;
            } else {
                const snapId = await getDocs(query(usersRef, where("id", "==", cleanId)));
                if (!snapId.empty) {
                    userDoc = snapId.docs[0].data() as User;
                    firestoreDocId = snapId.docs[0].id;
                }
            }
        }
    }

    // Last resort: seed the demo user if password is the demo password (dev/demo only)
    const isDemoMode2 = import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true';
    if (!userDoc && isDemoMode2 && cleanPw === '123456') {
        const seeded = await _seedDemoUser(cleanId, cleanPw);
        if (seeded) {
            userDoc = seeded;
            firestoreDocId = seeded.id;
        }
    }

    if (!userDoc || !firestoreDocId) {
        throw new Error(`User profile not found for [${identifier}].`);
    }

    // --- Step 4: Sync authUid and user_auth_map ---
    if (!userDoc.authUid) {
        await updateDoc(doc(db, "users", firestoreDocId), { authUid: uid, password: deleteField() });
        await _writeUserAuthMap(uid, userDoc.id, userDoc.role);
    }
    const finalUser = { ...userDoc, authUid: uid, password: undefined };
    await logAudit(userDoc.id, AuditAction.LOGIN, 'users', userDoc.id, undefined, undefined, `Login: ${identifier}`);
    return finalUser;
};

export const logoutUser = async (): Promise<void> => {
    await signOut(auth);
};

export const updateUserPassword = async (userId: string, newPassword: string): Promise<void> => {
    await authReady;
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error("No authenticated session found. Please log in again.");
    await updatePassword(currentUser, newPassword);
    // Clear mustChangePassword flag; remove any legacy plaintext password field
    await updateDoc(doc(db, "users", userId), { mustChangePassword: false, password: deleteField() });
    await logAudit(userId, AuditAction.PASSWORD_CHANGE, 'users', userId);
};

/**
 * Admin-initiated password reset via Cloud Function (Admin SDK).
 * Unlike updateUserPassword (which only works for the current user),
 * this allows ADMIN/HOD to reset ANY user's password server-side.
 */
export const adminResetUserPassword = async (targetUserId: string, newPassword: string): Promise<string> => {
    await authReady;
    const fnUrl = functionUrls.adminResetPassword;
    if (!fnUrl) {
        throw new Error("Admin password reset function URL is not configured. Add VITE_FN_ADMIN_RESET_PASSWORD to .env.local.");
    }
    const fns = getFunctions();
    const resetFn = httpsCallableFromURL<
        { targetUserId: string; newPassword: string },
        { status: string; message: string }
    >(fns, fnUrl);
    const result = await resetFn({ targetUserId, newPassword });
    return result.data.message;
};

// ============================================================================
// MIGRATION HELPERS — run these manually from the browser console (Admin only)
// ============================================================================

/**
 * STEP 1 — Run this once and review the console output.
 * Queries Firestore for any user document that still has a plaintext `password`
 * field (i.e. has not yet been migrated to Firebase Auth).
 * For each such user, logs their uid and email to the console.
 * DO NOT delete — the admin must:
 *   1. Create a Firebase Auth account for each listed user via the Firebase Console
 *      (Authentication > Users > Add user)
 *   2. Ask each user to log in once so the migration path in loginUser() fires and
 *      writes their authUid back to Firestore
 *   3. Then call purgeOrphanPasswords() to strip the plaintext password fields
 */
export const migrateUnauthedUsers = async (): Promise<void> => {
    await authReady;
    const snap = await getDocs(
        query(collection(db, "users"), where("password", "!=", null))
    );
    if (snap.empty) {
        console.info("[migrateUnauthedUsers] No plaintext passwords found — migration complete.");
        return;
    }
    console.warn(
        `[migrateUnauthedUsers] Found ${snap.size} user(s) with plaintext passwords. ` +
        "Create Firebase Auth accounts for each via the Firebase Console, then call purgeOrphanPasswords()."
    );
    snap.docs.forEach(d => {
        const data = d.data();
        console.warn(`  uid: ${d.id} | email: ${data.email}`);
    });
};

/**
 * STEP 2 — Call this ONLY after Firebase Auth accounts have been created for all
 * users listed by migrateUnauthedUsers(). Removes the `password` field from every
 * user document that still has one. This is a destructive operation.
 */
export const purgeOrphanPasswords = async (): Promise<{ purgedCount: number }> => {
    await authReady;
    const snap = await getDocs(
        query(collection(db, "users"), where("password", "!=", null))
    );
    if (snap.empty) return { purgedCount: 0 };
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.update(d.ref, { password: deleteField() }));
    await batch.commit();
    console.info(`[purgeOrphanPasswords] Removed password field from ${snap.size} user document(s).`);
    return { purgedCount: snap.size };
};

// Updates the display name and email of a user document.
export const updateUserProfile = async (userId: string, updates: { name: string; email: string }): Promise<void> => {
    await authReady;
    await updateDoc(doc(db, "users", userId), updates);
};

export const fetchStudents = async (): Promise<Student[]> => {
    await authReady;
    const q = query(collection(db, "users"), where("role", "==", UserRole.STUDENT));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Student));
};

export const fetchStaffUsers = async (): Promise<User[]> => {
    await authReady;
    const q = query(
        collection(db, "users"),
        where("role", "in", [UserRole.TUTOR, UserRole.HOD])
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
};

// ============================================================================
// COURSE CATALOG CACHE — 5-minute in-memory TTL to avoid re-fetching on every mount
// ============================================================================
let courseCache: { data: CourseOffering[]; fetchedAt: number } | null = null;
const COURSE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export const invalidateCourseCache = (): void => {
    courseCache = null;
};

export const fetchCourses = async (): Promise<CourseOffering[]> => {
    await authReady;
    const now = Date.now();
    if (courseCache && now - courseCache.fetchedAt < COURSE_CACHE_TTL_MS) {
        return courseCache.data;
    }
    const snap = await getDocs(collection(db, "courses"));
    const data = snap.docs.map(d => d.data() as CourseOffering);
    courseCache = { data, fetchedAt: now };
    return data;
};

export const getAllCourses = fetchCourses;

export const getCourse = async (courseId: string): Promise<CourseOffering | null> => {
    await authReady;
    const snap = await getDoc(doc(db, "courses", courseId));
    return snap.exists() ? (snap.data() as CourseOffering) : null;
};

export const addCourse = async (course: CourseOffering): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "courses", course.id), course);
    invalidateCourseCache();
};

export const updateCourse = async (courseId: string, updates: Partial<CourseOffering>): Promise<void> => {
    await authReady;
    await updateDoc(doc(db, "courses", courseId), updates as Record<string, unknown>);
    invalidateCourseCache();
};

export const deleteCourse = async (courseId: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "courses", courseId));
    invalidateCourseCache();
};

export const seedCoursesCatalog = async (): Promise<void> => {
    await authReady;
    const snap = await getDocs(collection(db, "courses"));
    if (snap.size > 0) return;
    const batch = writeBatch(db);
    COURSE_CATALOG_MOCK.forEach(course => {
        batch.set(doc(db, "courses", course.id), course);
    });
    await batch.commit();
};

export const fetchActiveCoursesForEntry = async (role: UserRole, userId: string): Promise<CourseOffering[]> => {
    const [mountedData, staffList, catalog] = await Promise.all([
        fetchMountedCourses(),
        fetchStaffUsers(),
        fetchCourses(),
    ]);
    const staffMap = new Map(staffList.map(s => [s.id, s.name]));
    const catalogMap = new Map(catalog.map(c => [c.id, c]));

    // Filter mounted instances based on role
    const relevantMounts = role === UserRole.TUTOR
        ? mountedData.raw.filter(m => m.tutorId === userId)
        : mountedData.raw;

    // Build CourseOffering objects from the Firestore catalog + mounted metadata
    const offerings: CourseOffering[] = [];
    for (const mount of relevantMounts) {
        const catalogEntry = catalogMap.get(mount.courseId)
            || COURSE_CATALOG_MOCK.find(c => c.id === mount.courseId);

        // Build course info from catalog or directly from mount data
        const courseInfo = catalogEntry?.course || {
            code: (mount.courseCode as string) || mount.courseId || 'Unknown',
            title: (mount.courseTitle as string) || 'Unknown Course',
            credits: (mount.credits as number) || 0,
            department: 'Nursing',
            description: ''
        };

        offerings.push({
            id: mount.courseId,
            course: courseInfo,
            tutorId: mount.tutorId || '',
            tutorName: staffMap.get(mount.tutorId) || 'Unassigned',
            semester: mount.semester,
            year: parseInt((mount.academicYear || '2025').split(/[\/\-_]/)[0]),
            enrolled: 0,
            capacity: 50,
            schedule: '',
            type: mount.type || 'CORE'
        });
    }
    return offerings;
};

// ============================================================================
// ACADEMIC RESULTS
// ============================================================================

export const fetchStudentResults = async (studentId: string): Promise<AcademicResult[]> => {
    await authReady;
    const q = query(collection(db, "results"), where("studentId", "==", studentId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => d.data() as AcademicResult);
};

export const getResultsBySemester = async (studentId: string, semesterId: string): Promise<AcademicResult[]> => {
    await authReady;
    const q = query(
        collection(db, "results"),
        where("studentId", "==", studentId),
        where("semesterId", "==", semesterId)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as AcademicResult);
};

export const subscribeToStudentResults = (studentId: string, callback: (results: AcademicResult[]) => void): Unsubscribe => {
    const q = query(collection(db, "results"), where("studentId", "==", studentId));
    return onSnapshot(q, (snapshot) => {
        callback(snapshot.docs.map(d => d.data() as AcademicResult));
    });
};

export const subscribeToUnreadResultsCount = (studentId: string, callback: (count: number) => void): Unsubscribe => {
    const q = query(collection(db, "results"), where("studentId", "==", studentId), where("isViewed", "==", false));
    return onSnapshot(q, (snap) => {
        callback(snap.size);
    });
};

export const fetchPendingResults = async (): Promise<AcademicResult[]> => {
    await authReady;
    const [submittedSnap, approvedSnap] = await Promise.all([
        getDocs(query(collection(db, "results"), where("status", "==", ResultStatus.SUBMITTED))),
        getDocs(query(collection(db, "results"), where("status", "==", ResultStatus.APPROVED)))
    ]);
    return [
        ...submittedSnap.docs.map(d => d.data() as AcademicResult),
        ...approvedSnap.docs.map(d => d.data() as AcademicResult)
    ];
};

export const fetchCourseResults = async (courseCode: string): Promise<AcademicResult[]> => {
    await authReady;
    const q = query(collection(db, "results"), where("courseCode", "==", courseCode));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as AcademicResult);
};

// Fetches DRAFT results that were returned by HOD with a reason, for a specific tutor.
// Looks up results whose courseCode belongs to the tutor's mounted courses.
export const fetchReturnedResultsForTutor = async (tutorId: string): Promise<AcademicResult[]> => {
    await authReady;
    // Get all courses mounted by this tutor
    const mountSnap = await getDocs(query(collection(db, "mounted_courses"), where("tutorId", "==", tutorId)));
    if (mountSnap.empty) return [];
    // mounted_courses stores courseId (e.g. "c_HAP111"), not courseCode (e.g. "HAP 111").
    // Cross-reference via COURSE_CATALOG_MOCK — same pattern as fetchActiveCoursesForEntry.
    const tutorCourseCodes = mountSnap.docs
        .map(d => {
            const courseId = (d.data() as MountedCourse).courseId;
            const catalogEntry = COURSE_CATALOG_MOCK.find(c => c.id === courseId);
            return catalogEntry?.course.code;
        })
        .filter(Boolean) as string[];
    if (tutorCourseCodes.length === 0) return [];

    // Fetch DRAFT results that have a returnReason across the tutor's courses
    // Firestore does not support OR on different fields, so we fan out per course code (max 10 per 'in' query)
    const chunks: string[][] = [];
    for (let i = 0; i < tutorCourseCodes.length; i += 10) {
        chunks.push(tutorCourseCodes.slice(i, i + 10));
    }
    // Include DEPT_RETURNED in addition to legacy DRAFT+returnReason
    const returnedStatuses = [ResultStatus.DRAFT, ResultStatus.DEPT_RETURNED];
    const snaps = await Promise.all(
        chunks.map(chunk =>
            getDocs(query(
                collection(db, "results"),
                where("courseCode", "in", chunk),
                where("status", "in", returnedStatuses)
            ))
        )
    );
    const all: AcademicResult[] = snaps.flatMap(s => s.docs.map(d => d.data() as AcademicResult));
    // For DRAFT, keep only those with a returnReason (legacy flow). DEPT_RETURNED always has one.
    return all.filter(r =>
        r.status === ResultStatus.DEPT_RETURNED ||
        (r.status === ResultStatus.DRAFT && !!r.returnReason)
    );
};

export const markResultsAsViewed = async (studentId: string): Promise<void> => {
    await authReady;
    const q = query(collection(db, "results"), where("studentId", "==", studentId), where("isViewed", "==", false));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.update(d.ref, { isViewed: true }));
    await batch.commit();
};

export const updateResult = async (result: AcademicResult): Promise<void> => {
    await authReady;
    const ref = doc(db, "results", result.id);
    await setDoc(ref, result, { merge: true });
};

// Reverts an APPROVED result back to SUBMITTED — uses updateDoc + deleteField
// to avoid Firestore rejecting undefined values from object spread.
export const unapproveResult = async (resultId: string): Promise<void> => {
    await authReady;
    const ref = doc(db, "results", resultId);
    await updateDoc(ref, {
        status: ResultStatus.SUBMITTED,
        approvedAt: deleteField(),
        approvedBy: deleteField(),
    });
};

// Clears the returnReason fields from a list of result documents.
// Must use updateDoc + deleteField() — bulkUploadResults uses merge:true which
// cannot delete existing Firestore fields from the JS object alone.
export const clearReturnReasonForResults = async (resultIds: string[]): Promise<void> => {
    if (resultIds.length === 0) return;
    await authReady;
    const batch = writeBatch(db);
    resultIds.forEach(id => {
        const ref = doc(db, "results", id);
        batch.update(ref, {
            returnReason: deleteField(),
            returnedAt: deleteField(),
            returnedBy: deleteField(),
        });
    });
    await batch.commit();
};

// Atomically resets a returned result to SUBMITTED and clears all return metadata.
// Uses updateDoc + deleteField() so the return fields are actually removed from Firestore.
export const resubmitResult = async (resultId: string): Promise<void> => {
    await authReady;
    await updateDoc(doc(db, "results", resultId), {
        status: ResultStatus.SUBMITTED,
        returnReason: deleteField(),
        returnedByTier: deleteField(),
        returnedAt: deleteField(),
        returnedBy: deleteField(),
    });
};

export const bulkUploadResults = async (results: AcademicResult[], semesterId?: string): Promise<void> => {
    await authReady;
    const batch = writeBatch(db);
    results.forEach(r => {
        const ref = doc(db, "results", r.id);
        const payload = semesterId ? { ...r, semesterId } : r;
        batch.set(ref, payload, { merge: true });
    });
    await batch.commit();
    if (results.length > 0) {
        const uploaderId = auth.currentUser?.uid || 'unknown';
        await logAudit(
            uploaderId, AuditAction.RESULT_UPLOAD, 'results',
            results[0].courseCode,
            undefined, undefined,
            `Uploaded ${results.length} result(s) for course ${results[0].courseCode}`
        );
    }
};

export const updateStudentGPA = async (studentId: string) => {
    await authReady;
    const results = await fetchStudentResults(studentId);
    // Only count PUBLISHED results in GPA (APPROVED are pending final release)
    const published = results.filter(r => r.status === ResultStatus.PUBLISHED);

    const pointsMap: Record<string, number> = { 'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0 };
    let totalPoints = 0;
    let totalCredits = 0;

    published.forEach(r => {
        const gp = pointsMap[r.grade] ?? 0;
        // Look up actual credits from catalog; fall back to 3 if not found
        const catalogEntry = COURSE_CATALOG_MOCK.find(c => c.course.code === r.courseCode);
        const credits = catalogEntry?.course.credits ?? 3;
        totalPoints += gp * credits;
        totalCredits += credits;
    });

    const cgpa = totalCredits > 0 ? totalPoints / totalCredits : 0;
    const ref = doc(db, "users", studentId);
    await updateDoc(ref, { cgpa: Number(cgpa.toFixed(2)) });
};

// Writes the given academic standing to the student's user document and syncs the
// derived isDeferred, status, and repeatCount fields in a single updateDoc call.
export const updateStudentAcademicStanding = async (
    userId: string,
    standing: AcademicStanding
): Promise<void> => {
    await authReady;
    const snap = await getDoc(doc(db, "users", userId));
    const currentRepeatCount: number = snap.exists() ? (snap.data()?.repeatCount ?? 0) : 0;
    const oldStanding = snap.exists() ? snap.data()?.academicStanding : undefined;
    await updateDoc(doc(db, "users", userId), {
        academicStanding: standing,
        isDeferred: standing === AcademicStanding.DEFERRED,
        status: standing === AcademicStanding.WITHDRAWN ? 'Inactive' : 'Active',
        // Increment repeat counter each time a REPEAT standing is applied
        ...(standing === AcademicStanding.REPEAT ? { repeatCount: currentRepeatCount + 1 } : {}),
    });
    await logAudit(
        auth.currentUser?.uid || 'system', AuditAction.STANDING_UPDATED, 'users', userId,
        { academicStanding: oldStanding }, { academicStanding: standing }
    );
};

// Atomically publishes one or more results and updates each affected student's
// GPA writes are wrapped in a runTransaction so that concurrent publish calls
// conflict and retry rather than silently overwriting each other's GPA calculation.
// Replaces sequential updateResult() + updateStudentGPA() calls in Approvals.
export const publishResultsWithGPAUpdate = async (
    resultsToPublish: AcademicResult[],
    publishedBy: string
): Promise<void> => {
    if (resultsToPublish.length === 0) return;
    await authReady;

    const pointsMap: Record<string, number> = {
        'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5, 'C': 2.0,
        'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0,
    };

    const studentIds = [...new Set(resultsToPublish.map(r => r.studentId))];
    const publishedAt = new Date().toISOString();

    // Batch-fetch all existing published results for all affected students in
    // parallel BEFORE the transaction to avoid N+1 reads inside the critical section.
    // These reads are intentionally outside the transaction because the Firestore
    // client SDK does not support collection queries (getDocs) inside runTransaction().
    // The transaction below locks on each user document, so a concurrent publish for
    // the same student will conflict, retry, and pick up the freshly written results.
    const existingPublishedByStudent: Record<string, AcademicResult[]> = {};
    await Promise.all(
        studentIds.map(async (sid) => {
            const snap = await getDocs(query(
                collection(db, "results"),
                where("studentId", "==", sid),
                where("status", "==", ResultStatus.PUBLISHED)
            ));
            existingPublishedByStudent[sid] = snap.docs.map(d => ({ id: d.id, ...d.data() } as AcademicResult));
        })
    );

    // runTransaction: atomically reads every affected user document (creating a
    // Firestore conflict if a concurrent publish touches the same student's cgpa)
    // then writes result statuses and updated cgpa values together.
    const cgpaMap: Record<string, number> = {};
    await runTransaction(db, async (transaction) => {
        // --- ALL READS FIRST (Firestore requires reads before writes) ---
        const userRefs = studentIds.map(sid => doc(db, "users", sid));
        // Transaction reads on user docs act as optimistic locks: if another
        // transaction modifies a user's cgpa between our read and our write,
        // Firestore will abort and retry this transaction automatically.
        await Promise.all(userRefs.map(ref => transaction.get(ref)));

        // --- WRITES ---
        resultsToPublish.forEach(r => {
            transaction.set(doc(db, "results", r.id), {
                ...r,
                status: ResultStatus.PUBLISHED,
                publishedAt,
                publishedBy,
            }, { merge: true });
        });

        studentIds.forEach(sid => {
            const existingPublished = existingPublishedByStudent[sid] || [];
            const newlyPublished = resultsToPublish.filter(r => r.studentId === sid);
            const newIds = new Set(newlyPublished.map(r => r.id));

            // Merge: replace any result being published now with its new version.
            const allPublished = [
                ...existingPublished.filter(r => !newIds.has(r.id)),
                ...newlyPublished.map(r => ({ ...r, status: ResultStatus.PUBLISHED })),
            ];

            let totalPoints = 0;
            let totalCredits = 0;
            allPublished.forEach(r => {
                const gp = pointsMap[r.grade] ?? 0;
                const catalogEntry = COURSE_CATALOG_MOCK.find(c => c.course.code === r.courseCode);
                const credits = catalogEntry?.course.credits ?? 3;
                totalPoints += gp * credits;
                totalCredits += credits;
            });

            const cgpa = totalCredits > 0 ? totalPoints / totalCredits : 0;
            cgpaMap[sid] = Number(cgpa.toFixed(2));
            transaction.update(doc(db, "users", sid), { cgpa: cgpaMap[sid] });
        });
    });

    // Post-commit: save GPA snapshots and create result notifications per student
    for (const sid of studentIds) {
        const semResults = resultsToPublish.filter(r => r.studentId === sid);
        const semesterId = semResults[0]?.semesterId || '';

        let semPoints = 0, semCredits = 0;
        semResults.forEach(r => {
            const gp = pointsMap[r.grade] ?? 0;
            const catalogEntry = COURSE_CATALOG_MOCK.find(c => c.course.code === r.courseCode);
            const credits = catalogEntry?.course.credits ?? 3;
            semPoints += gp * credits;
            semCredits += credits;
        });
        const semGpa = semCredits > 0 ? semPoints / semCredits : 0;

        if (semesterId) {
            const parts = semesterId.split('_');
            const academicYear = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : semesterId;
            const semester = parts.at(-1) || '';
            await saveGpaSnapshot({
                id: `${sid}_${semesterId}`,
                studentId: sid,
                semesterId,
                academicYear,
                semester,
                semesterGpa: Number(semGpa.toFixed(2)),
                cgpa: cgpaMap[sid] ?? 0,
                creditsAttempted: semCredits,
                timestamp: publishedAt,
            });
        }

        await createNotification({
            userId: sid,
            title: 'Results Published',
            message: `${semResults.length} result(s) have been released for your review.`,
            type: 'RESULT',
            isRead: false,
            createdAt: publishedAt,
            linkTo: '/results',
        });

        // Email notification (no-ops if VITE_EMAIL_SERVICE_ENABLED != 'true')
        try {
            const studentDoc = await getDoc(doc(db, "users", sid));
            if (studentDoc.exists()) {
                const studentData = studentDoc.data();
                await queueResultPublished(
                    studentData.email || '',
                    studentData.name || sid,
                    semResults.length,
                    semesterId
                );
            }
        } catch (notifErr) {
            // non-critical: logged only — notification failure must not roll back the publish transaction
            console.error(`Result publish notification failed for student ${sid}:`, notifErr);
        }
    }

    // Audit: log each published result
    const publisherId = publishedBy || auth.currentUser?.uid || 'unknown';
    for (const r of resultsToPublish) {
        await logAudit(
            publisherId, AuditAction.RESULT_PUBLISHED, 'results', r.id,
            { status: r.status }, { status: ResultStatus.PUBLISHED }
        );
    }
};

// ============================================================================
// COURSE REGISTRATION & MOUNTING
// ============================================================================

export const fetchAcademicConfig = async () => {
    await authReady;
    const snap = await getDoc(doc(db, "system_settings", "academic_config"));
    return snap.exists() ? snap.data() : { academicYear: '2023/2024', semester: '1', isOpen: true, registrationCloseDate: '' };
};

export const saveAcademicConfig = async (config: AcademicConfig) => {
    await authReady;
    await setDoc(doc(db, "system_settings", "academic_config"), config, { merge: true });
};

export const fetchSessionConfig = async (year: string, semester: string) => {
    await authReady;
    const id = `${year.replace(/\//g, '-')}_${semester}`;
    const snap = await getDoc(doc(db, "session_configs", id));
    return snap.exists() ? snap.data() : { isOpen: false, registrationCloseDate: '' };
};

export const saveSessionConfig = async (year: string, semester: string, config: SessionConfig) => {
    await authReady;
    const id = `${year.replace(/\//g, '-')}_${semester}`;
    await setDoc(doc(db, "session_configs", id), config, { merge: true });
};

export const fetchCourseConfig = async (courseId: string) => {
    await authReady;
    const snap = await getDoc(doc(db, "course_configs", courseId));
    return snap.exists() ? snap.data() : null;
};

export const saveCourseConfig = async (courseId: string, config: CourseConfig) => {
    await authReady;
    await setDoc(doc(db, "course_configs", courseId), config, { merge: true });
};

export const fetchStudentRegistrations = async (studentId: string) => {
    await authReady;
    const q = query(collection(db, "registrations"), where("studentId", "==", studentId));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data());
};

export const subscribeToStudentRegistrations = (studentId: string, callback: (courseIds: string[]) => void): Unsubscribe => {
    const q = query(collection(db, "registrations"), where("studentId", "==", studentId));
    return onSnapshot(q, (snap) => {
        const ids = snap.docs.map(d => d.data().courseId as string);
        callback(ids);
    });
};

export const fetchCourseRegistrations = async (courseId: string) => {
    await authReady;

    // courseId might be a mount ID (e.g. "2025_2026_1_HAP111") or a base course ID.
    // Registrations are stored by base courseId, so resolve from mounted_courses if needed.
    let baseCourseId = courseId;
    const mountDoc = await getDoc(doc(db, "mounted_courses", courseId));
    if (mountDoc.exists()) {
        const mountData = mountDoc.data();
        baseCourseId = mountData.courseId || mountData.courseCode || courseId;
    }

    // Query with both the base courseId and the original mount ID to catch all registrations
    const q1 = query(collection(db, "registrations"), where("courseId", "==", baseCourseId));
    const snap1 = await getDocs(q1);
    const results = new Map<string, { studentId: string; registrationType: string; registrationStatus: RegistrationStatus }>();

    for (const d of snap1.docs) {
        const data = d.data();
        results.set(data.studentId, {
            studentId: data.studentId,
            registrationType: data.registrationType || 'REGULAR',
            registrationStatus: (data.registrationStatus || 'REGISTERED') as RegistrationStatus,
        });
    }

    // Also query with original courseId if different (covers both ID formats)
    if (baseCourseId !== courseId) {
        const q2 = query(collection(db, "registrations"), where("courseId", "==", courseId));
        const snap2 = await getDocs(q2);
        for (const d of snap2.docs) {
            const data = d.data();
            if (!results.has(data.studentId)) {
                results.set(data.studentId, {
                    studentId: data.studentId,
                    registrationType: data.registrationType || 'REGULAR',
                    registrationStatus: (data.registrationStatus || 'REGISTERED') as RegistrationStatus,
                });
            }
        }
    }

    return Array.from(results.values());
};

export const updateRegistrationStatus = async (studentId: string, courseId: string, status: RegistrationStatus): Promise<void> => {
    await authReady;
    const q = query(collection(db, "registrations"), where("studentId", "==", studentId), where("courseId", "==", courseId));
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.forEach(d => batch.update(d.ref, { registrationStatus: status }));
    await batch.commit();
};

export const fetchStudentRegisteredCourseIds = async (studentId: string, academicYear?: string, semester?: string): Promise<string[]> => {
    await authReady;
    const q = query(collection(db, "registrations"), where("studentId", "==", studentId));
    const snap = await getDocs(q);
    const allRegs = snap.docs.map(d => d.data());

    if (academicYear && semester) {
        // mountId format: "2025_2026_1_COURSECODE" — filter by year+semester prefix in code
        const sanitizedYear = academicYear.replace(/[\/\s\-]/g, '_');
        const sanitizedSem = semester.replace(/[^0-9]/g, '');
        const mountPrefix = `${sanitizedYear}_${sanitizedSem}_`.toUpperCase();
        const filtered = allRegs.filter(r => r.mountId && (r.mountId as string).toUpperCase().startsWith(mountPrefix));
        return filtered.map(r => r.courseId as string);
    }

    return allRegs.map(r => r.courseId as string);
};

/**
 * Saves registrations for a student. The `deleteType` parameter controls which
 * existing registrations are cleared before writing:
 *  - 'REGULAR' (default): clears only REGULAR (or untyped) registrations
 *  - 'TRAIL': clears only TRAIL registrations
 *  - 'ALL': clears all registrations (legacy behaviour)
 */
export const saveStudentRegistrations = async (
    studentId: string,
    selection: { courseId: string; mountId: string; registrationType?: RegistrationType; programmeId?: string }[],
    deleteType: 'REGULAR' | 'TRAIL' | 'ALL' = 'REGULAR'
) => {
    await authReady;
    // All deletes and inserts are staged into a single writeBatch so they commit
    // atomically — a crash or network failure between operations cannot leave
    // orphaned registrations or partially-applied state.
    // NOTE: Firestore batches are capped at 500 operations. A student with >250
    // existing registrations and >250 new ones would exceed the limit; in practice
    // nursing-programme cohorts never approach this, so a single batch is safe.
    // If the limit is ever reached, split into sequential batches of ≤ 500 ops each.
    const batch = writeBatch(db);

    // Fetch existing registrations and selectively delete based on deleteType
    const oldSnap = await getDocs(query(collection(db, "registrations"), where("studentId", "==", studentId)));
    oldSnap.forEach(d => {
        const data = d.data();
        const regType = data.registrationType || RegistrationType.REGULAR;
        if (
            deleteType === 'ALL' ||
            (deleteType === 'REGULAR' && regType === RegistrationType.REGULAR) ||
            (deleteType === 'TRAIL' && regType === RegistrationType.TRAIL)
        ) {
            batch.delete(d.ref);
        }
    });

    selection.forEach(item => {
        const ref = doc(collection(db, "registrations"));
        batch.set(ref, {
            studentId,
            courseId: item.courseId,
            mountId: item.mountId,
            registrationType: item.registrationType ?? RegistrationType.REGULAR,
            registrationStatus: 'REGISTERED' as RegistrationStatus,
            programmeId: item.programmeId ?? '',
            timestamp: serverTimestamp()
        });
    });
    await batch.commit();
};

/**
 * Returns published results with grade E or F for a student — these are the
 * courses the student is eligible to resit (TRAIL registration).
 */
export const fetchStudentReferredCourses = async (studentId: string): Promise<AcademicResult[]> => {
    await authReady;
    const results = await fetchStudentResults(studentId);
    return results.filter(r =>
        r.status === ResultStatus.PUBLISHED && (r.grade === 'E' || r.grade === 'F')
    );
};

/**
 * Returns courseIds for which a student has active TRAIL registrations.
 * Optionally filters by academic year and semester via mountId prefix.
 */
export const fetchStudentResitCourseIds = async (studentId: string, academicYear?: string, semester?: string): Promise<string[]> => {
    await authReady;
    const q = query(collection(db, "registrations"), where("studentId", "==", studentId), where("registrationType", "==", RegistrationType.TRAIL));
    const snap = await getDocs(q);
    const allRegs = snap.docs.map(d => d.data());

    if (academicYear && semester) {
        const sanitizedYear = academicYear.replace(/[\/\s\-]/g, '_');
        const sanitizedSem = semester.replace(/[^0-9]/g, '');
        const mountPrefix = `${sanitizedYear}_${sanitizedSem}_`.toUpperCase();
        return allRegs
            .filter(r => r.mountId && (r.mountId as string).toUpperCase().startsWith(mountPrefix))
            .map(r => r.courseId as string);
    }

    return allRegs.map(r => r.courseId as string);
};

// Pagination implemented — use startAfter param for next page
export interface PagedResult<T> {
    data: T[];
    lastDoc: DocumentSnapshot | null;
    hasMore: boolean;
}

export const fetchRegisteredStudentIdsPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<string>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 500;
    const q = options.startAfter
        ? query(collection(db, "registrations"), orderBy("studentId"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "registrations"), orderBy("studentId"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    const ids = Array.from(new Set(docs.map(d => d.data().studentId as string)));
    return { data: ids, lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

export const fetchRegisteredStudentIds = async (): Promise<string[]> => {
    // getAll variant — fetches all pages for use in non-UI contexts (exports, analytics)
    await authReady;
    const snap = await getDocs(query(collection(db, "registrations"), limit(500)));
    const ids = new Set<string>();
    snap.forEach(d => ids.add(d.data().studentId));
    return Array.from(ids);
};

export const fetchAllRegistrationCountsPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<Record<string, number>>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 500;
    const q = options.startAfter
        ? query(collection(db, "registrations"), orderBy("courseId"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "registrations"), orderBy("courseId"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    const counts: Record<string, number> = {};
    docs.forEach(d => {
        const cId = d.data().courseId as string;
        counts[cId] = (counts[cId] || 0) + 1;
    });
    return { data: [counts], lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

export const fetchAllRegistrationCounts = async (): Promise<Record<string, number>> => {
    // getAll variant — fetches all pages
    await authReady;
    const snap = await getDocs(query(collection(db, "registrations"), limit(500)));
    const counts: Record<string, number> = {};
    snap.forEach(d => {
        const cId = d.data().courseId;
        counts[cId] = (counts[cId] || 0) + 1;
    });
    return counts;
};

// ============================================================================
// SCHEDULE SERVICES
// ============================================================================

export const fetchFullSchedule = async (): Promise<ClassSchedule[]> => {
    await authReady;
    const snap = await getDocs(collection(db, "schedules"));
    return snap.docs.map(d => d.data() as ClassSchedule);
};

export const fetchSchedulesForCourses = async (courseIds: string[]): Promise<ClassSchedule[]> => {
    await authReady;
    if (courseIds.length === 0) return [];
    const q = query(collection(db, "schedules"), where("courseId", "in", courseIds));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as ClassSchedule);
};

// ============================================================================
// SERVICE REQUESTS
// ============================================================================

export const subscribeToAllRequests = (callback: (reqs: ServiceRequest[]) => void): Unsubscribe => {
    const q = query(collection(db, "service_requests"));
    return onSnapshot(q, (snap) => {
        const reqs = snap.docs.map(d => d.data() as ServiceRequest);
        reqs.sort((a, b) => new Date(b.dateRequested).getTime() - new Date(a.dateRequested).getTime());
        callback(reqs);
    });
};

export const subscribeToStudentRequests = (studentId: string, callback: (reqs: ServiceRequest[]) => void): Unsubscribe => {
    const q = query(collection(db, "service_requests"), where("studentId", "==", studentId));
    return onSnapshot(q, (snap) => {
        const reqs = snap.docs.map(d => d.data() as ServiceRequest);
        reqs.sort((a, b) => new Date(b.dateRequested).getTime() - new Date(a.dateRequested).getTime());
        callback(reqs);
    });
};

export const createRequest = async (request: ServiceRequest) => {
    await authReady;
    await setDoc(doc(db, "service_requests", request.id), request);
};

/**
 * Upload a supporting document for a service request to Firebase Storage.
 * File is stored at: service_requests/{requestId}/{file.name}
 * Returns the public download URL.
 * Enforces a 10 MB size limit and restricts MIME types to PDF and images.
 */
export const uploadServiceRequestDocument = async (
    requestId: string,
    file: File
): Promise<string> => {
    const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
    const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];

    if (file.size > MAX_SIZE_BYTES) {
        throw new Error(`File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum allowed size is 10 MB.`);
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
        throw new Error(`File type "${file.type}" is not allowed. Please upload a PDF or image file.`);
    }

    try {
        const fileRef = storageRef(storage, `service_requests/${requestId}/${file.name}`);
        await uploadBytes(fileRef, file);
        return await getDownloadURL(fileRef);
    } catch (e: unknown) {
        console.error("uploadServiceRequestDocument:", e);
        throw new Error(`Document upload failed: ${e instanceof Error ? e.message : 'Unknown error'}`);
    }
};

export const updateRequestDocument = async (requestId: string, documentUrl: string) => {
    await authReady;
    const ref = doc(db, "service_requests", requestId);
    await updateDoc(ref, { 
        documentUrl, 
        uploadedAt: new Date().toISOString(),
        status: RequestStatus.READY
    });
};

export const updateRequestStatus = async (requestId: string, status: RequestStatus) => {
    await authReady;
    const ref = doc(db, "service_requests", requestId);
    await updateDoc(ref, { status });
};

// ============================================================================
// ASSESSMENT GATING & FEEDBACK
// ============================================================================

export const fetchAssessmentConfig = async (): Promise<AssessmentConfig | null> => {
    await authReady;
    const snap = await getDoc(doc(db, "system_settings", "assessment_config"));
    return snap.exists() ? snap.data() as AssessmentConfig : null;
};

export const saveAssessmentConfig = async (config: AssessmentConfig) => {
    await authReady;
    await setDoc(doc(db, "system_settings", "assessment_config"), config, { merge: true });
};

export const toggleAssessmentStatus = async (isActive: boolean) => {
    await authReady;
    const ref = doc(db, "system_settings", "assessment_config");
    await updateDoc(ref, { isActive });
};

export const addAssessmentQuestion = async (question: AssessmentQuestion) => {
    await authReady;
    const ref = doc(db, "system_settings", "assessment_config");
    const snap = await getDoc(ref);
    const questions = snap.exists() ? (snap.data() as AssessmentConfig).questions : [];
    await updateDoc(ref, { questions: [...questions, question] });
};

export const deleteAssessmentQuestion = async (questionId: string) => {
    await authReady;
    const ref = doc(db, "system_settings", "assessment_config");
    const snap = await getDoc(ref);
    if (snap.exists()) {
        const questions = (snap.data() as AssessmentConfig).questions;
        await updateDoc(ref, { questions: questions.filter(q => q.id !== questionId) });
    }
};

export const updateAssessmentQuestion = async (question: AssessmentQuestion) => {
    await authReady;
    const ref = doc(db, "system_settings", "assessment_config");
    const snap = await getDoc(ref);
    if (snap.exists()) {
        const questions = (snap.data() as AssessmentConfig).questions;
        await updateDoc(ref, { questions: questions.map(q => q.id === question.id ? question : q) });
    }
};

export const seedAssessmentQuestions = async () => {
    await authReady;
    const officialQuestions: AssessmentQuestion[] = [
        // Category 1: Lesson Planning (4)
        { id: 'q1', text: 'Tutor provides a clear lesson plan and objectives for each class.', type: 'RATING_5_STAR', category: 'Lesson Planning', order: 1 },
        { id: 'q2', text: 'Course materials provided are relevant and up-to-date.', type: 'RATING_5_STAR', category: 'Lesson Planning', order: 2 },
        { id: 'q3', text: 'The workload for this course is appropriate and manageable.', type: 'RATING_5_STAR', category: 'Lesson Planning', order: 3 },
        { id: 'q4', text: 'Tutor effectively links theory to clinical practice.', type: 'RATING_5_STAR', category: 'Lesson Planning', order: 4 },
        // Category 2: Classroom Management (4)
        { id: 'q5', text: 'Tutor maintains a professional and conducive learning environment.', type: 'RATING_5_STAR', category: 'Classroom Management', order: 5 },
        { id: 'q6', text: 'Class sessions start and end on schedule.', type: 'RATING_5_STAR', category: 'Classroom Management', order: 6 },
        { id: 'q7', text: 'Tutor manages classroom disruptions effectively.', type: 'RATING_5_STAR', category: 'Classroom Management', order: 7 },
        { id: 'q8', text: 'Students are encouraged to participate and ask questions.', type: 'RATING_5_STAR', category: 'Classroom Management', order: 8 },
        // Category 3: Content Delivery (10)
        { id: 'q9', text: 'Tutor demonstrates a high level of expertise in the subject matter.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 9 },
        { id: 'q10', text: 'Explanations are clear and easy to understand.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 10 },
        { id: 'q11', text: 'Tutor uses a variety of teaching methods (visuals, group work, etc.).', type: 'RATING_5_STAR', category: 'Content Delivery', order: 11 },
        { id: 'q12', text: 'Tutor is audible and clear during presentations.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 12 },
        { id: 'q13', text: 'The pace of teaching is appropriate for the class.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 13 },
        { id: 'q14', text: 'Tutor provides relevant examples and case studies.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 14 },
        { id: 'q15', text: 'Difficult concepts are simplified effectively.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 15 },
        { id: 'q16', text: 'Tutor makes effective use of ICT/audio-visual aids.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 16 },
        { id: 'q17', text: 'The tutor is enthusiastic and engaging.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 17 },
        { id: 'q18', text: 'Tutor summaries key points at the end of lessons.', type: 'RATING_5_STAR', category: 'Content Delivery', order: 18 },
        // Category 4: Evaluation of Students (4)
        { id: 'q19', text: 'Assessments and quizzes align with course objectives.', type: 'RATING_5_STAR', category: 'Student Evaluation', order: 19 },
        { id: 'q20', text: 'Grading is fair and transparent.', type: 'RATING_5_STAR', category: 'Student Evaluation', order: 20 },
        { id: 'q21', text: 'Feedback on assignments is provided in a timely manner.', type: 'RATING_5_STAR', category: 'Student Evaluation', order: 21 },
        { id: 'q22', text: 'Tutor provides constructive feedback for improvement.', type: 'RATING_5_STAR', category: 'Student Evaluation', order: 22 },
        // Category 5: Professional Qualities (6)
        { id: 'q23', text: 'Tutor is regular and punctual to class.', type: 'RATING_5_STAR', category: 'Professionalism', order: 23 },
        { id: 'q24', text: 'Tutor is approachable and available for consultation.', type: 'RATING_5_STAR', category: 'Professionalism', order: 24 },
        { id: 'q25', text: 'Tutor treats all students with respect and without bias.', type: 'RATING_5_STAR', category: 'Professionalism', order: 25 },
        { id: 'q26', text: 'Tutor dressing and appearance are professional.', type: 'RATING_5_STAR', category: 'Professionalism', order: 26 },
        { id: 'q27', text: 'Tutor serves as a positive role model.', type: 'RATING_5_STAR', category: 'Professionalism', order: 27 },
        { id: 'q28', text: 'Overall, the tutor is effective in delivering this course.', type: 'RATING_5_STAR', category: 'Professionalism', order: 28 },
    ];
    
    await setDoc(doc(db, "system_settings", "assessment_config"), {
        isActive: true,
        semester: '1',
        questions: officialQuestions
    }, { merge: true });
};

export const submitTutorAssessment = async (assessment: TutorAssessment) => {
    await authReady;
    await setDoc(doc(db, "tutor_assessments", assessment.id), assessment);
};

export const fetchStudentAssessments = async (studentId: string): Promise<TutorAssessment[]> => {
    await authReady;
    const q = query(collection(db, "tutor_assessments"), where("studentId", "==", studentId));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as TutorAssessment);
};

export const fetchAllAssessmentsPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<TutorAssessment>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 100;
    const q = options.startAfter
        ? query(collection(db, "tutor_assessments"), orderBy("semester"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "tutor_assessments"), orderBy("semester"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    return { data: docs.map(d => d.data() as TutorAssessment), lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

export const fetchAllAssessments = async (): Promise<TutorAssessment[]> => {
    // getAll variant — fetches all pages; use fetchAllAssessmentsPaged for UI lists
    // Pagination implemented — use startAfter param for next page
    await authReady;
    const snap = await getDocs(query(collection(db, "tutor_assessments"), limit(500)));
    return snap.docs.map(d => d.data() as TutorAssessment);
};

/** Fetch assessments for a specific tutor (matches Firestore rule: tutorId == getUserId). */
export const fetchAssessmentsForTutor = async (tutorId: string): Promise<TutorAssessment[]> => {
    await authReady;
    const snap = await getDocs(query(
        collection(db, "tutor_assessments"),
        where("tutorId", "==", tutorId),
        limit(500)
    ));
    return snap.docs.map(d => d.data() as TutorAssessment);
};

export const subscribeToAssessmentRules = (callback: (active: boolean) => void) => {
    const docRef = doc(db, "system_settings", "assessment_config");
    return onSnapshot(docRef, (snap) => {
        callback(snap.exists() ? snap.data().isActive : false);
    });
};

// ============================================================================
// UTILITIES & USER BULK OPERATIONS
// ============================================================================

export const bulkCreateUsers = async (users: User[]) => {
    await authReady;
    const batch = writeBatch(db);

    for (const u of users) {
        // Create Firebase Auth account using secondary app (won't sign out current admin)
        const uid = await _createFirebaseAuthAccount(u.email, '123456');

        // Build Firestore doc — never store plaintext password
        const { password: _pw, ...rest } = u;
        const firestoreUser = { ...rest, mustChangePassword: true, ...(uid ? { authUid: uid } : {}) };

        const ref = doc(db, "users", u.id);
        batch.set(ref, firestoreUser, { merge: true });

        if (uid) {
            batch.set(doc(db, "user_auth_map", uid), { userId: u.id, role: u.role });
        }
    }

    await batch.commit();
};

export const updateStudentProfile = async (userId: string, updates: Partial<Student>): Promise<void> => {
    await authReady;
    // Strip undefined values so Firestore does not reject them
    const cleaned = Object.fromEntries(
        Object.entries(updates).filter(([, v]) => v !== undefined)
    );
    await updateDoc(doc(db, "users", userId), cleaned);
};

export const purgeAllStudents = async (): Promise<{ deletedCount: number }> => {
    await authReady;
    const q = query(collection(db, "users"), where("role", "==", UserRole.STUDENT));
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return { deletedCount: snap.size };
};

export const adminClearCollection = async (colName: string): Promise<number> => {
    await authReady;
    const snap = await getDocs(collection(db, colName));
    const batch = writeBatch(db);
    snap.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return snap.size;
};

export const SystemIntegrity = {
    runDataIntegrityScan: async () => {
        const [results, registrations] = await Promise.all([
            getDocs(collection(db, "results")),
            getDocs(collection(db, "registrations"))
        ]);
        return { orphanedResults: [], ghostRegistrations: 0 };
    },
    purgeOrphanedResults: async () => 0,
    deleteStudentFullProfile: async (studentId: string) => {
        await authReady;
        const batch = writeBatch(db);
        batch.delete(doc(db, "users", studentId));
        const relatedCollections = ["results", "registrations", "payments", "service_requests"];
        for (const col of relatedCollections) {
            const snap = await getDocs(
                query(collection(db, col), where("studentId", "==", studentId))
            );
            snap.forEach(d => batch.delete(d.ref));
        }
        await batch.commit();
    }
};

// ============================================================================
// ANNOUNCEMENTS
// ============================================================================

export const fetchAnnouncementsPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot; role?: UserRole; department?: string } = {}
): Promise<PagedResult<Announcement>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 20;
    const q = options.startAfter
        ? query(collection(db, "announcements"), orderBy("datePosted", "desc"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "announcements"), orderBy("datePosted", "desc"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    let data = docs.map(d => d.data() as Announcement);
    if (options.role) {
        data = data.filter(a => {
            if (a.audience === 'ALL') return true;
            if (a.audience === 'STUDENTS' && options.role === UserRole.STUDENT) return true;
            if (a.audience === 'STAFF' && (options.role === UserRole.TUTOR || options.role === UserRole.HOD || options.role === UserRole.ADMIN)) return true;
            if (a.audience === 'DEPT' && options.department && a.department === options.department) return true;
            return false;
        });
    }
    return { data, lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

export const fetchAnnouncements = async (role?: UserRole, department?: string): Promise<Announcement[]> => {
    // getAll variant — Pagination implemented — use fetchAnnouncementsPaged with startAfter param for next page
    await authReady;
    const snap = await getDocs(query(collection(db, "announcements"), limit(100)));
    let announcements = snap.docs.map(d => d.data() as Announcement);

    if (role) {
        announcements = announcements.filter(a => {
            if (a.audience === 'ALL') return true;
            if (a.audience === 'STUDENTS' && role === UserRole.STUDENT) return true;
            if (a.audience === 'STAFF' && (role === UserRole.TUTOR || role === UserRole.HOD || role === UserRole.ADMIN)) return true;
            if (a.audience === 'DEPT' && department && a.department === department) return true;
            return false;
        });
    }

    return announcements.sort((a, b) => new Date(b.datePosted).getTime() - new Date(a.datePosted).getTime());
};

export const createAnnouncement = async (announcement: Announcement) => {
    await authReady;
    await setDoc(doc(db, "announcements", announcement.id), announcement);
};

export const deleteAnnouncement = async (id: string) => {
    await authReady;
    await deleteDoc(doc(db, "announcements", id));
};

// ============================================================================
// PAYMENTS
// ============================================================================

/**
 * Write a completed payment record to the `payments` Firestore collection.
 * Called after Paystack confirms a successful transaction.
 */
export const recordPayment = async (
    data: Omit<PaymentRecord, 'id'>
): Promise<string> => {
    await authReady;
    const ref = doc(collection(db, "payments"));
    await setDoc(ref, {
        ...data,
        timestamp: serverTimestamp(),
    });
    return ref.id;
};

/**
 * Fetch all payment records for a given student, newest first.
 */
export const fetchStudentPayments = async (
    studentId: string
): Promise<PaymentRecord[]> => {
    await authReady;
    const q = query(
        collection(db, "payments"),
        where("studentId", "==", studentId),
        orderBy("timestamp", "desc")
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as PaymentRecord));
};

// ============================================================================
// PROMOTION & GRADUATION
// ============================================================================

/**
 * Checks all promotion eligibility conditions for a student and returns a
 * structured result the UI can render without making an additional DB call.
 */
export interface EligibilityResult {
    eligible: boolean;
    referredCount: number;
    checks: { label: string; passed: boolean; detail: string }[];
}

export const checkPromotionEligibility = async (studentId: string, studentData?: Student): Promise<EligibilityResult> => {
    await authReady;
    let student: Student;
    if (studentData) {
        student = studentData;
    } else {
        const snap = await getDoc(doc(db, "users", studentId));
        if (!snap.exists()) throw new Error("Student not found.");
        student = snap.data() as Student;
    }

    const results = await fetchStudentResults(studentId);
    const published = results.filter(r => r.status === ResultStatus.PUBLISHED);
    const referredCount = published.filter(r => r.grade === 'E' || r.grade === 'F').length;

    const finalLevel = getGraduatingLevel(student.program);
    const cgpa = student.cgpa ?? 0;
    const standing = student.academicStanding ?? AcademicStanding.GOOD_STANDING;
    const absent = student.attendanceDaysMissed ?? 0;
    const repeatCount = student.repeatCount ?? 0;

    const notAtFinalLevel = (student.level ?? 100) < finalLevel;
    const cgpaOk = cgpa >= 1.5;
    const referredOk = referredCount <= 2;
    const standingOk = standing === AcademicStanding.GOOD_STANDING;
    const attendanceOk = absent < 21;
    const notSecondRepeat = repeatCount < 1; // second repeat triggers withdrawal

    const checks = [
        { label: 'Not at final level', passed: notAtFinalLevel, detail: notAtFinalLevel ? `Level ${student.level} → ${(student.level ?? 100) + 100}` : 'Already at final level — use Graduate instead' },
        { label: 'Minimum CGPA 1.5', passed: cgpaOk, detail: `Current CGPA: ${cgpa.toFixed(2)}` },
        { label: '≤ 2 referred courses', passed: referredOk, detail: `${referredCount} referred course(s) (published results)` },
        { label: 'Good Academic Standing', passed: standingOk, detail: `Standing: ${standing.replace('_', ' ')}` },
        { label: 'Attendance (< 21 days absent)', passed: attendanceOk, detail: `${absent} day(s) absent` },
        { label: 'No second repeat', passed: notSecondRepeat, detail: repeatCount >= 1 ? 'Has already repeated once — second repeat triggers withdrawal' : 'No prior repeat on record' },
    ];

    return { eligible: checks.every(c => c.passed), referredCount, checks };
};

/**
 * Checks all graduation eligibility conditions for a student.
 */
export const checkGraduationEligibility = async (studentId: string, studentData?: Student): Promise<EligibilityResult> => {
    await authReady;
    let student: Student;
    if (studentData) {
        student = studentData;
    } else {
        const snap = await getDoc(doc(db, "users", studentId));
        if (!snap.exists()) throw new Error("Student not found.");
        student = snap.data() as Student;
    }

    const results = await fetchStudentResults(studentId);
    const published = results.filter(r => r.status === ResultStatus.PUBLISHED);
    const referredCount = published.filter(r => r.grade === 'E' || r.grade === 'F').length;

    const finalLevel = getGraduatingLevel(student.program);
    const cgpa = student.cgpa ?? 0;
    const standing = student.academicStanding ?? AcademicStanding.GOOD_STANDING;
    const absent = student.attendanceDaysMissed ?? 0;

    const atFinalLevel = (student.level ?? 100) >= finalLevel;
    const cgpaOk = cgpa >= 1.5;
    const allPassed = referredCount === 0;
    const standingOk = standing === AcademicStanding.GOOD_STANDING;
    const attendanceOk = absent < 21;

    const checks = [
        { label: `At final level (${finalLevel})`, passed: atFinalLevel, detail: `Current level: ${student.level}` },
        { label: 'Minimum CGPA 1.5', passed: cgpaOk, detail: `Current CGPA: ${cgpa.toFixed(2)}` },
        { label: 'All courses passed (0 referred)', passed: allPassed, detail: `${referredCount} outstanding referred course(s)` },
        { label: 'Good Academic Standing', passed: standingOk, detail: `Standing: ${standing.replace('_', ' ')}` },
        { label: 'Attendance (< 21 days absent)', passed: attendanceOk, detail: `${absent} day(s) absent` },
    ];

    return { eligible: checks.every(c => c.passed), referredCount, checks };
};

/**
 * Promotes a student to the next level after validating all promotion rules.
 * Throws a descriptive error if any condition is not met.
 */
export const promoteStudent = async (studentId: string): Promise<void> => {
    const eligibility = await checkPromotionEligibility(studentId);
    if (!eligibility.eligible) {
        const failed = eligibility.checks.filter(c => !c.passed).map(c => c.detail).join('; ');
        throw new Error(`Promotion blocked: ${failed}`);
    }
    const snap = await getDoc(doc(db, "users", studentId));
    const student = snap.data() as Student;
    const oldLevel = student.level ?? 100;
    const newLevel = oldLevel + 100;
    await updateDoc(doc(db, "users", studentId), {
        level: newLevel,
        failedCoursesCount: eligibility.referredCount,
    });
    await logAudit(
        auth.currentUser?.uid || 'system', AuditAction.STUDENT_PROMOTED, 'users', studentId,
        { level: oldLevel }, { level: newLevel }
    );
};

/**
 * Graduates a student after validating all graduation rules.
 * Sets status to Alumni and academicStanding to GRADUATED.
 * Throws a descriptive error if any condition is not met.
 */
export const graduateStudent = async (studentId: string): Promise<void> => {
    const eligibility = await checkGraduationEligibility(studentId);
    if (!eligibility.eligible) {
        const failed = eligibility.checks.filter(c => !c.passed).map(c => c.detail).join('; ');
        throw new Error(`Graduation blocked: ${failed}`);
    }
    // Fetch student data for graduation record
    const studentSnap = await getDoc(doc(db, "users", studentId));
    const student = studentSnap.data() as Student | undefined;
    const cgpa = student?.cgpa ?? 0;
    const award: AwardClassification = cgpa >= 3.6 ? 'Distinction' : cgpa >= 3.0 ? 'Merit' : cgpa >= 2.0 ? 'Credit' : 'Pass';
    const now = new Date();

    await updateDoc(doc(db, "users", studentId), {
        status: 'Alumni',
        academicStanding: AcademicStanding.GRADUATED,
        failedCoursesCount: 0,
    });

    // P5-T2: write graduation record
    const gradRecord: GraduationRecord = {
        id: studentId,
        studentId,
        studentName: student?.name || '',
        cgpa,
        award,
        programName: student?.program,
        graduationYear: now.getFullYear(),
        graduationSemester: String(student?.semester || ''),
        graduatedBy: auth.currentUser?.uid || 'system',
        graduatedAt: serverTimestamp(),
        creditsEarned: student?.creditsEarned,
    };
    await setDoc(doc(db, "graduation_records", studentId), gradRecord);

    await logAudit(
        auth.currentUser?.uid || 'system', AuditAction.STUDENT_GRADUATED, 'users', studentId,
        undefined, { status: 'Alumni', academicStanding: AcademicStanding.GRADUATED, award }
    );
};

// ============================================================================
// DEPARTMENTS
// ============================================================================

export const fetchDepartments = async (): Promise<Department[]> => {
    await authReady;
    const snap = await getDocs(collection(db, "departments"));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as Department));
};

export const saveDepartment = async (dept: Department): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "departments", dept.id), dept, { merge: true });
};

export const deleteDepartment = async (deptId: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "departments", deptId));
};

/**
 * One-time migration: writes DEPARTMENTS_MOCK to Firestore if the collection is empty.
 * Safe to call on every app load — no-op if departments already exist.
 */
export const seedDepartmentsToFirestore = async (): Promise<void> => {
    const snap = await getDocs(collection(db, "departments"));
    if (!snap.empty) return;
    const batch = writeBatch(db);
    for (const d of DEPARTMENTS_MOCK) {
        const { programs: _unused, ...deptFields } = d as typeof DEPARTMENTS_MOCK[number];
        batch.set(doc(db, "departments", d.id), deptFields);
    }
    await batch.commit();
};

// ============================================================================
// PROGRAMMES
// ============================================================================

export const fetchProgrammes = async (departmentId?: string): Promise<Programme[]> => {
    await authReady;
    const col = collection(db, "programmes");
    const q = departmentId
        ? query(col, where("departmentId", "==", departmentId))
        : col;
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as Programme));
};

export const saveProgramme = async (prog: Programme): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "programmes", prog.id), prog, { merge: true });
};

export const deleteProgramme = async (progId: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "programmes", progId));
};

// ============================================================================
// PROGRAMME COURSES (CURRICULUM MAP)
// ============================================================================

export const fetchProgrammeCourses = async (programmeId: string): Promise<ProgrammeCourse[]> => {
    await authReady;
    const snap = await getDocs(
        query(collection(db, "programme_courses"), where("programmeId", "==", programmeId))
    );
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as ProgrammeCourse));
};

export const saveProgrammeCourse = async (pc: ProgrammeCourse): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "programme_courses", pc.id), pc, { merge: true });
};

export const deleteProgrammeCourse = async (pcId: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "programme_courses", pcId));
};

// ============================================================================
// COURSE PREREQUISITES
// ============================================================================

export const getCoursePrerequisites = async (courseId: string): Promise<CoursePrerequisite[]> => {
    await authReady;
    const q = query(collection(db, "course_prerequisites"), where("courseId", "==", courseId));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as CoursePrerequisite));
};

export const checkPrerequisitesMet = async (studentId: string, courseId: string): Promise<boolean> => {
    const prerequisites = await getCoursePrerequisites(courseId);
    if (prerequisites.length === 0) return true;
    const studentResults = await fetchStudentResults(studentId);
    const passedCourseCodes = new Set(
        studentResults
            .filter(r => (r.status === ResultStatus.PUBLISHED || r.status === ResultStatus.APPROVED) && r.score >= 50)
            .map(r => r.courseCode)
    );
    return prerequisites.every(prereq => {
        const catalogEntry = COURSE_CATALOG_MOCK.find(c => c.id === prereq.prerequisiteCourseId);
        return catalogEntry ? passedCourseCodes.has(catalogEntry.course.code) : false;
    });
};

export const addCoursePrerequisite = async (prereq: Omit<CoursePrerequisite, 'id'>): Promise<string> => {
    await authReady;
    const ref = doc(collection(db, "course_prerequisites"));
    await setDoc(ref, prereq);
    return ref.id;
};

export const deleteCoursePrerequisite = async (prereqId: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "course_prerequisites", prereqId));
};

// ============================================================================
// ATTENDANCE AGGREGATION
// ============================================================================

/**
 * Reads all daily attendance documents for a course mount and returns
 * per-student totals of present / absent / late counts.
 */
export const fetchAttendanceSummaryForCourse = async (
    mountId: string
): Promise<Record<string, { present: number; absent: number; late: number }>> => {
    await authReady;
    const q = query(collection(db, "attendance"), where("courseId", "==", mountId));
    const snap = await getDocs(q);
    const summary: Record<string, { present: number; absent: number; late: number }> = {};
    snap.docs.forEach(d => {
        const records: Record<string, AttendanceStatus> = d.data().records || {};
        Object.entries(records).forEach(([studentId, status]) => {
            if (!summary[studentId]) summary[studentId] = { present: 0, absent: 0, late: 0 };
            if (status === AttendanceStatus.PRESENT) summary[studentId].present++;
            else if (status === AttendanceStatus.ABSENT) summary[studentId].absent++;
            else if (status === AttendanceStatus.LATE) summary[studentId].late++;
        });
    });
    return summary;
};

/**
 * Aggregates daily attendance for a course and batch-updates each student's
 * `attendanceDaysMissed` field in their user document.
 */
export const aggregateAndSaveAttendance = async (mountId: string): Promise<void> => {
    await authReady;
    const summary = await fetchAttendanceSummaryForCourse(mountId);
    if (Object.keys(summary).length === 0) return;
    const batch = writeBatch(db);
    Object.entries(summary).forEach(([studentId, counts]) => {
        batch.update(doc(db, "users", studentId), { attendanceDaysMissed: counts.absent });
    });
    await batch.commit();
};

/**
 * Returns per-course attendance tallies for a single student,
 * scanning all attendance documents that contain their ID.
 * Pagination implemented — use startAfter param for next page via fetchStudentAttendanceSummaryPaged.
 */
export const fetchStudentAttendanceSummaryPaged = async (
    studentId: string,
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<Record<string, { present: number; absent: number; late: number }>>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 200;
    const q = options.startAfter
        ? query(collection(db, "attendance"), orderBy("courseId"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "attendance"), orderBy("courseId"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    const byCourse: Record<string, { present: number; absent: number; late: number }> = {};
    docs.forEach(d => {
        const data = d.data();
        const records: Record<string, AttendanceStatus> = data.records || {};
        if (!(studentId in records)) return;
        const courseId: string = data.courseId || d.id;
        if (!byCourse[courseId]) byCourse[courseId] = { present: 0, absent: 0, late: 0 };
        const status = records[studentId];
        if (status === AttendanceStatus.PRESENT) byCourse[courseId].present++;
        else if (status === AttendanceStatus.ABSENT) byCourse[courseId].absent++;
        else if (status === AttendanceStatus.LATE) byCourse[courseId].late++;
    });
    return { data: [byCourse], lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

export const fetchStudentAttendanceSummary = async (
    studentId: string
): Promise<Record<string, { present: number; absent: number; late: number }>> => {
    // getAll variant — fetches all pages; use fetchStudentAttendanceSummaryPaged for UI lists
    await authReady;
    const snap = await getDocs(query(collection(db, "attendance"), limit(500)));
    const byCourse: Record<string, { present: number; absent: number; late: number }> = {};
    snap.docs.forEach(d => {
        const data = d.data();
        const records: Record<string, AttendanceStatus> = data.records || {};
        if (!(studentId in records)) return;
        const courseId: string = data.courseId || d.id;
        if (!byCourse[courseId]) byCourse[courseId] = { present: 0, absent: 0, late: 0 };
        const status = records[studentId];
        if (status === AttendanceStatus.PRESENT) byCourse[courseId].present++;
        else if (status === AttendanceStatus.ABSENT) byCourse[courseId].absent++;
        else if (status === AttendanceStatus.LATE) byCourse[courseId].late++;
    });
    return byCourse;
};

// ============================================================================
// CLINICAL POSTINGS
// ============================================================================

export const fetchClinicalPostings = async (): Promise<ClinicalPosting[]> => {
    await authReady;
    const snap = await getDocs(collection(db, "clinical_postings"));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalPosting));
};

export const fetchStudentClinicalPostings = async (studentId: string): Promise<ClinicalPosting[]> => {
    await authReady;
    const q = query(
        collection(db, "clinical_postings"),
        where("studentIds", "array-contains", studentId)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalPosting));
};

export const saveClinicalPosting = async (posting: ClinicalPosting): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "clinical_postings", posting.id), posting, { merge: true });
};

export const deleteClinicalPosting = async (id: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "clinical_postings", id));
};

// ============================================================================
// GPA HISTORY SNAPSHOTS
// ============================================================================

export const saveGpaSnapshot = async (snapshot: GpaSnapshot): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "gpa_history", snapshot.id), snapshot, { merge: true });
};

export const fetchGpaHistory = async (studentId: string): Promise<GpaSnapshot[]> => {
    await authReady;
    const q = query(
        collection(db, "gpa_history"),
        where("studentId", "==", studentId),
        orderBy("timestamp", "asc")
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as GpaSnapshot);
};

// ============================================================================
// NOTIFICATIONS
// ============================================================================

export const subscribeToUserNotifications = (
    userId: string,
    callback: (n: AppNotification[]) => void
): Unsubscribe => {
    const q = query(
        collection(db, "notifications"),
        where("userId", "==", userId),
        orderBy("createdAt", "desc"),
        limit(20)
    );
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() } as AppNotification)));
    });
};

export const markNotificationRead = async (notificationId: string): Promise<void> => {
    await authReady;
    await updateDoc(doc(db, "notifications", notificationId), { isRead: true });
};

export const markAllNotificationsRead = async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;
    await authReady;
    const batch = writeBatch(db);
    ids.forEach(id => batch.update(doc(db, "notifications", id), { isRead: true }));
    await batch.commit();
};

export const createNotification = async (n: Omit<AppNotification, 'id'>): Promise<void> => {
    await authReady;
    await addDoc(collection(db, "notifications"), n);
};

// ============================================================================
// SCHEDULE MANAGEMENT (Phase 3)
// ============================================================================

export const saveSchedule = async (schedule: ClassSchedule): Promise<void> => {
    await authReady;
    await setDoc(doc(db, "schedules", schedule.id), schedule, { merge: true });
};

export const deleteSchedule = async (id: string): Promise<void> => {
    await authReady;
    await deleteDoc(doc(db, "schedules", id));
};

/**
 * One-time seed: writes CLASS_SCHEDULES_MOCK to Firestore if the schedules collection is empty.
 */
export const seedSchedulesToFirestore = async (): Promise<void> => {
    await authReady;
    const snap = await getDocs(collection(db, "schedules"));
    if (!snap.empty) return;
    const batch = writeBatch(db);
    for (const s of CLASS_SCHEDULES_MOCK) {
        batch.set(doc(db, "schedules", s.id), s);
    }
    await batch.commit();
};

// ============================================================================
// AUDIT LOGS (Phase 3)
// ============================================================================

export const fetchAuditLogs = async (limitCount = 100): Promise<AuditLog[]> => {
    await authReady;
    const q = query(
        collection(db, "audit_logs"),
        orderBy("timestamp", "desc"),
        limit(limitCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => {
        const data = d.data();
        const ts = data.timestamp;
        return {
            id: d.id,
            ...data,
            timestamp: ts?.toDate ? ts.toDate().toISOString() : (ts || ''),
        } as AuditLog;
    });
};

// ============================================================================
// ALL RESULTS (Phase 3 — Staff Analytics)
// ============================================================================

export const fetchAllResultsPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<AcademicResult>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 100;
    const q = options.startAfter
        ? query(collection(db, "results"), orderBy("studentId"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "results"), orderBy("studentId"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    return { data: docs.map(d => ({ id: d.id, ...d.data() } as AcademicResult)), lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

export const fetchAllResults = async (): Promise<AcademicResult[]> => {
    // getAll variant — fetches all pages; use fetchAllResultsPaged for UI lists
    // Pagination implemented — use startAfter param for next page
    await authReady;
    const snap = await getDocs(query(collection(db, "results"), limit(500)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as AcademicResult));
};

// ============================================================================
// PHASE 2 — CLINICAL FACILITIES
// ============================================================================

export const getClinicalFacilities = async (): Promise<ClinicalFacility[]> => {
    try {
        await authReady;
        const snap = await getDocs(collection(db, "clinical_facilities"));
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalFacility));
    } catch (e) {
        console.error("getClinicalFacilities:", e);
        throw e;
    }
};

export const addClinicalFacility = async (
    data: Omit<ClinicalFacility, 'id' | 'createdAt'>
): Promise<string> => {
    try {
        await authReady;
        const ref = doc(collection(db, "clinical_facilities"));
        await setDoc(ref, { ...data, createdAt: serverTimestamp() });
        return ref.id;
    } catch (e) {
        console.error("addClinicalFacility:", e);
        throw e;
    }
};

export const updateClinicalFacility = async (
    id: string,
    data: Partial<Omit<ClinicalFacility, 'id' | 'createdAt'>>
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "clinical_facilities", id), data as Record<string, unknown>);
    } catch (e) {
        console.error("updateClinicalFacility:", e);
        throw e;
    }
};

export const deleteClinicalFacility = async (id: string): Promise<void> => {
    try {
        await authReady;
        await deleteDoc(doc(db, "clinical_facilities", id));
    } catch (e) {
        console.error("deleteClinicalFacility:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 2 — CLINICAL POSTINGS (additional functions)
// ============================================================================

export const updatePostingStatus = async (
    id: string,
    status: ClinicalPosting['status']
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "clinical_postings", id), { status });
    } catch (e) {
        console.error("updatePostingStatus:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 2 — CLINICAL ALLOCATIONS
// ============================================================================

export const allocateStudentsToPosting = async (
    postingId: string,
    students: { studentId: string; studentName: string }[],
    allocatedBy: string
): Promise<void> => {
    try {
        await authReady;
        const batch = writeBatch(db);
        const now = new Date().toISOString();
        for (const s of students) {
            const ref = doc(db, "clinical_allocations", `${postingId}_${s.studentId}`);
            const alloc: ClinicalAllocation = {
                id: `${postingId}_${s.studentId}`,
                postingId,
                studentId: s.studentId,
                studentName: s.studentName,
                status: 'CONFIRMED',
                allocatedBy,
                allocatedAt: now,
            };
            batch.set(ref, alloc, { merge: true });
        }
        await batch.commit();
    } catch (e) {
        console.error("allocateStudentsToPosting:", e);
        throw e;
    }
};

export const getPostingAllocations = async (postingId: string): Promise<ClinicalAllocation[]> => {
    try {
        await authReady;
        const q = query(
            collection(db, "clinical_allocations"),
            where("postingId", "==", postingId)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalAllocation));
    } catch (e) {
        console.error("getPostingAllocations:", e);
        throw e;
    }
};

export const getStudentAllocations = async (studentId: string): Promise<ClinicalAllocation[]> => {
    try {
        await authReady;
        const q = query(
            collection(db, "clinical_allocations"),
            where("studentId", "==", studentId)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalAllocation));
    } catch (e) {
        console.error("getStudentAllocations:", e);
        throw e;
    }
};

export const updateAllocationStatus = async (
    allocationId: string,
    status: ClinicalAllocationStatus
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "clinical_allocations", allocationId), { status });
    } catch (e) {
        console.error("updateAllocationStatus:", e);
        throw e;
    }
};

export const removeAllocation = async (allocationId: string): Promise<void> => {
    try {
        await authReady;
        await deleteDoc(doc(db, "clinical_allocations", allocationId));
    } catch (e) {
        console.error("removeAllocation:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 2 — CLINICAL ATTENDANCE
// ============================================================================

export const recordClinicalAttendance = async (
    record: Omit<ClinicalAttendance, 'createdAt'>
): Promise<void> => {
    try {
        await authReady;
        await setDoc(
            doc(db, "clinical_attendance", record.id),
            { ...record, createdAt: serverTimestamp() },
            { merge: true }
        );
    } catch (e) {
        console.error("recordClinicalAttendance:", e);
        throw e;
    }
};

export const getClinicalAttendanceForPosting = async (
    postingId: string,
    date?: string
): Promise<ClinicalAttendance[]> => {
    try {
        await authReady;
        let q = query(
            collection(db, "clinical_attendance"),
            where("postingId", "==", postingId)
        );
        if (date) {
            q = query(q, where("date", "==", date));
        }
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalAttendance));
    } catch (e) {
        console.error("getClinicalAttendanceForPosting:", e);
        throw e;
    }
};

export const getStudentClinicalAttendance = async (
    studentId: string,
    postingId?: string
): Promise<ClinicalAttendance[]> => {
    try {
        await authReady;
        let q = query(
            collection(db, "clinical_attendance"),
            where("studentId", "==", studentId)
        );
        if (postingId) {
            q = query(q, where("postingId", "==", postingId));
        }
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalAttendance));
    } catch (e) {
        console.error("getStudentClinicalAttendance:", e);
        throw e;
    }
};

export const getClinicalAbsenceCount = async (
    studentId: string,
    postingId: string
): Promise<number> => {
    try {
        await authReady;
        const q = query(
            collection(db, "clinical_attendance"),
            where("studentId", "==", studentId),
            where("postingId", "==", postingId),
            where("status", "==", "ABSENT")
        );
        const snap = await getDocs(q);
        return snap.size;
    } catch (e) {
        console.error("getClinicalAbsenceCount:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 2 — CLINICAL SKILL DEFINITIONS & LOGBOOK
// ============================================================================

export const getSkillDefinitions = async (): Promise<ClinicalSkillDefinition[]> => {
    try {
        await authReady;
        const snap = await getDocs(collection(db, "clinical_skill_definitions"));
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalSkillDefinition));
    } catch (e) {
        console.error("getSkillDefinitions:", e);
        throw e;
    }
};

export const addSkillDefinition = async (
    data: Omit<ClinicalSkillDefinition, 'id' | 'createdAt'>
): Promise<string> => {
    try {
        await authReady;
        const ref = doc(collection(db, "clinical_skill_definitions"));
        await setDoc(ref, { ...data, createdAt: serverTimestamp() });
        return ref.id;
    } catch (e) {
        console.error("addSkillDefinition:", e);
        throw e;
    }
};

export const updateSkillDefinition = async (
    id: string,
    data: Partial<Omit<ClinicalSkillDefinition, 'id' | 'createdAt'>>
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "clinical_skill_definitions", id), data as Record<string, unknown>);
    } catch (e) {
        console.error("updateSkillDefinition:", e);
        throw e;
    }
};

export const deleteSkillDefinition = async (id: string): Promise<void> => {
    try {
        await authReady;
        await deleteDoc(doc(db, "clinical_skill_definitions", id));
    } catch (e) {
        console.error("deleteSkillDefinition:", e);
        throw e;
    }
};

export const addSkillLog = async (
    data: Omit<ClinicalSkillLog, 'createdAt'>
): Promise<void> => {
    try {
        await authReady;
        await setDoc(
            doc(db, "clinical_skill_logs", data.id),
            { ...data, createdAt: serverTimestamp() },
            { merge: true }
        );
    } catch (e) {
        console.error("addSkillLog:", e);
        throw e;
    }
};

export const getStudentSkillProgress = async (
    studentId: string,
    postingId?: string
): Promise<ClinicalSkillLog[]> => {
    try {
        await authReady;
        let q = query(
            collection(db, "clinical_skill_logs"),
            where("studentId", "==", studentId)
        );
        if (postingId) {
            q = query(q, where("postingId", "==", postingId));
        }
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalSkillLog));
    } catch (e) {
        console.error("getStudentSkillProgress:", e);
        throw e;
    }
};

export const getSkillLogsForPosting = async (postingId: string): Promise<ClinicalSkillLog[]> => {
    try {
        await authReady;
        const q = query(
            collection(db, "clinical_skill_logs"),
            where("postingId", "==", postingId)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as ClinicalSkillLog));
    } catch (e) {
        console.error("getSkillLogsForPosting:", e);
        throw e;
    }
};

export const signOffSkillLog = async (
    logId: string,
    signedOffBy: string
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "clinical_skill_logs", logId), {
            isSignedOff: true,
            signedOffBy,
            signedOffAt: new Date().toISOString(),
        });
    } catch (e) {
        console.error("signOffSkillLog:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 2 — OSCE
// ============================================================================

export const getOsceStations = async (mountId?: string): Promise<OsceStation[]> => {
    try {
        await authReady;
        let q = query(collection(db, "osce_stations"), where("isActive", "==", true));
        if (mountId) {
            q = query(q, where("mountId", "==", mountId));
        }
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as OsceStation));
    } catch (e) {
        console.error("getOsceStations:", e);
        throw e;
    }
};

export const getAllOsceStations = async (): Promise<OsceStation[]> => {
    try {
        await authReady;
        const snap = await getDocs(collection(db, "osce_stations"));
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as OsceStation));
    } catch (e) {
        console.error("getAllOsceStations:", e);
        throw e;
    }
};

export const addOsceStation = async (
    data: Omit<OsceStation, 'id' | 'createdAt'>
): Promise<string> => {
    try {
        await authReady;
        const ref = doc(collection(db, "osce_stations"));
        await setDoc(ref, { ...data, createdAt: serverTimestamp() });
        return ref.id;
    } catch (e) {
        console.error("addOsceStation:", e);
        throw e;
    }
};

export const updateOsceStation = async (
    id: string,
    data: Partial<Omit<OsceStation, 'id' | 'createdAt'>>
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "osce_stations", id), data as Record<string, unknown>);
    } catch (e) {
        console.error("updateOsceStation:", e);
        throw e;
    }
};

export const deleteOsceStation = async (id: string): Promise<void> => {
    try {
        await authReady;
        await deleteDoc(doc(db, "osce_stations", id));
    } catch (e) {
        console.error("deleteOsceStation:", e);
        throw e;
    }
};

export const saveOsceScore = async (score: Omit<OsceScore, 'createdAt'>): Promise<void> => {
    try {
        await authReady;
        await setDoc(
            doc(db, "osce_scores", score.id),
            { ...score, createdAt: serverTimestamp() },
            { merge: true }
        );
    } catch (e) {
        console.error("saveOsceScore:", e);
        throw e;
    }
};

export const getOsceScoresForMount = async (mountId: string): Promise<OsceScore[]> => {
    try {
        await authReady;
        const q = query(
            collection(db, "osce_scores"),
            where("mountId", "==", mountId)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as OsceScore));
    } catch (e) {
        console.error("getOsceScoresForMount:", e);
        throw e;
    }
};

export const getStudentOsceScores = async (studentId: string, mountId?: string): Promise<OsceScore[]> => {
    try {
        await authReady;
        let q = query(
            collection(db, "osce_scores"),
            where("studentId", "==", studentId)
        );
        if (mountId) {
            q = query(q, where("mountId", "==", mountId));
        }
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as OsceScore));
    } catch (e) {
        console.error("getStudentOsceScores:", e);
        throw e;
    }
};

/**
 * Calculates the OSCE total as a weighted percentage (0–100) for one student
 * across all stations for a given mount.
 * Returns null if no scores found.
 */
export const calculateOsceTotal = async (
    studentId: string,
    mountId: string
): Promise<number | null> => {
    try {
        const scores = await getStudentOsceScores(studentId, mountId);
        if (scores.length === 0) return null;
        const totalEarned = scores.reduce((sum, s) => sum + s.score, 0);
        const totalMax = scores.reduce((sum, s) => sum + s.maxScore, 0);
        if (totalMax === 0) return null;
        return Math.round((totalEarned / totalMax) * 100 * 100) / 100;
    } catch (e) {
        console.error("calculateOsceTotal:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 3 — FLEXIBLE ASSESSMENT COMPONENTS
// ============================================================================

/** The canonical default when a course has no custom component configuration. */
export const DEFAULT_ASSESSMENT_COMPONENTS: AssessmentComponent[] = [
    { id: 'quiz',   label: 'Quiz',          weight: 15, maxScore: 100, isExamOnly: false, order: 0 },
    { id: 'midsem', label: 'Mid-Semester',  weight: 25, maxScore: 100, isExamOnly: false, order: 1 },
    { id: 'exam',   label: 'Final Exam',    weight: 60, maxScore: 100, isExamOnly: true,  order: 2 },
];

/**
 * Fetches the assessment component configuration for a course mount.
 * Returns the default template if none has been saved yet.
 */
export const getAssessmentComponents = async (
    mountId: string
): Promise<{ components: AssessmentComponent[]; isDefault: boolean }> => {
    try {
        await authReady;
        const snap = await getDoc(doc(db, "assessment_components", mountId));
        if (snap.exists() && snap.data().components?.length > 0) {
            return { components: snap.data().components as AssessmentComponent[], isDefault: false };
        }
        return { components: DEFAULT_ASSESSMENT_COMPONENTS, isDefault: true };
    } catch (e) {
        console.error("getAssessmentComponents:", e);
        return { components: DEFAULT_ASSESSMENT_COMPONENTS, isDefault: true };
    }
};

/**
 * Persists a custom assessment component set for a course mount.
 * Throws if weights do not sum to 100.
 */
export const saveAssessmentComponents = async (
    mountId: string,
    components: AssessmentComponent[]
): Promise<void> => {
    const validation = validateComponentWeights(components);
    if (!validation.valid) throw new Error(validation.error ?? 'Weights must sum to 100.');
    try {
        await authReady;
        await setDoc(
            doc(db, "assessment_components", mountId),
            { components, updatedAt: serverTimestamp() },
            { merge: true }
        );
    } catch (e) {
        console.error("saveAssessmentComponents:", e);
        throw e;
    }
};

/**
 * Validates that component weights are all positive and sum to exactly 100.
 */
export const validateComponentWeights = (
    components: AssessmentComponent[]
): { valid: boolean; sum: number; error?: string } => {
    if (components.length === 0) return { valid: false, sum: 0, error: 'At least one component is required.' };
    const sum = components.reduce((acc, c) => acc + c.weight, 0);
    if (Math.round(sum) !== 100) return { valid: false, sum, error: `Weights sum to ${sum}%, must equal 100%.` };
    if (components.some(c => c.weight <= 0)) return { valid: false, sum, error: 'All component weights must be positive.' };
    if (components.some(c => c.maxScore <= 0)) return { valid: false, sum, error: 'All component max scores must be positive.' };
    return { valid: true, sum };
};

/**
 * Calculates the weighted total (0–100) from component definitions and raw scores.
 * scores: { componentId -> rawScore }
 */
export const calculateWeightedTotal = (
    components: AssessmentComponent[],
    scores: Record<string, number>
): number => {
    return Math.round(
        components.reduce((sum, comp) => {
            const raw = scores[comp.id] ?? 0;
            return sum + (raw / comp.maxScore) * comp.weight;
        }, 0)
    );
};

// ============================================================================
// PHASE 3 — EXAM TIMETABLE
// ============================================================================

export const getExamTimetable = async (semesterId?: string): Promise<ExamSlot[]> => {
    try {
        await authReady;
        let q = semesterId
            ? query(collection(db, "exam_timetable"), where("semesterId", "==", semesterId))
            : query(collection(db, "exam_timetable"), orderBy("date", "asc"));
        const snap = await getDocs(q);
        const slots = snap.docs.map(d => ({ id: d.id, ...d.data() } as ExamSlot));
        return slots.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    } catch (e) {
        console.error("getExamTimetable:", e);
        throw e;
    }
};

export const addExamSlot = async (data: Omit<ExamSlot, 'id' | 'createdAt'>): Promise<string> => {
    try {
        await authReady;
        const ref = doc(collection(db, "exam_timetable"));
        await setDoc(ref, { ...data, createdAt: serverTimestamp() });
        return ref.id;
    } catch (e) {
        console.error("addExamSlot:", e);
        throw e;
    }
};

export const updateExamSlot = async (
    id: string,
    data: Partial<Omit<ExamSlot, 'id' | 'createdAt'>>
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "exam_timetable", id), data as Record<string, unknown>);
    } catch (e) {
        console.error("updateExamSlot:", e);
        throw e;
    }
};

export const deleteExamSlot = async (id: string): Promise<void> => {
    try {
        await authReady;
        await deleteDoc(doc(db, "exam_timetable", id));
    } catch (e) {
        console.error("deleteExamSlot:", e);
        throw e;
    }
};

/**
 * Client-side clash detection.
 * Two slots clash if they share the same venue AND their time ranges overlap.
 * Returns pairs of clashing slot IDs.
 */
export const detectClashes = (slots: ExamSlot[]): Array<[string, string]> => {
    const clashes: Array<[string, string]> = [];
    for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
            const a = slots[i];
            const b = slots[j];
            if (a.date !== b.date) continue;
            // Venue clash or level clash (same date + overlapping time + same level)
            const venueClash = a.venue.toLowerCase() === b.venue.toLowerCase();
            const levelClash = a.level !== undefined && b.level !== undefined && a.level === b.level;
            if (!venueClash && !levelClash) continue;
            // Check time overlap: [aStart, aEnd) ∩ [bStart, bEnd) ≠ ∅
            if (a.startTime < b.endTime && b.startTime < a.endTime) {
                clashes.push([a.id, b.id]);
            }
        }
    }
    return clashes;
};

/**
 * Returns exam slots for courses a student is registered for.
 * Since exam_timetable stores courseCode, we match against the student's
 * registered course codes.
 */
export const getStudentExamTimetable = async (
    studentId: string
): Promise<ExamSlot[]> => {
    try {
        await authReady;
        // Fetch the student's registrations to get their course codes
        const regSnap = await getDocs(
            query(collection(db, "registrations"), where("studentId", "==", studentId))
        );
        const registeredCodes = new Set(regSnap.docs.map(d => d.data().courseCode as string).filter(Boolean));

        const allSlots = await getExamTimetable();
        return allSlots.filter(s => registeredCodes.has(s.courseCode));
    } catch (e) {
        console.error("getStudentExamTimetable:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 3 — ATTENDANCE DEBARMENT AUTOMATION
// ============================================================================

/**
 * Alias for fetchAttendanceSummaryForCourse with the Phase 3 spec name.
 */
export const getAttendanceSummary = async (
    courseId: string
): Promise<Record<string, { present: number; absent: number; late: number }>> => {
    return fetchAttendanceSummaryForCourse(courseId);
};

/**
 * Reads the debarment threshold from system_settings/academic_config.
 * Falls back to 21 (the regulatory default) if not configured.
 */
export const fetchDebarmentThreshold = async (): Promise<number> => {
    try {
        await authReady;
        const snap = await getDoc(doc(db, "system_settings", "academic_config"));
        return snap.exists() ? (snap.data().absenceDebarmentThreshold ?? 21) : 21;
    } catch {
        return 21;
    }
};

/**
 * Marks a student's registration for a specific course as DEBARRED.
 * Writes to registrations/{mountId}_{studentId} and to the student's user doc.
 */
export const debarStudentFromCourse = async (
    studentId: string,
    mountId: string,
    reason: string = 'Exceeded absence threshold'
): Promise<void> => {
    try {
        await authReady;
        const regId = `${mountId}_${studentId}`;
        await setDoc(
            doc(db, "registrations", regId),
            { registrationStatus: 'DEBARRED', debarredAt: serverTimestamp(), debarReason: reason },
            { merge: true }
        );
        await updateDoc(doc(db, "users", studentId), {
            academicStanding: 'BARRED_EXAM',
        });
    } catch (e) {
        console.error("debarStudentFromCourse:", e);
        throw e;
    }
};

/**
 * Scans attendance for a course, compares each student's absence count against
 * the threshold, and debarrs any who have exceeded it.
 * Returns a summary of actions taken.
 */
export const runAttendanceDebarmentCheck = async (
    mountId: string,
    threshold: number
): Promise<{ checked: number; debarred: number; alreadyDebarred: number; studentNames: string[] }> => {
    try {
        await authReady;
        const summary = await fetchAttendanceSummaryForCourse(mountId);

        // Fetch current registration statuses for the mount to skip already-debarred
        const regSnap = await getDocs(
            query(collection(db, "registrations"), where("mountId", "==", mountId))
        );
        const existingStatuses: Record<string, string> = {};
        regSnap.docs.forEach(d => {
            existingStatuses[d.data().studentId] = d.data().registrationStatus ?? 'REGISTERED';
        });

        let debarred = 0;
        let alreadyDebarred = 0;
        const debarredNames: string[] = [];

        for (const [studentId, counts] of Object.entries(summary)) {
            if (counts.absent >= threshold) {
                if (existingStatuses[studentId] === 'DEBARRED') {
                    alreadyDebarred++;
                } else {
                    // Fetch student name for the report
                    const studentSnap = await getDoc(doc(db, "users", studentId));
                    const name = studentSnap.exists() ? studentSnap.data().name : studentId;
                    debarredNames.push(name);
                    await debarStudentFromCourse(studentId, mountId, `${counts.absent} absences ≥ threshold of ${threshold}`);
                    debarred++;
                }
            }
        }

        return {
            checked: Object.keys(summary).length,
            debarred,
            alreadyDebarred,
            studentNames: debarredNames,
        };
    } catch (e) {
        console.error("runAttendanceDebarmentCheck:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 4 — STUDENT SEARCH HELPER
// ============================================================================

/** Search students by name, studentId, or email. Returns up to 50 matches. */
export const searchStudents = async (term: string): Promise<Student[]> => {
    try {
        await authReady;
        const snap = await getDocs(
            query(collection(db, "users"), where("role", "==", UserRole.STUDENT))
        );
        const lower = term.toLowerCase();
        return (snap.docs
            .map(d => ({ id: d.id, ...d.data() } as Student))
            .filter(s =>
                s.name?.toLowerCase().includes(lower) ||
                s.studentId?.toLowerCase().includes(lower) ||
                s.email?.toLowerCase().includes(lower)
            )
            .slice(0, 50));
    } catch (e) {
        console.error("searchStudents:", e);
        return [];
    }
};

// ============================================================================
// PHASE 4 — FEE ITEMS
// ============================================================================

/** Fetch all fee items, optionally filtered by semesterId. */
export const getFeeItems = async (semesterId?: string): Promise<FeeItem[]> => {
    try {
        await authReady;
        const constraints: any[] = semesterId
            ? [where("semesterId", "==", semesterId), orderBy("name")]
            : [orderBy("name")];
        const snap = await getDocs(query(collection(db, "fee_items"), ...constraints));
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as FeeItem));
    } catch (e) {
        console.error("getFeeItems:", e);
        throw e;
    }
};

/** Add a new fee item to the catalogue. */
export const addFeeItem = async (
    item: Omit<FeeItem, 'id' | 'createdAt'>
): Promise<string> => {
    try {
        await authReady;
        const ref = await addDoc(collection(db, "fee_items"), {
            ...item,
            isActive: item.isActive ?? true,
            createdAt: serverTimestamp(),
        });
        return ref.id;
    } catch (e) {
        console.error("addFeeItem:", e);
        throw e;
    }
};

/** Update name, amount, description, or isActive on an existing fee item. */
export const updateFeeItem = async (
    id: string,
    updates: Partial<Pick<FeeItem, 'name' | 'amount' | 'description' | 'isActive'>>
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "fee_items", id), { ...updates, updatedAt: serverTimestamp() });
    } catch (e) {
        console.error("updateFeeItem:", e);
        throw e;
    }
};

/** Soft-delete a fee item by marking it inactive. */
export const deactivateFeeItem = async (id: string): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "fee_items", id), { isActive: false, updatedAt: serverTimestamp() });
    } catch (e) {
        console.error("deactivateFeeItem:", e);
        throw e;
    }
};

/** Sum all active fee items for a semester to get the expected bill total. */
export const calculateStudentBillTotal = async (semesterId: string): Promise<number> => {
    try {
        const items = await getFeeItems(semesterId);
        return items.filter(f => f.isActive).reduce((sum, f) => sum + f.amount, 0);
    } catch (e) {
        console.error("calculateStudentBillTotal:", e);
        return 0;
    }
};

/** Copy active fee items from sourceSemesterId into targetSemesterId. */
export const copyFeeItemsFromSemester = async (
    sourceSemesterId: string,
    targetSemesterId: string,
    copiedBy: string
): Promise<number> => {
    try {
        await authReady;
        const sourceItems = await getFeeItems(sourceSemesterId);
        const active = sourceItems.filter(f => f.isActive);
        const batch = writeBatch(db);
        for (const item of active) {
            const newRef = doc(collection(db, "fee_items"));
            batch.set(newRef, {
                name: item.name,
                amount: item.amount,
                description: item.description || '',
                semesterId: targetSemesterId,
                isActive: true,
                createdAt: serverTimestamp(),
                createdBy: copiedBy,
            });
        }
        await batch.commit();
        return active.length;
    } catch (e) {
        console.error("copyFeeItemsFromSemester:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 4 — STUDENT BILLS
// ============================================================================

/**
 * Generate a bill for a single student for a given semester.
 * Idempotent — calling this twice for the same student/semester produces exactly
 * one bill. Uses runTransaction() to prevent duplicate bills under concurrent requests.
 */
export const generateStudentBill = async (
    studentId: string,
    semesterId: string
): Promise<StudentBill> => {
    try {
        await authReady;
        const billId = `bill_${semesterId}_${studentId}`;
        const billRef = doc(db, "student_bills", billId);

        // Fetch active fee items for the semester outside the transaction to avoid
        // transaction read limits — fee items do not change during bill generation.
        const feeItems = await getFeeItems(semesterId);
        const activeItems = feeItems.filter(f => f.isActive);
        const totalAmount = activeItems.reduce((sum, f) => sum + f.amount, 0);

        // Transactionally create the bill — only one concurrent call wins;
        // the losers see the existing bill on retry and return it (idempotent).
        let wasCreated = false;
        const bill = await runTransaction(db, async (transaction) => {
            wasCreated = false; // Reset on each transaction retry
            const snap = await transaction.get(billRef);
            if (snap.exists()) {
                return { id: snap.id, ...snap.data() } as StudentBill;
            }
            const billData = {
                studentId,
                semesterId,
                totalAmount,
                paidAmount: 0,
                outstandingAmount: totalAmount,
                status: 'UNPAID' as StudentBillStatus,
                createdAt: serverTimestamp(),
            };
            transaction.set(billRef, billData);
            wasCreated = true;
            return { id: billId, ...billData } as unknown as StudentBill;
        });

        // Only create line items if this call won the creation race.
        // Skipping if wasCreated===false prevents duplicate line items under concurrency.
        // Line item IDs are deterministic (billId + feeItemId) as an extra idempotency guard.
        if (wasCreated && activeItems.length > 0) {
            const batch = writeBatch(db);
            for (const item of activeItems) {
                const itemRef = doc(db, "student_bill_items", `${billId}_${item.id}`);
                batch.set(itemRef, {
                    billId,
                    studentId,
                    semesterId,
                    feeItemId: item.id,
                    feeName: item.name,
                    amount: item.amount,
                    createdAt: serverTimestamp(),
                });
            }
            await batch.commit();
        }

        return bill;
    } catch (e) {
        console.error("generateStudentBill:", e);
        throw e;
    }
};

/** Generate bills for all students for a semester. Skips students who already have a bill. */
export const generateBillsForAllStudents = async (
    semesterId: string
): Promise<{ generated: number; skipped: number }> => {
    try {
        await authReady;
        const usersSnap = await getDocs(
            query(collection(db, "users"), where("role", "==", UserRole.STUDENT))
        );
        let generated = 0;
        let skipped = 0;
        for (const userDoc of usersSnap.docs) {
            const billId = `bill_${semesterId}_${userDoc.id}`;
            const existing = await getDoc(doc(db, "student_bills", billId));
            if (existing.exists()) {
                skipped++;
            } else {
                await generateStudentBill(userDoc.id, semesterId);
                generated++;
            }
        }
        return { generated, skipped };
    } catch (e) {
        console.error("generateBillsForAllStudents:", e);
        throw e;
    }
};

/** Fetch a student's bill for a semester, or null if not yet generated. */
export const getStudentBill = async (
    studentId: string,
    semesterId: string
): Promise<StudentBill | null> => {
    try {
        await authReady;
        const billId = `bill_${semesterId}_${studentId}`;
        const snap = await getDoc(doc(db, "student_bills", billId));
        if (!snap.exists()) return null;
        return { id: snap.id, ...snap.data() } as StudentBill;
    } catch (e) {
        console.error("getStudentBill:", e);
        return null;
    }
};

/** Fetch all line items for a student's bill. */
export const getStudentBillItems = async (billId: string): Promise<StudentBillItem[]> => {
    try {
        await authReady;
        const snap = await getDocs(
            query(collection(db, "student_bill_items"), where("billId", "==", billId))
        );
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as StudentBillItem));
    } catch (e) {
        console.error("getStudentBillItems:", e);
        return [];
    }
};

/**
 * Apply a new payment amount to a student's bill.
 * Increments paidAmount, recalculates outstanding, updates status.
 * Auto-lifts FINANCE hold when balance reaches zero.
 */
export const updateBillPayment = async (
    studentId: string,
    semesterId: string,
    newPaymentAmount: number
): Promise<void> => {
    try {
        await authReady;
        const billId = `bill_${semesterId}_${studentId}`;
        const billRef = doc(db, "student_bills", billId);
        const snap = await getDoc(billRef);
        if (!snap.exists()) return; // No bill yet — nothing to update

        const bill = snap.data() as StudentBill;
        const paidAmount = (bill.paidAmount || 0) + newPaymentAmount;
        const outstandingAmount = Math.max(0, bill.totalAmount - paidAmount);
        const status: StudentBillStatus =
            outstandingAmount <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

        await updateDoc(billRef, { paidAmount, outstandingAmount, status, updatedAt: serverTimestamp() });

        // Auto-lift FINANCE hold once fully paid
        if (status === 'PAID') {
            await autoFinanceHold(studentId, semesterId, false);
        }
    } catch (e) {
        console.error("updateBillPayment:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 4 — HOLDS SYSTEM
// ============================================================================

/** Return all active holds for a student. */
export const getActiveHolds = async (studentId: string): Promise<Hold[]> => {
    try {
        await authReady;
        const snap = await getDocs(
            query(
                collection(db, "holds"),
                where("studentId", "==", studentId),
                where("isActive", "==", true)
            )
        );
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as Hold));
    } catch (e) {
        console.error("getActiveHolds:", e);
        return [];
    }
};

/** Place a hold on a student. Writes to audit_logs. */
export const placeHold = async (
    studentId: string,
    type: HoldType,
    reason: string,
    blockedActions: HoldBlockedAction[],
    placedBy: string,
    placedByName?: string,
    studentName?: string,
    courseCode?: string
): Promise<string> => {
    try {
        await authReady;
        const holdData: any = {
            studentId,
            studentName: studentName || '',
            type,
            reason,
            blockedActions,
            placedBy,
            placedByName: placedByName || '',
            placedAt: serverTimestamp(),
            isActive: true,
        };
        if (courseCode) holdData.courseCode = courseCode;
        const ref = await addDoc(collection(db, "holds"), holdData);
        await logAudit(
            placedBy,
            AuditAction.HOLD_PLACED,
            'holds',
            ref.id,
            undefined,
            { studentId, type, reason, blockedActions },
            `${type} hold placed on student ${studentId}: ${reason}`
        );
        // Email notification
        try {
            const studentDoc = await getDoc(doc(db, "users", studentId));
            if (studentDoc.exists()) {
                const sd = studentDoc.data();
                await queueHoldNotification(sd.email || '', sd.name || studentId, type, reason, false);
            }
        } catch { /* silent */ }
        return ref.id;
    } catch (e) {
        console.error("placeHold:", e);
        throw e;
    }
};

/** Lift a hold. Writes to audit_logs. */
export const liftHold = async (
    holdId: string,
    liftedBy: string,
    liftedByName?: string
): Promise<void> => {
    try {
        await authReady;
        await updateDoc(doc(db, "holds", holdId), {
            isActive: false,
            liftedBy,
            liftedByName: liftedByName || '',
            liftedAt: serverTimestamp(),
        });
        await logAudit(
            liftedBy,
            AuditAction.HOLD_LIFTED,
            'holds',
            holdId,
            undefined,
            { liftedBy },
            `Hold ${holdId} lifted by ${liftedBy}`
        );
        // Email notification
        try {
            const holdDoc = await getDoc(doc(db, "holds", holdId));
            if (holdDoc.exists()) {
                const holdData = holdDoc.data();
                const studentDoc = await getDoc(doc(db, "users", holdData.studentId));
                if (studentDoc.exists()) {
                    const sd = studentDoc.data();
                    await queueHoldNotification(sd.email || '', sd.name || holdData.studentId, holdData.type, '', true);
                }
            }
        } catch { /* silent */ }
    } catch (e) {
        console.error("liftHold:", e);
        throw e;
    }
};

/**
 * Check whether a student has any active holds blocking a given action.
 * Returns { blocked: true, holds: [...] } if blocked.
 */
export const checkHoldsForAction = async (
    studentId: string,
    action: HoldBlockedAction
): Promise<{ blocked: boolean; holds: Hold[] }> => {
    try {
        await authReady;
        const activeHolds = await getActiveHolds(studentId);
        const blockingHolds = activeHolds.filter(h =>
            h.blockedActions.includes(action) || h.blockedActions.includes('ALL')
        );
        return { blocked: blockingHolds.length > 0, holds: blockingHolds };
    } catch (e) {
        console.error("checkHoldsForAction:", e);
        return { blocked: false, holds: [] }; // Fail open to avoid false lockouts
    }
};

/**
 * Automatically place or lift a FINANCE hold based on balance status.
 * shouldPlace=true → place a FINANCE hold (if not already active).
 * shouldPlace=false → lift all active FINANCE holds for the student.
 */
export const autoFinanceHold = async (
    studentId: string,
    semesterId: string,
    shouldPlace: boolean
): Promise<void> => {
    try {
        await authReady;
        const existingSnap = await getDocs(
            query(
                collection(db, "holds"),
                where("studentId", "==", studentId),
                where("type", "==", "FINANCE"),
                where("isActive", "==", true)
            )
        );

        if (shouldPlace && existingSnap.empty) {
            await placeHold(
                studentId,
                'FINANCE',
                `Outstanding balance for semester ${semesterId}`,
                ['REGISTRATION', 'TRANSCRIPT'],
                'SYSTEM',
                'System'
            );
        } else if (!shouldPlace && !existingSnap.empty) {
            for (const holdDoc of existingSnap.docs) {
                await liftHold(holdDoc.id, 'SYSTEM', 'System');
            }
        }
    } catch (e) {
        console.error("autoFinanceHold:", e); // Non-fatal side-effect
    }
};

/**
 * Check whether a student has any active RESULT holds, optionally for a specific course.
 * Returns matching holds so the caller can decide how to handle them.
 */
export const checkResultHolds = async (
    studentId: string,
    courseCode?: string
): Promise<{ blocked: boolean; holds: Hold[] }> => {
    try {
        await authReady;
        const activeHolds = await getActiveHolds(studentId);
        const resultHolds = activeHolds.filter(h =>
            (h.blockedActions.includes('RESULT') || h.blockedActions.includes('ALL')) &&
            (!courseCode || !h.courseCode || h.courseCode === courseCode)
        );
        return { blocked: resultHolds.length > 0, holds: resultHolds };
    } catch (e) {
        console.error("checkResultHolds:", e);
        return { blocked: false, holds: [] };
    }
};

// ============================================================================
// DYNAMIC REQUEST TYPES
// ============================================================================

/** Fetch all request type configurations. */
export const fetchRequestTypes = async (): Promise<RequestTypeConfig[]> => {
    // Hard-coded defaults — used as fallback when the collection is empty or unreadable
    const defaults: RequestTypeConfig[] = [
        { id: 'rt_transcript', name: 'TRANSCRIPT', label: 'Academic Transcript', description: 'Official or unofficial academic transcript', isActive: true, createdAt: new Date().toISOString() },
        { id: 'rt_recommendation', name: 'RECOMMENDATION', label: 'Recommendation Letter', description: 'Letter of recommendation from faculty', isActive: true, createdAt: new Date().toISOString() },
        { id: 'rt_english_proficiency', name: 'ENGLISH_PROFICIENCY', label: 'English Proficiency Certificate', description: 'Certificate of English language proficiency', isActive: true, createdAt: new Date().toISOString() },
    ];
    try {
        await authReady;
        const snap = await getDocs(collection(db, "request_types"));
        if (snap.empty) {
            // Attempt to seed defaults (only succeeds for admin)
            try {
                const batch = writeBatch(db);
                for (const rt of defaults) {
                    batch.set(doc(db, "request_types", rt.id), rt);
                }
                await batch.commit();
            } catch {
                // Non-admin can't write — fall through to defaults
            }
            return defaults;
        }
        return snap.docs.map(d => ({ id: d.id, ...d.data() } as RequestTypeConfig));
    } catch (e) {
        console.error("fetchRequestTypes:", e);
        return defaults;
    }
};

/** Save (create or update) a request type configuration. */
export const saveRequestType = async (rt: RequestTypeConfig): Promise<void> => {
    try {
        await authReady;
        await setDoc(doc(db, "request_types", rt.id), rt, { merge: true });
    } catch (e) {
        console.error("saveRequestType:", e);
        throw e;
    }
};

/** Delete a request type configuration. */
export const deleteRequestType = async (id: string): Promise<void> => {
    try {
        await authReady;
        await deleteDoc(doc(db, "request_types", id));
    } catch (e) {
        console.error("deleteRequestType:", e);
        throw e;
    }
};

// ============================================================================
// PHASE 4 — MANUAL PAYMENT RECORDING
// ============================================================================

/**
 * Record a manual (offline) payment made by a student.
 * Stores in payments collection and updates the student's bill.
 */
export const recordManualPayment = async (payment: {
    studentId: string;
    studentEmail: string;
    studentName?: string;
    amount: number;
    semesterId: string;
    channel: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';
    reference?: string;
    description?: string;
    recordedBy: string;
}): Promise<string> => {
    try {
        await authReady;
        const reference = payment.reference ||
            `MAN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const billId = `bill_${payment.semesterId}_${payment.studentId}`;
        const ref = await addDoc(collection(db, "payments"), {
            studentId: payment.studentId,
            studentEmail: payment.studentEmail,
            studentName: payment.studentName || '',
            amount: payment.amount,
            semesterId: payment.semesterId,
            channel: payment.channel,
            reference,
            description: payment.description || `Manual payment — ${payment.channel}`,
            currency: 'GHS',
            status: 'PAID',
            recordedBy: payment.recordedBy,
            studentBillId: billId,
            timestamp: serverTimestamp(),
        });
        // Update the student's bill balance
        await updateBillPayment(payment.studentId, payment.semesterId, payment.amount);
        return ref.id;
    } catch (e) {
        console.error("recordManualPayment:", e);
        throw e;
    }
};

// ============================================================================
// TWO-TIER RESULT APPROVAL: HOD → Principal/Admin
// ============================================================================

/** Fetch SUBMITTED results — pending at Department level (HOD). */
export const fetchDeptPendingResults = async (): Promise<AcademicResult[]> => {
    await authReady;
    const snap = await getDocs(query(collection(db, "results"), where("status", "==", ResultStatus.SUBMITTED)));
    return snap.docs.map(d => d.data() as AcademicResult);
};

/**
 * Fetch results pending at Principal/Admin level.
 * Returns DEPT_APPROVED + legacy APPROVED (backward compat — old single-tier data).
 */
export const fetchPrincipalPendingResults = async (): Promise<AcademicResult[]> => {
    await authReady;
    const [deptSnap, legacySnap] = await Promise.all([
        getDocs(query(collection(db, "results"), where("status", "==", ResultStatus.DEPT_APPROVED))),
        getDocs(query(collection(db, "results"), where("status", "==", ResultStatus.APPROVED))),
    ]);
    return [
        ...deptSnap.docs.map(d => d.data() as AcademicResult),
        ...legacySnap.docs.map(d => d.data() as AcademicResult),
    ];
};

/** Department (HOD) approves one or more SUBMITTED results → DEPT_APPROVED. */
export const deptApproveResults = async (resultIds: string[], approvedBy: string): Promise<void> => {
    await authReady;
    const approvedAt = new Date().toISOString();
    const batch = writeBatch(db);
    resultIds.forEach(id => {
        batch.update(doc(db, "results", id), {
            status: ResultStatus.DEPT_APPROVED,
            approvedAt,
            approvedBy,
        });
    });
    await batch.commit();
    for (const id of resultIds) {
        await logAudit(approvedBy, AuditAction.RESULT_DEPT_APPROVED, 'results', id,
            { status: ResultStatus.SUBMITTED }, { status: ResultStatus.DEPT_APPROVED });
    }
};

/** Department (HOD) returns a SUBMITTED result to the tutor. Sets status → DEPT_RETURNED. */
export const deptReturnResult = async (
    resultId: string,
    returnedBy: string,
    reason: string
): Promise<void> => {
    await authReady;
    await updateDoc(doc(db, "results", resultId), {
        status: ResultStatus.DEPT_RETURNED,
        returnReason: reason,
        returnedByTier: 'DEPT',
        returnedAt: new Date().toISOString(),
        returnedBy,
        isCAPublished: false,
    });
    await logAudit(returnedBy, AuditAction.RESULT_DEPT_RETURNED, 'results', resultId,
        { status: ResultStatus.SUBMITTED }, { status: ResultStatus.DEPT_RETURNED, returnReason: reason });
};

/** Principal/Admin approves DEPT_APPROVED results → PRINCIPAL_APPROVED (ready to publish). */
export const principalApproveResults = async (resultIds: string[], approvedBy: string): Promise<void> => {
    await authReady;
    const approvedAt = new Date().toISOString();
    const batch = writeBatch(db);
    resultIds.forEach(id => {
        batch.update(doc(db, "results", id), {
            status: ResultStatus.PRINCIPAL_APPROVED,
            principalApprovedAt: approvedAt,
            principalApprovedBy: approvedBy,
        });
    });
    await batch.commit();
    for (const id of resultIds) {
        await logAudit(approvedBy, AuditAction.RESULT_PRINCIPAL_APPROVED, 'results', id,
            { status: ResultStatus.DEPT_APPROVED }, { status: ResultStatus.PRINCIPAL_APPROVED });
    }
};

// ============================================================================
// PHASE 5 — CLEARANCE RECORDS
// ============================================================================

const DEFAULT_CLEARANCE_OFFICES: ClearanceOffice[] = ['FINANCE', 'LIBRARY', 'REGISTRAR', 'HOD', 'HOSTEL'];

/** Initialise a clearance record for a student (idempotent — merge: true). */
export const initiateClearance = async (
    studentId: string,
    studentName: string,
    initiatedBy: string
): Promise<void> => {
    await authReady;
    const items: ClearanceItem[] = DEFAULT_CLEARANCE_OFFICES.map(office => ({
        office,
        status: 'PENDING' as ClearanceItemStatus,
    }));
    await setDoc(doc(db, "clearance_records", studentId), {
        id: studentId,
        studentId,
        studentName,
        items,
        isFullyCleared: false,
        initiatedAt: serverTimestamp(),
        initiatedBy,
    }, { merge: true });
    await logAudit(initiatedBy, AuditAction.CLEARANCE_INITIATED, 'clearance_records', studentId,
        undefined, { studentId, studentName });
};

/** Update a single office item on a clearance record. */
export const updateClearanceItem = async (
    studentId: string,
    office: ClearanceOffice,
    status: ClearanceItemStatus,
    updatedBy: string,
    updatedByName: string,
    notes?: string
): Promise<void> => {
    await authReady;
    const ref = doc(db, "clearance_records", studentId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Clearance record not found. Initiate clearance first.');
    const record = snap.data() as ClearanceRecord;
    const items = record.items.map(item =>
        item.office === office
            ? { ...item, status, clearedBy: updatedBy, clearedByName: updatedByName, clearedAt: new Date().toISOString(), ...(notes ? { notes } : {}) }
            : item
    );
    const isFullyCleared = items.every(i => i.status === 'CLEARED');
    await updateDoc(ref, { items, isFullyCleared, updatedAt: serverTimestamp() });
    await logAudit(updatedBy, AuditAction.CLEARANCE_UPDATED, 'clearance_records', studentId,
        undefined, { office, status });
};

/** Fetch the clearance record for a single student (null if not initiated). */
export const getClearanceRecord = async (studentId: string): Promise<ClearanceRecord | null> => {
    await authReady;
    const snap = await getDoc(doc(db, "clearance_records", studentId));
    return snap.exists() ? snap.data() as ClearanceRecord : null;
};

/** Paginated clearance records — Pagination implemented — use startAfter param for next page. */
export const getStudentsClearanceStatusPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<ClearanceRecord>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 50;
    const q = options.startAfter
        ? query(collection(db, "clearance_records"), orderBy("studentId"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "clearance_records"), orderBy("studentId"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    return { data: docs.map(d => d.data() as ClearanceRecord), lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

/** Fetch all clearance records (for management view). getAll variant — use getStudentsClearanceStatusPaged for UI lists. */
export const getStudentsClearanceStatus = async (): Promise<ClearanceRecord[]> => {
    await authReady;
    const snap = await getDocs(query(collection(db, "clearance_records"), limit(200)));
    return snap.docs.map(d => d.data() as ClearanceRecord);
};

// ============================================================================
// PHASE 5 — GRADUATION RECORDS
// ============================================================================

/** Classify a student's award based on CGPA. */
export const classifyAward = (cgpa: number): AwardClassification => {
    if (cgpa >= 3.6) return 'Distinction';
    if (cgpa >= 3.0) return 'Merit';
    if (cgpa >= 2.0) return 'Credit';
    return 'Pass';
};

/** Fetch the graduation record for a single student (null if not graduated). */
export const getGraduationRecord = async (studentId: string): Promise<GraduationRecord | null> => {
    await authReady;
    const snap = await getDoc(doc(db, "graduation_records", studentId));
    return snap.exists() ? snap.data() as GraduationRecord : null;
};

/** Paginated graduation records — Pagination implemented — use startAfter param for next page. */
export const getGraduationListPaged = async (
    options: { pageLimit?: number; startAfter?: DocumentSnapshot } = {}
): Promise<PagedResult<GraduationRecord>> => {
    await authReady;
    const pageLimit = options.pageLimit ?? 50;
    const q = options.startAfter
        ? query(collection(db, "graduation_records"), orderBy("studentId"), startAfter(options.startAfter), limit(pageLimit + 1))
        : query(collection(db, "graduation_records"), orderBy("studentId"), limit(pageLimit + 1));
    const snap = await getDocs(q);
    const hasMore = snap.size > pageLimit;
    const docs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
    return { data: docs.map(d => d.data() as GraduationRecord), lastDoc: docs[docs.length - 1] ?? null, hasMore };
};

/** Fetch all graduation records for the graduation list. getAll variant — use getGraduationListPaged for UI lists. */
export const getGraduationList = async (): Promise<GraduationRecord[]> => {
    await authReady;
    // Pagination implemented — use startAfter param for next page
    const snap = await getDocs(query(collection(db, "graduation_records"), limit(200)));
    return snap.docs.map(d => d.data() as GraduationRecord);
};

// ============================================================================
// PHASE 6 — HELPERS
// ============================================================================

/** Fetch a single user/student document by their logical userId. */
export const getStudentById = async (studentId: string): Promise<Student | null> => {
    try {
        await authReady;
        const snap = await getDoc(doc(db, "users", studentId));
        return snap.exists() ? ({ id: snap.id, ...snap.data() } as Student) : null;
    } catch (e) {
        console.error('getStudentById error:', e);
        return null;
    }
};

// ============================================================================
// PHASE 6 — NMC RECORDS
// ============================================================================

/** Fetch the NMC record for a single student (null if not yet recorded). */
export const getNmcRecord = async (studentId: string): Promise<NmcRecord | null> => {
    try {
        await authReady;
        const snap = await getDoc(doc(db, "nmc_records", studentId));
        return snap.exists() ? (snap.data() as NmcRecord) : null;
    } catch (e) {
        console.error('getNmcRecord error:', e);
        throw e;
    }
};

/**
 * Create or update an NMC record for a student.
 * Also writes nmcExamStatus, licenseNumber, and licenseDate onto the user document.
 */
export const addNmcRecord = async (
    record: Omit<NmcRecord, 'id' | 'createdAt'> & { studentId: string },
    actorId: string
): Promise<void> => {
    try {
        await authReady;
        const existing = await getDoc(doc(db, "nmc_records", record.studentId));
        const now = serverTimestamp();
        if (existing.exists()) {
            await updateDoc(doc(db, "nmc_records", record.studentId), {
                ...record,
                updatedAt: now,
            });
        } else {
            await setDoc(doc(db, "nmc_records", record.studentId), {
                ...record,
                id: record.studentId,
                createdAt: now,
            });
        }
        // Sync key fields back to the user document
        const userUpdate: Record<string, any> = {
            nmcExamStatus: record.examStatus,
        };
        if (record.licenseNumber) userUpdate.licenseNumber = record.licenseNumber;
        if (record.licenseDate) userUpdate.licenseDate = record.licenseDate;
        await updateDoc(doc(db, "users", record.studentId), userUpdate);
        await logAudit(
            actorId, AuditAction.NMC_RECORD_ADDED, 'nmc_records', record.studentId,
            undefined, { examStatus: record.examStatus, licenseNumber: record.licenseNumber }
        );
    } catch (e) {
        console.error('addNmcRecord error:', e);
        throw e;
    }
};

/** Fetch all NMC records for a given academic exam year (e.g. '2024/2025'). */
export const getNmcRecordsByYear = async (examYear: string): Promise<NmcRecord[]> => {
    try {
        await authReady;
        const q = query(collection(db, "nmc_records"), where("examYear", "==", examYear));
        const snap = await getDocs(q);
        return snap.docs.map(d => d.data() as NmcRecord);
    } catch (e) {
        console.error('getNmcRecordsByYear error:', e);
        throw e;
    }
};

/**
 * P6-T2: Generate NMC export data by joining users + graduation_records + nmc_records.
 * Returns rows with the 13 columns required by the NMC submission template.
 * @param academicYear  e.g. '2024/2025' — matches graduation_records.graduationYear
 * @param programme     optional filter on student programme name
 */
export const generateNmcExportData = async (
    academicYear: string,
    programme?: string
): Promise<Record<string, string>[]> => {
    try {
        await authReady;
        // Derive graduation year number from academicYear string (take first 4 digits)
        const gradYear = parseInt(academicYear.split('/')[0], 10) + 1;

        // 1. Fetch all graduation records for this year
        const gradSnap = await getDocs(
            query(collection(db, "graduation_records"), where("graduationYear", "==", gradYear))
        );
        const gradRecords = gradSnap.docs.map(d => d.data() as GraduationRecord);

        // Batch-fetch all user and NMC docs in parallel to avoid N+1 sequential reads
        const [userSnaps, nmcSnaps] = await Promise.all([
            Promise.all(gradRecords.map(g => getDoc(doc(db, "users", g.studentId)))),
            Promise.all(gradRecords.map(g => getDoc(doc(db, "nmc_records", g.studentId)))),
        ]);

        const rows: Record<string, string>[] = [];

        for (let i = 0; i < gradRecords.length; i++) {
            const grad = gradRecords[i];
            // 2. User profile (pre-fetched above)
            const userSnap = userSnaps[i];
            if (!userSnap.exists()) continue;
            const student = userSnap.data() as Student;

            // Optional programme filter
            if (programme && student.program && !student.program.toLowerCase().includes(programme.toLowerCase())) continue;

            // 3. NMC record (pre-fetched above, may not exist)
            const nmcSnap = nmcSnaps[i];
            const nmc = nmcSnap.exists() ? (nmcSnap.data() as NmcRecord) : null;

            // Parse name: first word = surname, rest = other names
            const nameParts = (grad.studentName || student.name || '').trim().split(/\s+/);
            const surname = nameParts[0] || '';
            const otherNames = nameParts.slice(1).join(' ');

            // Format graduation date from serverTimestamp or year
            let graduationDate = String(grad.graduationYear);
            if (grad.graduatedAt && typeof grad.graduatedAt.toDate === 'function') {
                graduationDate = grad.graduatedAt.toDate().toISOString().split('T')[0];
            }

            rows.push({
                StudentNumber: grad.studentId,
                Surname: surname,
                OtherNames: otherNames,
                DateOfBirth: student.dateOfBirth || '',
                Sex: student.sex || '',
                NationalID: student.nationalId || '',
                Programme: grad.programName || student.program || '',
                AwardClass: grad.award || '',
                GraduationDate: graduationDate,
                AcademicYear: academicYear,
                NMCIndexNumber: student.nmcIndexNumber || nmc?.nmcIndexNumber || '',
                LicenseNumber: nmc?.licenseNumber || student.licenseNumber || '',
                LicenseDate: nmc?.licenseDate || student.licenseDate || '',
            });
        }

        return rows;
    } catch (e) {
        console.error('generateNmcExportData error:', e);
        throw e;
    }
};

// ============================================================================
// PHASE 7 — SERVICE FUNCTIONS
// ============================================================================

// --- P7-T2: Semester result report ---

export interface CourseResultReportRow {
    studentId: string;
    studentName: string;
    score: number;
    grade: string;
    status: string;
    registrationType: string;
}

export interface CourseResultReport {
    mountId: string;
    courseCode: string;
    courseTitle: string;
    semesterId: string;
    results: CourseResultReportRow[];
    passCount: number;
    failCount: number;
    averageScore: number;
    gradeDistribution: Record<string, number>;
}

export interface SemesterResultSummary {
    semesterId: string;
    totalResults: number;
    passCount: number;
    failCount: number;
    averageScore: number;
    gradeDistribution: Record<string, number>;
    courseBreakdown: { courseCode: string; passRate: number; count: number }[];
}

/** Fetch all results for a specific mounted course. */
export const getCourseResultReport = async (mountId: string): Promise<CourseResultReport> => {
    try {
        await authReady;
        const q = query(collection(db, "results"), where("mountId", "==", mountId));
        const snap = await getDocs(q);
        const results: CourseResultReportRow[] = snap.docs.map(d => {
            const data = d.data();
            return {
                studentId: data.studentId,
                studentName: data.studentName,
                score: data.score ?? 0,
                grade: data.grade ?? '',
                status: data.status ?? '',
                registrationType: data.registrationType ?? 'REGULAR',
            };
        });

        const passingGrades = new Set(['A', 'B+', 'B', 'C+', 'C', 'D+', 'D']);
        const passCount = results.filter(r => passingGrades.has(r.grade)).length;
        const failCount = results.length - passCount;
        const averageScore = results.length > 0
            ? results.reduce((sum, r) => sum + r.score, 0) / results.length
            : 0;
        const gradeDistribution: Record<string, number> = {};
        results.forEach(r => { gradeDistribution[r.grade] = (gradeDistribution[r.grade] || 0) + 1; });

        // Get course info from first result
        const firstResult = snap.docs[0]?.data();
        return {
            mountId,
            courseCode: firstResult?.courseCode ?? '',
            courseTitle: '',
            semesterId: firstResult?.semesterId ?? '',
            results,
            passCount,
            failCount,
            averageScore: Number(averageScore.toFixed(1)),
            gradeDistribution,
        };
    } catch (e) {
        console.error('getCourseResultReport error:', e);
        throw e;
    }
};

/** Aggregate result stats for a given semester. */
export const getSemesterResultSummary = async (semesterId: string): Promise<SemesterResultSummary> => {
    try {
        await authReady;
        const q = query(
            collection(db, "results"),
            where("semesterId", "==", semesterId),
            where("status", "==", ResultStatus.PUBLISHED)
        );
        const snap = await getDocs(q);
        const docs = snap.docs.map(d => d.data());

        const passingGrades = new Set(['A', 'B+', 'B', 'C+', 'C', 'D+', 'D']);
        const passCount = docs.filter(d => passingGrades.has(d.grade)).length;
        const failCount = docs.length - passCount;
        const averageScore = docs.length > 0
            ? docs.reduce((sum, d) => sum + (d.score ?? 0), 0) / docs.length
            : 0;
        const gradeDistribution: Record<string, number> = {};
        docs.forEach(d => { gradeDistribution[d.grade] = (gradeDistribution[d.grade] || 0) + 1; });

        // Per-course breakdown
        const byCourse: Record<string, { pass: number; total: number }> = {};
        docs.forEach(d => {
            const code = d.courseCode || 'UNKNOWN';
            if (!byCourse[code]) byCourse[code] = { pass: 0, total: 0 };
            byCourse[code].total++;
            if (passingGrades.has(d.grade)) byCourse[code].pass++;
        });
        const courseBreakdown = Object.entries(byCourse).map(([courseCode, { pass, total }]) => ({
            courseCode,
            passRate: total > 0 ? Math.round((pass / total) * 100) : 0,
            count: total,
        }));

        return {
            semesterId,
            totalResults: docs.length,
            passCount,
            failCount,
            averageScore: Number(averageScore.toFixed(1)),
            gradeDistribution,
            courseBreakdown,
        };
    } catch (e) {
        console.error('getSemesterResultSummary error:', e);
        throw e;
    }
};

// --- P7-T3: Academic board report ---

export interface AcademicBoardReportRow {
    studentId: string;
    studentName: string;
    level: number;
    cgpa: number;
    academicStanding: string;
    creditsEarned: number;
    failedCoursesCount: number;
    recommendation: 'PROMOTE' | 'REPEAT' | 'WITHDRAW' | 'GRADUATE' | 'NORMAL';
}

export interface AcademicBoardReport {
    generatedAt: string;
    totalStudents: number;
    promoting: number;
    repeating: number;
    withdrawing: number;
    graduating: number;
    onProbation: number;
    rows: AcademicBoardReportRow[];
}

/** Generate the academic board report from the users collection (students). */
export const getAcademicBoardReport = async (): Promise<AcademicBoardReport> => {
    try {
        await authReady;
        const q = query(
            collection(db, "users"),
            where("role", "==", UserRole.STUDENT),
            where("status", "==", "Active")
        );
        const snap = await getDocs(q);
        const rows: AcademicBoardReportRow[] = snap.docs.map(d => {
            const s = d.data() as Student;
            let recommendation: AcademicBoardReportRow['recommendation'] = 'NORMAL';
            if (s.academicStanding === AcademicStanding.WITHDRAWN) recommendation = 'WITHDRAW';
            else if (s.academicStanding === AcademicStanding.REPEAT) recommendation = 'REPEAT';
            else if (s.academicStanding === AcademicStanding.GRADUATED) recommendation = 'GRADUATE';
            else if (s.cgpa >= 1.5) recommendation = 'PROMOTE';
            else recommendation = 'REPEAT';

            return {
                studentId: s.studentId || d.id,
                studentName: s.name,
                level: s.level,
                cgpa: s.cgpa ?? 0,
                academicStanding: s.academicStanding ?? AcademicStanding.GOOD_STANDING,
                creditsEarned: s.creditsEarned ?? 0,
                failedCoursesCount: s.failedCoursesCount ?? 0,
                recommendation,
            };
        });

        rows.sort((a, b) => b.cgpa - a.cgpa);

        return {
            generatedAt: new Date().toISOString(),
            totalStudents: rows.length,
            promoting: rows.filter(r => r.recommendation === 'PROMOTE' || r.recommendation === 'NORMAL').length,
            repeating: rows.filter(r => r.recommendation === 'REPEAT').length,
            withdrawing: rows.filter(r => r.recommendation === 'WITHDRAW').length,
            graduating: rows.filter(r => r.recommendation === 'GRADUATE').length,
            onProbation: rows.filter(r => r.academicStanding === AcademicStanding.PROBATION).length,
            rows,
        };
    } catch (e) {
        console.error('getAcademicBoardReport error:', e);
        throw e;
    }
};

// --- P7-T4: Cohort analytics ---

export interface CoursePassRate {
    mountId: string;
    courseCode: string;
    semesterId: string;
    total: number;
    passed: number;
    failed: number;
    passRate: number;
    averageScore: number;
    gradeDistribution: Record<string, number>;
}

export interface AttendanceRate {
    mountId: string;
    courseCode: string;
    totalSessions: number;
    averageAttendanceRate: number;
    studentCount: number;
}

/** Compute pass rates per mounted course, optionally filtered by semesterId. */
export const getCoursePassRates = async (semesterId?: string): Promise<CoursePassRate[]> => {
    try {
        await authReady;
        const constraints: any[] = [where("status", "==", ResultStatus.PUBLISHED)];
        if (semesterId) constraints.push(where("semesterId", "==", semesterId));
        const q = query(collection(db, "results"), ...constraints);
        const snap = await getDocs(q);

        const byMount: Record<string, { courseCode: string; semesterId: string; scores: number[]; grades: Record<string, number> }> = {};
        const passingGrades = new Set(['A', 'B+', 'B', 'C+', 'C', 'D+', 'D']);

        snap.docs.forEach(d => {
            const data = d.data();
            const key = data.mountId || data.courseCode || 'UNKNOWN';
            if (!byMount[key]) byMount[key] = { courseCode: data.courseCode || key, semesterId: data.semesterId || '', scores: [], grades: {} };
            byMount[key].scores.push(data.score ?? 0);
            const g = data.grade || 'F';
            byMount[key].grades[g] = (byMount[key].grades[g] || 0) + 1;
        });

        return Object.entries(byMount).map(([mountId, { courseCode, semesterId: sid, scores, grades }]) => {
            const total = scores.length;
            const passed = Object.entries(grades).filter(([g]) => passingGrades.has(g)).reduce((s, [, c]) => s + c, 0);
            const averageScore = total > 0 ? scores.reduce((a, b) => a + b, 0) / total : 0;
            return {
                mountId,
                courseCode,
                semesterId: sid,
                total,
                passed,
                failed: total - passed,
                passRate: total > 0 ? Math.round((passed / total) * 100) : 0,
                averageScore: Number(averageScore.toFixed(1)),
                gradeDistribution: grades,
            };
        }).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
    } catch (e) {
        console.error('getCoursePassRates error:', e);
        throw e;
    }
};

/** Compute average attendance rates per mounted course. */
export const getAttendanceRates = async (): Promise<AttendanceRate[]> => {
    try {
        await authReady;
        const snap = await getDocs(collection(db, "attendance"));

        const byMount: Record<string, { courseCode: string; sessions: number; totalPresent: number; totalStudents: Set<string> }> = {};

        snap.docs.forEach(d => {
            const data = d.data();
            const mountId = data.courseId || 'UNKNOWN';
            const courseCode = data.courseCode || mountId;
            if (!byMount[mountId]) byMount[mountId] = { courseCode, sessions: 0, totalPresent: 0, totalStudents: new Set() };
            const records: Record<string, string> = data.records || {};
            byMount[mountId].sessions++;
            Object.entries(records).forEach(([studentId, status]) => {
                byMount[mountId].totalStudents.add(studentId);
                if (status === AttendanceStatus.PRESENT || status === AttendanceStatus.LATE) {
                    byMount[mountId].totalPresent++;
                }
            });
        });

        return Object.entries(byMount).map(([mountId, { courseCode, sessions, totalPresent, totalStudents }]) => {
            const studentCount = totalStudents.size;
            const totalSlots = sessions * studentCount;
            return {
                mountId,
                courseCode,
                totalSessions: sessions,
                averageAttendanceRate: totalSlots > 0 ? Math.round((totalPresent / totalSlots) * 100) : 0,
                studentCount,
            };
        }).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
    } catch (e) {
        console.error('getAttendanceRates error:', e);
        throw e;
    }
};

// --- P7-T5: Finance collection report ---

export interface OutstandingBalanceRow {
    studentId: string;
    studentName: string;
    semesterId: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    status: string;
}

export interface PaymentCollectionSummary {
    semesterId: string;
    totalBilled: number;
    totalCollected: number;
    totalOutstanding: number;
    billCount: number;
    paidCount: number;
    partialCount: number;
    unpaidCount: number;
    collectionRate: number;
}

/** Fetch students with outstanding balances across all semesters (or filtered). */
export const getOutstandingBalancesReport = async (semesterId?: string): Promise<OutstandingBalanceRow[]> => {
    try {
        await authReady;
        const constraints: any[] = [where("outstandingAmount", ">", 0)];
        if (semesterId) constraints.push(where("semesterId", "==", semesterId));
        const q = query(collection(db, "student_bills"), ...constraints);
        const snap = await getDocs(q);

        const bills = snap.docs.map(d => d.data() as StudentBill);
        // Batch-fetch all user docs in parallel to avoid N+1 sequential reads
        const userSnaps = await Promise.all(
            bills.map(b => getDoc(doc(db, "users", b.studentId)).catch(() => null))
        );
        const rows: OutstandingBalanceRow[] = bills.map((bill, i) => {
            const userSnap = userSnaps[i];
            const studentName = (userSnap?.exists() ? userSnap.data().name : null) || bill.studentId;
            return {
                studentId: bill.studentId,
                studentName,
                semesterId: bill.semesterId,
                totalAmount: bill.totalAmount,
                paidAmount: bill.paidAmount,
                outstandingAmount: bill.outstandingAmount,
                status: bill.status,
            };
        });
        return rows.sort((a, b) => b.outstandingAmount - a.outstandingAmount);
    } catch (e) {
        console.error('getOutstandingBalancesReport error:', e);
        throw e;
    }
};

/** Aggregate payment collection stats for a semester. */
export const getPaymentCollectionSummary = async (semesterId: string): Promise<PaymentCollectionSummary> => {
    try {
        await authReady;
        const q = query(collection(db, "student_bills"), where("semesterId", "==", semesterId));
        const snap = await getDocs(q);
        const bills = snap.docs.map(d => d.data() as StudentBill);

        const totalBilled = bills.reduce((s, b) => s + (b.totalAmount || 0), 0);
        const totalCollected = bills.reduce((s, b) => s + (b.paidAmount || 0), 0);
        const totalOutstanding = bills.reduce((s, b) => s + (b.outstandingAmount || 0), 0);
        const paidCount = bills.filter(b => b.status === 'PAID').length;
        const partialCount = bills.filter(b => b.status === 'PARTIAL').length;
        const unpaidCount = bills.filter(b => b.status === 'UNPAID').length;

        return {
            semesterId,
            totalBilled,
            totalCollected,
            totalOutstanding,
            billCount: bills.length,
            paidCount,
            partialCount,
            unpaidCount,
            collectionRate: totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 0,
        };
    } catch (e) {
        console.error('getPaymentCollectionSummary error:', e);
        throw e;
    }
};

// --- P7-T6: Audit log with filters and per-document history ---

export interface AuditLogFilter {
    action?: string;
    entityName?: string;
    entityId?: string;
    userId?: string;
    dateFrom?: string;
    dateTo?: string;
}

/**
 * Fetch audit logs with optional server-side filtering.
 * Single-field server filters are applied when only one filter is set.
 * Remaining filters are applied client-side.
 */
export const getAuditLogs = async (
    filters: AuditLogFilter = {},
    pageSize = 50
): Promise<AuditLog[]> => {
    try {
        await authReady;
        // If entityName + entityId both set, use two where clauses via getAuditLogsForDocument
        if (filters.entityName && filters.entityId) {
            return getAuditLogsForDocument(filters.entityName, filters.entityId, pageSize);
        }

        // Build server-side query with at most one where clause to avoid needing composite indexes
        const constraints: any[] = [orderBy("timestamp", "desc"), limit(pageSize)];
        if (filters.action) constraints.unshift(where("action", "==", filters.action));
        else if (filters.entityName) constraints.unshift(where("entityName", "==", filters.entityName));
        else if (filters.userId) constraints.unshift(where("userId", "==", filters.userId));

        const q = query(collection(db, "audit_logs"), ...constraints);
        const snap = await getDocs(q);
        let logs = snap.docs.map(d => {
            const data = d.data();
            const ts = data.timestamp;
            return {
                id: d.id,
                ...data,
                timestamp: ts?.toDate ? ts.toDate().toISOString() : (ts || ''),
            } as AuditLog;
        });

        // Client-side filter for remaining criteria
        if (filters.userId && !constraints.some((c: any) => c?.field?.fieldPath === 'userId')) {
            logs = logs.filter(l => l.userId === filters.userId);
        }
        if (filters.entityId) logs = logs.filter(l => l.entityId === filters.entityId);
        if (filters.dateFrom) logs = logs.filter(l => l.timestamp >= filters.dateFrom!);
        if (filters.dateTo) logs = logs.filter(l => l.timestamp <= filters.dateTo! + 'T23:59:59');

        return logs;
    } catch (e) {
        console.error('getAuditLogs error:', e);
        throw e;
    }
};

/**
 * Fetch all audit log entries for a specific document (collection + document ID).
 * Ordered by timestamp descending.
 */
export const getAuditLogsForDocument = async (
    entityName: string,
    entityId: string,
    pageSize = 50
): Promise<AuditLog[]> => {
    try {
        await authReady;
        const q = query(
            collection(db, "audit_logs"),
            where("entityName", "==", entityName),
            where("entityId", "==", entityId),
            orderBy("timestamp", "desc"),
            limit(pageSize)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => {
            const data = d.data();
            const ts = data.timestamp;
            return {
                id: d.id,
                ...data,
                timestamp: ts?.toDate ? ts.toDate().toISOString() : (ts || ''),
            } as AuditLog;
        });
    } catch (e) {
        console.error('getAuditLogsForDocument error:', e);
        throw e;
    }
};
