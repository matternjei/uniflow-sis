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
import { AcademicBoardReport, AcademicBoardReportRow } from '../../services/dataService';

Font.registerHyphenationCallback(word => [word]);

const colors = {
    brand: '#6366f1',
    slate900: '#0f172a',
    slate700: '#334155',
    slate500: '#64748b',
    slate200: '#e2e8f0',
    slate100: '#f1f5f9',
    emerald: '#059669',
    orange: '#ea580c',
    red: '#dc2626',
    amber: '#d97706',
    indigo: '#4338ca',
    white: '#ffffff',
};

const styles = StyleSheet.create({
    page: {
        fontFamily: 'Helvetica',
        fontSize: 9,
        paddingHorizontal: 36,
        paddingVertical: 32,
        color: colors.slate900,
        backgroundColor: colors.white,
    },
    // Title page header
    titleBlock: {
        borderBottomWidth: 2,
        borderBottomColor: colors.brand,
        paddingBottom: 12,
        marginBottom: 14,
    },
    universityName: {
        fontSize: 15,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
    },
    headerSub: {
        fontSize: 8,
        color: colors.slate500,
        marginTop: 1,
    },
    docTitle: {
        fontSize: 12,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate900,
        marginTop: 6,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
    },
    metaRow: {
        flexDirection: 'row',
        gap: 20,
        marginTop: 6,
    },
    metaLabel: {
        fontSize: 7,
        color: colors.slate500,
        fontFamily: 'Helvetica-Bold',
        textTransform: 'uppercase',
    },
    metaValue: {
        fontSize: 8,
        color: colors.slate900,
        fontFamily: 'Helvetica-Bold',
    },
    // Summary cards row
    cardsRow: {
        flexDirection: 'row',
        gap: 6,
        marginBottom: 14,
    },
    card: {
        flex: 1,
        borderRadius: 4,
        padding: 8,
        alignItems: 'center',
    },
    cardNumber: {
        fontSize: 18,
        fontFamily: 'Helvetica-Bold',
    },
    cardLabel: {
        fontSize: 6.5,
        color: colors.slate500,
        textTransform: 'uppercase',
        letterSpacing: 0.3,
        marginTop: 2,
    },
    // Table
    sectionTitle: {
        fontSize: 9,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate700,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginBottom: 5,
        marginTop: 10,
    },
    tableHeader: {
        flexDirection: 'row',
        backgroundColor: colors.slate900,
        paddingHorizontal: 5,
        paddingVertical: 5,
        borderRadius: 2,
    },
    tableRow: {
        flexDirection: 'row',
        borderBottomWidth: 0.5,
        borderBottomColor: colors.slate200,
        paddingHorizontal: 5,
        paddingVertical: 3.5,
    },
    tableRowAlt: { backgroundColor: colors.slate100 },
    thText: {
        fontSize: 6.5,
        fontFamily: 'Helvetica-Bold',
        color: colors.white,
        textTransform: 'uppercase',
        letterSpacing: 0.3,
    },
    tdText: { fontSize: 8, color: colors.slate700 },
    tdBold: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: colors.slate900 },
    colNo: { width: '4%' },
    colStudent: { width: '24%' },
    colId: { width: '14%' },
    colLevel: { width: '8%', textAlign: 'center' },
    colCgpa: { width: '9%', textAlign: 'right' },
    colCredits: { width: '9%', textAlign: 'right' },
    colFailed: { width: '9%', textAlign: 'right' },
    colStanding: { width: '14%', textAlign: 'center' },
    colRecom: { width: '9%', textAlign: 'center' },
    // Board minutes
    minutesBox: {
        backgroundColor: colors.slate100,
        borderRadius: 4,
        padding: 10,
        marginTop: 10,
    },
    minutesTitle: {
        fontSize: 10,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate900,
        marginBottom: 6,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    minutesLine: {
        fontSize: 8,
        color: colors.slate700,
        marginBottom: 3,
    },
    signBlock: {
        borderTopWidth: 0.5,
        borderTopColor: colors.slate500,
        marginTop: 14,
        paddingTop: 6,
        width: '40%',
    },
    signLabel: {
        fontSize: 7,
        color: colors.slate500,
    },
    // Footer
    footer: {
        position: 'absolute',
        bottom: 20,
        left: 36,
        right: 36,
        flexDirection: 'row',
        justifyContent: 'space-between',
        borderTopWidth: 0.5,
        borderTopColor: colors.slate200,
        paddingTop: 5,
    },
    footerText: { fontSize: 7, color: colors.slate500 },
});

