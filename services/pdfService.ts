import React from 'react';
import type { TranscriptResponse } from '../types';
import { AuditAction } from '../types';
import { logAudit } from './auditService';
import { getInstitution } from './api/institutionService';

export async function renderInstitutionPDF(documentElement: React.ReactElement) {
    const institution = await getInstitution();
    const { pdf } = await import('@react-pdf/renderer');
    const branded = React.cloneElement(documentElement as React.ReactElement<{institution: typeof institution}>, {institution});
    return pdf(branded as React.ReactElement<import('@react-pdf/renderer').DocumentProps>).toBlob();
}

/**
 * Renders a @react-pdf/renderer Document element to a Blob and triggers
 * a browser download. The PDF library (~500KB) is lazy-loaded on first call.
 */
export async function downloadPDF(
    documentElement: React.ReactElement,
    filename: string,
): Promise<void> {
    const blob = await renderInstitutionPDF(documentElement);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * Downloads the official transcript PDF for a student.
 * Filename: TRANSCRIPT_{registrationNo}_{YYYYMMDD}.pdf
 */
export async function downloadOfficialTranscript(
    transcript: TranscriptResponse,
    studentName: string,
): Promise<void> {
    const { OfficialTranscriptPDF } = await import('../components/pdf/OfficialTranscriptPDF');
    const { auth } = await import('../firebaseConfig');
    const datePrinted = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = `TRANSCRIPT_${transcript.studentId}_${datePrinted}.pdf`;
    await downloadPDF(React.createElement(OfficialTranscriptPDF, { transcript }), filename);
    const uid = auth.currentUser?.uid ?? 'anonymous';
    await logAudit(
        uid,
        AuditAction.TRANSCRIPT_DOWNLOADED,
        'transcript',
        transcript.studentId,
        undefined,
        undefined,
        `Official transcript downloaded for ${studentName}`,
    );
}

/**
 * Downloads the unofficial result slip PDF for a student.
 * Filename: RESULT_SLIP_{registrationNo}_{semesterLabel_or_ALL}.pdf
 */
export async function downloadResultSlip(
    transcript: TranscriptResponse,
    studentName: string,
    filteredYear?: number,
    filteredSemesterId?: string,
    filteredSessionLabel?: string,
): Promise<void> {
    const { StudentResultSlipPDF } = await import('../components/pdf/StudentResultSlipPDF');
    const { auth } = await import('../firebaseConfig');

    // Determine filename suffix
    let labelSuffix = 'ALL';
    if (filteredSemesterId) {
        const found = transcript.years
            .flatMap((y) => y.semesters)
            .find((s) => s.semesterLabel === filteredSemesterId);
        if (found) {
            labelSuffix = found.semesterLabel.replace(/\s+/g, '_').toUpperCase();
        } else {
            labelSuffix = filteredSemesterId.replace(/\s+/g, '_').toUpperCase();
        }
    }
    const periodSuffix = [filteredYear != null ? `YEAR_${filteredYear}` : '', filteredSessionLabel?.replace(/[\s/]+/g, '_') || ''].filter(Boolean).join('_');
    const filename = `RESULT_SLIP_${transcript.studentId}_${periodSuffix ? periodSuffix + '_' : ''}${labelSuffix}.pdf`;

    await downloadPDF(
        React.createElement(StudentResultSlipPDF, {
            transcript,
            filteredYear: filteredYear ?? null,
            filteredSemesterId: filteredSemesterId ?? null,
            filteredSessionLabel: filteredSessionLabel ?? null,
        }),
        filename,
    );

    const uid = auth.currentUser?.uid ?? 'anonymous';
    await logAudit(
        uid,
        AuditAction.TRANSCRIPT_DOWNLOADED,
        'transcript',
        transcript.studentId,
        undefined,
        undefined,
        `Result slip downloaded for ${studentName}`,
    );
}
