/**
 * authService.ts — decomposed from services/apiClient.ts (Rule 2).
 * All function bodies copied verbatim; imports rewired to ./_shared.
 */

import type {
    Student,
    User,
    AcademicResult,
    CourseOffering,
    Course,
    MountedCourse,
    PaymentRecord,
    FeeItem,
    StudentBill,
    StudentBillItem,
    ClinicalPosting,
    ClinicalAttendance,
    ClinicalFacility,
    ClinicalAllocation,
    ClinicalSkillDefinition,
    ClinicalSkillLog,
    OsceStation,
    OsceScore,
    ResultStatus,
    Department,
    Programme,
    ProgrammeCourse,
    CoursePrerequisite,
    ClassSchedule,
    ServiceRequest,
    RequestStatus,
    RequestTypeConfig,
    AssessmentConfig,
    AssessmentQuestion,
    AssessmentComponent,
    TutorAssessment,
    AcademicConfig,
    Announcement,
    AppNotification,
    Hold,
    HoldType,
    HoldBlockedAction,
    GpaSnapshot,
    ClearanceRecord,
    ClearanceItem,
    ClearanceItemStatus,
    GraduationRecord,
    NmcRecord,
    AuditLog,
    ExamSlot,
    TranscriptResponse,
    Semester,
    CreateSemesterPayload,
} from '../../types';
import { API_BASE_URL, USE_DJANGO_BACKEND, apiFetch, mapStaffUser, mapStudent, setLocalAuthToken } from './_shared';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, updatePassword, type User as FirebaseUser } from 'firebase/auth';

const waitForCurrentFirebaseUser = (timeoutMs = 5_000): Promise<FirebaseUser> => {
    const fbAuth = getAuth();
    if (fbAuth.currentUser) return Promise.resolve(fbAuth.currentUser);

    return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
            unsubscribe();
            reject(new Error('Authentication session did not become ready. Please try again.'));
        }, timeoutMs);
        const unsubscribe = onAuthStateChanged(fbAuth, (user) => {
            if (!user) return;
            window.clearTimeout(timer);
            unsubscribe();
            resolve(user);
        });
    });
};

export async function getMe(): Promise<User> {
    const raw = await apiFetch<Record<string, unknown>>('/me/');
    // /me/ can return student or staff profile
    if (raw.role === 'STUDENT' || raw.studentId) {
        return mapStudent(raw);
    }
    return mapStaffUser(raw);
}

