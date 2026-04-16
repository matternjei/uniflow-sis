/**
 * financeService.ts — decomposed from services/apiClient.ts (Rule 2).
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
import { apiFetch, fetchList, qs } from './_shared';
import { getStudents } from './studentService';

export async function getFeeItems(semesterId?: string): Promise<FeeItem[]> {
    const query = semesterId ? `?search=${encodeURIComponent(semesterId)}` : '';
    return fetchList<FeeItem>(`/fees/${query}`);
}

export async function getStudentBills(studentId?: number): Promise<StudentBill[]> {
    const query = studentId ? `?student=${studentId}` : '';
    return fetchList<StudentBill>(`/bills/${query}`);
}

export async function getPayments(studentId?: number): Promise<PaymentRecord[]> {
    const query = studentId ? `?student=${studentId}` : '';
    return fetchList<PaymentRecord>(`/payments/${query}`);
}

export async function recordPayment(data: {
    student?: number;
    studentId?: string | number;
    student_bill?: number;
    studentBillId?: string;
    amount: number;
    reference?: string;
    description?: string;
    channel?: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'PAYSTACK';
    semester_id?: string;
    semesterId?: string;
    studentEmail?: string;
    currency?: string;
    status?: string;
    timestamp?: any;
}): Promise<PaymentRecord> {
    return apiFetch<PaymentRecord>('/payments/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

// ─── Fee Management (extended) ───────────────────────────────────────────────

export async function addFeeItem(data: Partial<FeeItem>): Promise<FeeItem> {
    const payload: any = { ...data };
    if ('semesterId' in payload) { payload.semester_id = payload.semesterId; delete payload.semesterId; }
    if ('isActive' in payload) { payload.is_active = payload.isActive; delete payload.isActive; }
    if ('createdBy' in payload) { payload.created_by = payload.createdBy; delete payload.createdBy; }
    return apiFetch<FeeItem>('/fees/', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateFeeItem(id: string, data: Partial<FeeItem>): Promise<FeeItem> {
    const payload: any = { ...data };
    if ('semesterId' in payload) { payload.semester_id = payload.semesterId; delete payload.semesterId; }
    if ('isActive' in payload) { payload.is_active = payload.isActive; delete payload.isActive; }
    if ('createdBy' in payload) { payload.created_by = payload.createdBy; delete payload.createdBy; }
    return apiFetch<FeeItem>(`/fees/${id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
}

export async function deactivateFeeItem(id: string): Promise<void> {
    await apiFetch(`/fees/${id}/`, { method: 'PATCH', body: JSON.stringify({ is_active: false }) });
}

export async function getStudentBill(studentId: string, semesterId: string): Promise<StudentBill | null> {
    const bills = await fetchList<StudentBill>(`/bills/${qs({ student: studentId, semester_id: semesterId })}`);
    return bills[0] ?? null;
}

export async function getStudentBillItems(billId: string): Promise<StudentBillItem[]> {
    return fetchList<StudentBillItem>(`/bill-items/${qs({ bill: billId })}`);
}

export async function generateStudentBill(studentId: string, semesterId: string): Promise<StudentBill> {
    return apiFetch<StudentBill>('/bills/', {
        method: 'POST', body: JSON.stringify({ student: studentId, semester_id: semesterId }),
    });
}

export async function recordManualPayment(data: {
    studentId: string; amount: number; reference?: string; description?: string;
    channel: string; semesterId: string;
    studentEmail?: string; studentName?: string; recordedBy?: string;
}): Promise<PaymentRecord> {
    return apiFetch<PaymentRecord>('/payments/', {
        method: 'POST',
        body: JSON.stringify({
            student: data.studentId, amount: data.amount, reference: data.reference,
            description: data.description, channel: data.channel, semester_id: data.semesterId,
        }),
    });
}

export async function getOutstandingBalancesReport(semesterId?: string): Promise<Array<{
    studentId: string; name: string; outstanding: number;
    studentName?: string; semesterId?: string;
    totalAmount?: number; paidAmount?: number; outstandingAmount?: number; status?: string;
}>> {
    return fetchList(`/bills/${qs({ semester_id: semesterId, status: 'UNPAID' })}`);
}

export async function fetchRecentPayments(maxResults: number = 1000): Promise<PaymentRecord[]> {
    return fetchList<PaymentRecord>('/payments/' + qs({ limit: maxResults, ordering: '-timestamp' }));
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

export async function getPaymentCollectionSummary(semesterId: string): Promise<PaymentCollectionSummary> {
    return apiFetch<PaymentCollectionSummary>('/payments/collection-summary/' + qs({ semester_id: semesterId }));
}

export async function updateBillPayment(
    studentId: string,
    semesterId: string,
    newPaymentAmount: number,
): Promise<void> {
    // Find the student's bill for this semester
    const bills = await fetchList<Record<string, unknown>>(
        '/bills/' + qs({ student_id: studentId, semester_id: semesterId }),
    );
    const bill = bills[0];
    if (!bill) throw new Error(`No bill found for student ${studentId} semester ${semesterId}`);

    const billId = (bill as any).id;
    const currentPaid = Number((bill as any).amountPaid ?? 0);
    const totalAmount = Number((bill as any).totalAmount ?? 0);
    const newPaid = currentPaid + newPaymentAmount;
    const newOutstanding = Math.max(0, totalAmount - newPaid);
    const status = newOutstanding <= 0 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

    await apiFetch(`/bills/${billId}/`, {
        method: 'PATCH',
        body: JSON.stringify({
            amount_paid: newPaid,
            outstanding_balance: newOutstanding,
            status,
        }),
    });
}

export async function copyFeeItemsFromSemester(
    sourceSemesterId: string,
    targetSemesterId: string,
    copiedBy: string,
): Promise<number> {
    const sourceItems = await fetchList<Record<string, unknown>>(
        '/fees/' + qs({ semester_id: sourceSemesterId, is_active: 'true' }),
    );
    let count = 0;
    for (const item of sourceItems) {
        await apiFetch('/fees/', {
            method: 'POST',
            body: JSON.stringify({
                name: (item as any).name,
                amount: (item as any).amount,
                semester_id: targetSemesterId,
                level: (item as any).level,
                programme: (item as any).programme,
                is_active: true,
                created_by: copiedBy,
            }),
        });
        count++;
    }
    return count;
}

export async function generateBillsForAllStudents(
    semesterId: string,
): Promise<{ generated: number; skipped: number }> {
    const [students, feeItems] = await Promise.all([
        getStudents(),
        fetchList<Record<string, unknown>>('/fees/' + qs({ semester_id: semesterId, is_active: 'true' })),
    ]);
    const existingBills = await fetchList<Record<string, unknown>>(
        '/bills/' + qs({ semester_id: semesterId }),
    );
    const existingStudentIds = new Set(existingBills.map((b: any) => String(b.studentId)));

    let generated = 0;
    let skipped = 0;
    for (const student of students) {
        if (existingStudentIds.has(student.studentId)) {
            skipped++;
            continue;
        }
        const applicableItems = feeItems.filter((fi: any) => {
            if (fi.level && fi.level !== student.level) return false;
            if (fi.programme && fi.programme !== student.program) return false;
            return true;
        });
        const totalAmount = applicableItems.reduce((s: number, fi: any) => s + Number(fi.amount || 0), 0);
        if (totalAmount <= 0) { skipped++; continue; }

        await apiFetch('/bills/', {
            method: 'POST',
            body: JSON.stringify({
                student: student.studentId,
                semester_id: semesterId,
                total_amount: totalAmount,
                amount_paid: 0,
                outstanding_balance: totalAmount,
                status: 'UNPAID',
            }),
        });
        generated++;
    }
    return { generated, skipped };
}

export async function bulkAdjustFees(adjustments: { id: number; amount: number }[]): Promise<{ updated: number }> {
    return apiFetch('/fees/bulk-adjust/', { method: 'POST', body: JSON.stringify({ adjustments }) });
}

export async function bulkGenerateBills(data: { semester_id: string; total_amount: number }): Promise<{ created: number }> {
    return apiFetch('/bills/bulk-generate/', { method: 'POST', body: JSON.stringify(data) });
}
