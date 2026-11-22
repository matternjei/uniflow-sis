import type { InstitutionSettings } from '../../types';
import { defaultInstitution } from '../../services/schoolBranding';
import React from 'react';
import {
    Document,
    Page,
    Text,
    View,
    StyleSheet,
    Font,
} from '@react-pdf/renderer';
import { GpaSnapshot } from '../../types';

Font.registerHyphenationCallback(word => [word]);

const colors = {
    brand: '#6366f1',
    slate900: '#0f172a',
    slate700: '#334155',
    slate500: '#64748b',
    slate200: '#e2e8f0',
    slate100: '#f1f5f9',
    emerald: '#059669',
    blue: '#2563eb',
    red: '#dc2626',
    amber: '#d97706',
    white: '#ffffff',
};

const styles = StyleSheet.create({
    page: {
        fontFamily: 'Helvetica',
        fontSize: 9,
        paddingHorizontal: 40,
        paddingVertical: 36,
        color: colors.slate900,
        backgroundColor: colors.white,
    },
    // Header
    header: {
        borderBottomWidth: 2,
        borderBottomColor: colors.brand,
        paddingBottom: 10,
        marginBottom: 14,
    },
    universityName: {
        fontSize: 16,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
        letterSpacing: 0.5,
    },
    headerSubtitle: {
        fontSize: 8,
        color: colors.slate500,
        marginTop: 2,
    },
    transcriptTitle: {
        fontSize: 11,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate900,
        marginTop: 4,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    // Student info
    studentInfoBox: {
        flexDirection: 'row',
        backgroundColor: colors.slate100,
        borderRadius: 4,
        padding: 10,
        marginBottom: 14,
        gap: 20,
    },
    infoCol: {
        flex: 1,
    },
    infoLabel: {
        fontSize: 7,
        color: colors.slate500,
        fontFamily: 'Helvetica-Bold',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginBottom: 2,
    },
    infoValue: {
        fontSize: 9,
        color: colors.slate900,
        fontFamily: 'Helvetica-Bold',
    },
    // GPA banner
    gpaBanner: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: colors.brand,
        borderRadius: 4,
        padding: 8,
        marginBottom: 14,
    },
    gpaLabel: {
        fontSize: 8,
        color: colors.white,
        opacity: 0.8,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    gpaValue: {
        fontSize: 18,
        fontFamily: 'Helvetica-Bold',
        color: colors.white,
    },
    // Session block
    sessionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: colors.slate900,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 2,
        marginBottom: 1,
        marginTop: 10,
    },
    sessionTitle: {
        fontSize: 8,
        fontFamily: 'Helvetica-Bold',
        color: colors.white,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    sessionGpa: {
        fontSize: 8,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
    },
    // Table
    tableHeader: {
        flexDirection: 'row',
        backgroundColor: colors.slate200,
        paddingHorizontal: 6,
        paddingVertical: 4,
    },
    tableRow: {
        flexDirection: 'row',
        borderBottomWidth: 0.5,
        borderBottomColor: colors.slate200,
        paddingHorizontal: 6,
        paddingVertical: 3,
    },
    tableRowAlt: {
        backgroundColor: colors.slate100,
    },
    colCode: { width: '16%' },
    colTitle: { flex: 1 },
    colCredits: { width: '9%', textAlign: 'center' },
    colScore: { width: '10%', textAlign: 'center' },
    colGrade: { width: '9%', textAlign: 'center' },
    colStatus: { width: '12%', textAlign: 'right' },
    thText: {
        fontSize: 7,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate700,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
    },
    tdText: {
        fontSize: 8,
        color: colors.slate700,
    },
    monoText: {
        fontFamily: 'Helvetica-Bold',
        fontSize: 8,
        color: colors.slate900,
    },
    gradeText: {
        fontSize: 8,
        fontFamily: 'Helvetica-Bold',
    },
    // GPA History
    gpaHistoryTitle: {
        fontSize: 8,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate700,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginTop: 14,
        marginBottom: 4,
        borderTopWidth: 0.5,
        borderTopColor: colors.slate200,
        paddingTop: 8,
    },
    gpaRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 2,
    },
    gpaHistLabel: { fontSize: 7, color: colors.slate500, width: 80 },
    gpaHistVal: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: colors.slate900, width: 36 },
    // Footer
    footer: {
        position: 'absolute',
        bottom: 24,
        left: 40,
        right: 40,
        borderTopWidth: 0.5,
        borderTopColor: colors.slate200,
        paddingTop: 6,
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    footerText: {
        fontSize: 7,
        color: colors.slate500,
    },
    watermark: {
        fontSize: 7,
        color: colors.slate500,
        fontFamily: 'Helvetica-Bold',
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    resitBadge: {
        fontSize: 6,
        fontFamily: 'Helvetica-Bold',
        color: colors.amber,
        marginLeft: 3,
    },
});

export interface TranscriptSessionRow {
    courseCode: string;
    courseTitle: string;
    credits: number;
    score: number | null | undefined;
    grade: string | null | undefined;
    status: 'Published' | 'Approved' | 'Pending';
    isResit?: boolean;
}

export interface TranscriptSession {
    sessionName: string;
    rows: TranscriptSessionRow[];
    termGPA: string;
}

interface TranscriptPDFProps {
    institution?: InstitutionSettings;
    studentName: string;
    studentId: string;
    program?: string;
    admissionYear?: string | number;
    cumulativeGPA: string;
    sessions: TranscriptSession[];
    gpaHistory: GpaSnapshot[];
    isOfficial?: boolean;
}

function gradeColor(grade: string | null | undefined): string {
    if (grade === 'A') return colors.emerald;
    if (['B+', 'B', 'C+', 'C'].includes(grade || '')) return colors.blue;
    if (grade === 'F') return colors.red;
    return colors.slate700;
}

const TranscriptPDF: React.FC<TranscriptPDFProps> = ({
    institution = defaultInstitution,
    studentName,
    studentId,
    program,
    admissionYear,
    cumulativeGPA,
    sessions,
    gpaHistory,
    isOfficial = false,
}) => (
    <Document title={`Transcript — ${studentName}`} author={institution.shortName}>
        <Page size="A4" style={styles.page}>
            {/* Header */}
            <View style={styles.header}>
                <Text style={styles.universityName}>{institution.shortName}</Text>
                <Text style={styles.headerSubtitle}>{institution.subtitle}</Text>
                <Text style={styles.transcriptTitle}>
                    {isOfficial ? 'Official Academic Transcript' : 'Unofficial Academic Transcript'}
                </Text>
            </View>

            {/* Student Info */}
            <View style={styles.studentInfoBox}>
                <View style={styles.infoCol}>
                    <Text style={styles.infoLabel}>Full Name</Text>
                    <Text style={styles.infoValue}>{studentName}</Text>
                </View>
                <View style={styles.infoCol}>
                    <Text style={styles.infoLabel}>Student ID</Text>
                    <Text style={styles.infoValue}>{studentId}</Text>
                </View>
                {program && (
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Programme</Text>
                        <Text style={styles.infoValue}>{program}</Text>
                    </View>
                )}
                {admissionYear && (
                    <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>Admission Year</Text>
                        <Text style={styles.infoValue}>{admissionYear}</Text>
                    </View>
                )}
            </View>

            {/* Cumulative GPA Banner */}
            <View style={styles.gpaBanner}>
                <Text style={styles.gpaLabel}>Cumulative GPA</Text>
                <Text style={styles.gpaValue}>{cumulativeGPA} / 4.00</Text>
            </View>

            {/* Sessions */}
            {sessions.map((session, si) => (
                <View key={si}>
                    {/* Session header */}
                    <View style={styles.sessionHeader}>
                        <Text style={styles.sessionTitle}>{session.sessionName}</Text>
                        <Text style={styles.sessionGpa}>Term GPA: {session.termGPA}</Text>
                    </View>

                    {/* Table header */}
                    <View style={styles.tableHeader}>
                        <View style={styles.colCode}><Text style={styles.thText}>Code</Text></View>
                        <View style={styles.colTitle}><Text style={styles.thText}>Course Title</Text></View>
                        <View style={styles.colCredits}><Text style={styles.thText}>Cr.</Text></View>
                        <View style={styles.colScore}><Text style={styles.thText}>Score</Text></View>
                        <View style={styles.colGrade}><Text style={styles.thText}>Grade</Text></View>
                        <View style={styles.colStatus}><Text style={styles.thText}>Status</Text></View>
                    </View>

                    {/* Table rows */}
                    {session.rows.map((row, ri) => (
                        <View key={ri} style={[styles.tableRow, ri % 2 === 1 ? styles.tableRowAlt : {}]}>
                            <View style={styles.colCode}>
                                <Text style={styles.monoText}>
                                    {row.courseCode}
                                    {row.isResit ? <Text style={styles.resitBadge}> R</Text> : null}
                                </Text>
                            </View>
                            <View style={styles.colTitle}>
                                <Text style={styles.tdText}>{row.courseTitle}</Text>
                            </View>
                            <View style={styles.colCredits}>
                                <Text style={styles.tdText}>{row.credits}</Text>
                            </View>
                            <View style={styles.colScore}>
                                <Text style={styles.tdText}>{row.score ?? '—'}</Text>
                            </View>
                            <View style={styles.colGrade}>
                                <Text style={[styles.gradeText, { color: gradeColor(row.grade) }]}>
                                    {row.grade || '—'}
                                </Text>
                            </View>
                            <View style={styles.colStatus}>
                                <Text style={[styles.tdText, {
                                    color: row.status === 'Published' ? colors.emerald : row.status === 'Approved' ? colors.blue : colors.amber,
                                }]}>
                                    {row.status}
                                </Text>
                            </View>
                        </View>
                    ))}
                </View>
            ))}

            {/* GPA History */}
            {gpaHistory.length > 0 && (
                <View>
                    <Text style={styles.gpaHistoryTitle}>GPA History</Text>
                    {gpaHistory.map(snap => (
                        <View key={snap.id} style={styles.gpaRow}>
                            <Text style={styles.gpaHistLabel}>{snap.academicYear} Sem {snap.semester}</Text>
                            <Text style={styles.gpaHistVal}>Sem: {snap.semesterGpa.toFixed(2)}</Text>
                            <Text style={styles.gpaHistVal}>CGPA: {snap.cgpa.toFixed(2)}</Text>
                            <Text style={[styles.gpaHistVal, { color: colors.slate500 }]}>{snap.creditsAttempted} cr</Text>
                        </View>
                    ))}
                </View>
            )}

            {/* Footer */}
            <View style={styles.footer} fixed>
                <Text style={styles.footerText}>
                    Generated: {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}
                </Text>
                <Text style={styles.watermark}>
                    {isOfficial ? '✓ Official Document' : 'Unofficial — Not for Submission'}
                </Text>
            </View>
        </Page>
    </Document>
);

export default TranscriptPDF;