export async function loginUserDjango(identifier: string, password: string): Promise<User> {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPw = password.trim();

    const loginWithLocalDjango = async (): Promise<User | null> => {
        let res: Response;
        try {
            res = await fetch(`${API_BASE_URL}/auth/local-login/`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ identifier: identifier.trim(), password: cleanPw }),
            });
        } catch (e) {
            if (USE_DJANGO_BACKEND) {
                throw new Error('Network error: unable to reach authentication service. Please check your connection.');
            }
            console.warn('Django local login failed, trying Firebase fallback:', e);
            return null;
        }
        if (!res.ok) {
            if (res.status === 404) return null;
            let detail = 'Local authentication failed.';
            try {
                const body = await res.json();
                detail = body?.detail || detail;
            } catch {
                // keep generic detail
            }
            throw new Error(detail);
        }
        const data = await res.json() as { token: string; user: Record<string, unknown> };
        setLocalAuthToken(data.token);
        const raw = data.user;
        const mapped = raw.role === 'STUDENT' || raw.studentId ? mapStudent(raw) : mapStaffUser(raw);
        return { ...mapped, authUid: `local:${mapped.id}` } as User;
    };

    const localUser = await loginWithLocalDjango();
    if (localUser) return localUser;

    // Step 1: Resolve email from identifier
    let email = cleanId.includes('@') ? cleanId : '';

    if (!email && cleanId === 'admin') {
        email = 'admin@ntcbolga.edu';
    }

    // Try Django identifier resolution first (no Firebase dependency)
    if (!email) {
        try {
            const res = await fetch(
                `${API_BASE_URL}/auth/resolve-email/?identifier=${encodeURIComponent(identifier.trim())}`,
                { method: 'GET', headers: { 'Content-Type': 'application/json' } },
            );
            if (res.ok) {
                const data = await res.json();
                if (data.email) email = data.email;
            }
        } catch (e) {
            console.warn('Django resolve-email failed:', e);
        }
    }

    // Fallback: resolveUserEmail Cloud Function
    if (!email) {
        try {
            const { getFunctions, httpsCallableFromURL } = await import('firebase/functions');
            const { functionUrls } = await import('../../firebaseConfig');
            const resolveUrl = functionUrls.resolveUserEmail;
            if (resolveUrl) {
                const fns = getFunctions();
                const resolve = httpsCallableFromURL<
                    { identifier: string },
                    { email: string | null }
                >(fns, resolveUrl);
                const result = await resolve({ identifier: identifier.trim() });
                if (result.data.email) {
                    email = result.data.email;
                }
            }
        } catch (e) {
            console.warn('resolveUserEmail Cloud Function failed:', e);
        }
    }

    if (!email) {
        throw new Error(`User [${identifier}] not found.`);
    }

    // Step 2: Firebase Auth sign-in (no Firestore involved)
    const fbAuth = getAuth();
    try {
        const credential = await signInWithEmailAndPassword(fbAuth, email, cleanPw);
        const signedInUser = credential.user || await waitForCurrentFirebaseUser();
        await signedInUser.getIdToken(true);
    } catch (authErr: any) {
        if (authErr?.code === 'auth/invalid-credential') {
            throw new Error(
                'Authentication failed. Please check your credentials and try again.',
            );
        }
        if (authErr?.code === 'auth/quota-exceeded') {
            throw new Error(
                'Service temporarily unavailable due to high traffic. Please try again in a few minutes.',
            );
        }
        if (authErr?.code === 'auth/network-request-failed') {
            const localUser = await loginWithLocalDjango();
            if (localUser) return localUser;
            throw new Error('Network error: unable to reach authentication service. Please check your connection.');
        }
        throw new Error(authErr?.message || 'Authentication failed. Please check your credentials and try again.');
    }

    // Step 3: Bootstrap user via Cloud Function (Admin SDK — not Firestore client)
    try {
        const { getFunctions, httpsCallableFromURL } = await import('firebase/functions');
        const { functionUrls } = await import('../../firebaseConfig');
        if (functionUrls.bootstrapAuthMap) {
            const fns = getFunctions();
            const bootstrap = httpsCallableFromURL<unknown, { status: string; userId: string }>(
                fns,
                functionUrls.bootstrapAuthMap,
            );
            await bootstrap({});
        }
    } catch (e) {
        // Non-critical: existing users already have profiles in Django
        console.warn('bootstrapAuthMap failed (non-critical):', e);
    }

    // Step 4: Get user profile from Django REST API (with Firestore fallback)
    try {
        const profile = await getMe();
        const uid = fbAuth.currentUser?.uid;
        return uid ? ({ ...profile, authUid: uid } as User) : profile;
    } catch (djangoErr) {
        console.warn('[loginUserDjango] getMe() failed, falling back to Firestore:', djangoErr);
        // Fallback: resolve profile from Firestore via user_auth_map
        const { doc, getDoc } = await import('firebase/firestore');
        const { db } = await import('../../firebaseConfig');
        const uid = fbAuth.currentUser?.uid;
        if (!uid) throw djangoErr;
        const mapSnap = await getDoc(doc(db, 'user_auth_map', uid));
        if (!mapSnap.exists()) throw djangoErr;
        const mapData = mapSnap.data();
        const userSnap = await getDoc(doc(db, 'users', mapData.userId));
        if (!userSnap.exists()) throw djangoErr;
        const userData = userSnap.data() as User;
        return { ...userData, id: mapData.userId, authUid: uid } as User;
    }
}

export async function updateUserPasswordDjango(_userId: string, newPassword: string): Promise<void> {
    const fbAuth = getAuth();
    const currentUser = fbAuth.currentUser;
    if (!currentUser) throw new Error('No authenticated session found. Please log in again.');
    await updatePassword(currentUser, newPassword);

    // Clear mustChangePassword flag via Django API (best-effort)
    try {
        await apiFetch('/me/', {
            method: 'PATCH',
            body: JSON.stringify({ mustChangePassword: false }),
        });
    } catch {
        // Non-critical — password was changed successfully via Firebase Auth
    }
}