function standingColor(s: string): string {
    if (s === 'GOOD_STANDING') return colors.emerald;
    if (s === 'PROBATION') return colors.amber;
    if (s === 'REPEAT') return colors.orange;
    if (s === 'WITHDRAWN' || s === 'BARRED_EXAM') return colors.red;
    if (s === 'GRADUATED') return colors.indigo;
    return colors.slate700;
}

function recomColor(r: string): string {
    if (r === 'PROMOTE' || r === 'NORMAL') return colors.emerald;
    if (r === 'REPEAT') return colors.orange;
    if (r === 'WITHDRAW') return colors.red;
    if (r === 'GRADUATE') return colors.indigo;
    return colors.slate700;
}

interface BoardReportPDFProps {
    institution?: InstitutionSettings;
    report: AcademicBoardReport;
}

const BoardReportPDF: React.FC<BoardReportPDFProps> = ({ report, institution = defaultInstitution }) => (
    <Document title="Academic Board Report" author={institution.shortName}>
        <Page size="A4" orientation="landscape" style={styles.page}>
            {/* Header */}
            <View style={styles.titleBlock}>
                <Text style={styles.universityName}>{institution.shortName} — {institution.subtitle}</Text>
                <Text style={styles.docTitle}>Academic Board Report</Text>
                <View style={styles.metaRow}>
                    <View>
                        <Text style={styles.metaLabel}>Generated</Text>
                        <Text style={styles.metaValue}>
                            {new Date(report.generatedAt).toLocaleString('en-GB', {
                                day: '2-digit', month: 'long', year: 'numeric',
                                hour: '2-digit', minute: '2-digit',
                            })}
                        </Text>
                    </View>
                    <View>
                        <Text style={styles.metaLabel}>Total Students</Text>
                        <Text style={styles.metaValue}>{report.totalStudents}</Text>
                    </View>
                </View>
            </View>

            {/* Summary Cards */}
            <View style={styles.cardsRow}>
                {[
                    { label: 'Total Students', value: report.totalStudents, bg: colors.slate100, numColor: colors.slate900 },
                    { label: 'Promoting', value: report.promoting, bg: '#d1fae5', numColor: colors.emerald },
                    { label: 'Repeating', value: report.repeating, bg: '#ffedd5', numColor: colors.orange },
                    { label: 'Withdrawing', value: report.withdrawing, bg: '#fee2e2', numColor: colors.red },
                    { label: 'Graduating', value: report.graduating, bg: '#e0e7ff', numColor: colors.indigo },
                    { label: 'On Probation', value: report.onProbation, bg: '#fef3c7', numColor: colors.amber },
                ].map(card => (
                    <View key={card.label} style={[styles.card, { backgroundColor: card.bg }]}>
                        <Text style={[styles.cardNumber, { color: card.numColor }]}>{card.value}</Text>
                        <Text style={styles.cardLabel}>{card.label}</Text>
                    </View>
                ))}
            </View>

            {/* Detailed Table */}
            <Text style={styles.sectionTitle}>Student Academic Standing</Text>
            <View style={styles.tableHeader}>
                <View style={styles.colNo}><Text style={styles.thText}>#</Text></View>
                <View style={styles.colStudent}><Text style={styles.thText}>Student Name</Text></View>
                <View style={styles.colId}><Text style={styles.thText}>Student ID</Text></View>
                <View style={styles.colLevel}><Text style={styles.thText}>Lvl</Text></View>
                <View style={styles.colCgpa}><Text style={styles.thText}>CGPA</Text></View>
                <View style={styles.colCredits}><Text style={styles.thText}>Credits</Text></View>
                <View style={styles.colFailed}><Text style={styles.thText}>Failed</Text></View>
                <View style={styles.colStanding}><Text style={styles.thText}>Standing</Text></View>
                <View style={styles.colRecom}><Text style={styles.thText}>Recom.</Text></View>
            </View>

            {report.rows.map((row, idx) => (
                <View key={row.studentId} style={[styles.tableRow, idx % 2 === 1 ? styles.tableRowAlt : {}]}>
                    <View style={styles.colNo}><Text style={styles.tdText}>{idx + 1}</Text></View>
                    <View style={styles.colStudent}><Text style={styles.tdBold}>{row.studentName}</Text></View>
                    <View style={styles.colId}><Text style={[styles.tdText, { fontFamily: 'Helvetica' }]}>{row.studentId}</Text></View>
                    <View style={styles.colLevel}><Text style={styles.tdText}>{row.level}</Text></View>
                    <View style={styles.colCgpa}>
                        <Text style={[styles.tdBold, {
                            color: row.cgpa >= 3.0 ? colors.emerald : row.cgpa >= 2.0 ? colors.brand : row.cgpa >= 1.5 ? colors.amber : colors.red,
                        }]}>
                            {row.cgpa.toFixed(2)}
                        </Text>
                    </View>
                    <View style={styles.colCredits}><Text style={styles.tdText}>{row.creditsEarned}</Text></View>
                    <View style={styles.colFailed}>
                        <Text style={[styles.tdText, { color: row.failedCoursesCount > 0 ? colors.red : colors.slate500 }]}>
                            {row.failedCoursesCount > 0 ? row.failedCoursesCount : '—'}
                        </Text>
                    </View>
                    <View style={styles.colStanding}>
                        <Text style={[styles.tdText, { fontSize: 7, color: standingColor(row.academicStanding) }]}>
                            {row.academicStanding.replace(/_/g, ' ')}
                        </Text>
                    </View>
                    <View style={styles.colRecom}>
                        <Text style={[styles.tdText, { fontFamily: 'Helvetica-Bold', color: recomColor(row.recommendation) }]}>
                            {row.recommendation}
                        </Text>
                    </View>
                </View>
            ))}

            {/* Board Minutes */}
            <View style={styles.minutesBox} break>
                <Text style={styles.minutesTitle}>Academic Board Meeting Minutes</Text>
                <Text style={styles.minutesLine}>Generated: {new Date(report.generatedAt).toLocaleString('en-GB')}</Text>
                <Text style={styles.minutesLine}> </Text>
                <Text style={styles.minutesLine}>ATTENDANCE AND ACADEMIC STANDING REPORT</Text>
                <Text style={styles.minutesLine}>Total Active Students: {report.totalStudents}</Text>
                <Text style={styles.minutesLine}> </Text>
                <Text style={styles.minutesLine}>SUMMARY</Text>
                <Text style={styles.minutesLine}>- Students for promotion: {report.promoting}</Text>
                <Text style={styles.minutesLine}>- Students to repeat: {report.repeating}</Text>
                <Text style={styles.minutesLine}>- Students to withdraw: {report.withdrawing}</Text>
                <Text style={styles.minutesLine}>- Students graduating: {report.graduating}</Text>
                <Text style={styles.minutesLine}>- Students on academic probation: {report.onProbation}</Text>
                <Text style={styles.minutesLine}> </Text>
                <Text style={styles.minutesLine}>
                    Resolved: The Academic Board has reviewed and approved the above academic standings and recommendations.
                </Text>
                <View style={styles.signBlock}>
                    <Text style={styles.signLabel}>Signed: _______________________</Text>
                    <Text style={[styles.signLabel, { marginTop: 3 }]}>Chair, Academic Board</Text>
                    <Text style={[styles.signLabel, { marginTop: 10 }]}>Date: _________________________</Text>
                </View>
            </View>

            {/* Footer */}
            <View style={styles.footer} fixed>
                <Text style={styles.footerText}>{institution.shortName} — Academic Board Report</Text>
                <Text style={styles.footerText}>
                    Generated: {new Date().toLocaleDateString('en-GB')} · CONFIDENTIAL
                </Text>
            </View>
        </Page>
    </Document>
);

export default BoardReportPDF;
