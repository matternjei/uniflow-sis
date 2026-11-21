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
import { GraduationRecord } from '../../types';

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
    yellow: '#b45309',
    indigo: '#4338ca',
    white: '#ffffff',
    gold: '#ca8a04',
};

const AWARD_COLORS: Record<string, string> = {
    Distinction: colors.gold,
    Merit: colors.blue,
    Credit: colors.emerald,
    Pass: colors.slate700,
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
    header: {
        borderBottomWidth: 2,
        borderBottomColor: colors.brand,
        paddingBottom: 12,
        marginBottom: 16,
        alignItems: 'center',
    },
    universityName: {
        fontSize: 16,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
    },
    schoolName: {
        fontSize: 9,
        color: colors.slate500,
        marginTop: 2,
    },
    docTitle: {
        fontSize: 13,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate900,
        marginTop: 6,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
    },
    ceremony: {
        fontSize: 9,
        color: colors.slate500,
        marginTop: 3,
        fontFamily: 'Helvetica-Oblique',
    },
    // Stats banner
    statsBanner: {
        flexDirection: 'row',
        backgroundColor: colors.brand,
        borderRadius: 4,
        marginBottom: 14,
    },
    statItem: {
        flex: 1,
        padding: 8,
        alignItems: 'center',
        borderRightWidth: 0.5,
        borderRightColor: 'rgba(255,255,255,0.2)',
    },
    statNumber: {
        fontSize: 16,
        fontFamily: 'Helvetica-Bold',
        color: colors.white,
    },
    statLabel: {
        fontSize: 6.5,
        color: 'rgba(255,255,255,0.7)',
        textTransform: 'uppercase',
        letterSpacing: 0.3,
        marginTop: 2,
    },
    // Award breakdown
    awardRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 14,
    },
    awardCard: {
        flex: 1,
        borderRadius: 4,
        padding: 8,
        borderWidth: 0.5,
        borderColor: colors.slate200,
        alignItems: 'center',
    },
    awardCount: {
        fontSize: 18,
        fontFamily: 'Helvetica-Bold',
    },
    awardLabel: {
        fontSize: 7,
        textTransform: 'uppercase',
        marginTop: 2,
        letterSpacing: 0.3,
    },
    // Table
    tableHeader: {
        flexDirection: 'row',
        backgroundColor: colors.slate900,
        paddingHorizontal: 6,
        paddingVertical: 5,
        borderRadius: 2,
    },
    tableRow: {
        flexDirection: 'row',
        borderBottomWidth: 0.5,
        borderBottomColor: colors.slate200,
        paddingHorizontal: 6,
        paddingVertical: 4,
    },
    tableRowAlt: { backgroundColor: colors.slate100 },
    thText: {
        fontSize: 7,
        fontFamily: 'Helvetica-Bold',
        color: colors.white,
        textTransform: 'uppercase',
    },
    tdText: { fontSize: 8, color: colors.slate700 },
    tdBold: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: colors.slate900 },
    colNo: { width: '5%' },
    colStudent: { flex: 1 },
    colId: { width: '16%' },
    colCgpa: { width: '10%', textAlign: 'right' },
    colAward: { width: '14%', textAlign: 'center' },
    colProgram: { width: '20%' },
    colYear: { width: '8%', textAlign: 'center' },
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

interface GraduationListPDFProps {
    institution?: InstitutionSettings;
    records: GraduationRecord[];
    ceremonyYear?: number;
}

const GraduationListPDF: React.FC<GraduationListPDFProps> = ({ records, ceremonyYear, institution = defaultInstitution }) => {
    const awardCounts = {
        Distinction: records.filter(r => r.award === 'Distinction').length,
        Merit: records.filter(r => r.award === 'Merit').length,
        Credit: records.filter(r => r.award === 'Credit').length,
        Pass: records.filter(r => r.award === 'Pass').length,
    };

    return (
        <Document title="Graduation List" author={institution.shortName}>
            <Page size="A4" style={styles.page}>
                {/* Header */}
                <View style={styles.header}>
                    <Text style={styles.universityName}>{institution.shortName}</Text>
                    <Text style={styles.schoolName}>{institution.subtitle}</Text>
                    <Text style={styles.docTitle}>Graduation List</Text>
                    {ceremonyYear && (
                        <Text style={styles.ceremony}>{ceremonyYear} Convocation Ceremony</Text>
                    )}
                </View>

                {/* Statistics Banner */}
                <View style={styles.statsBanner}>
                    <View style={styles.statItem}>
                        <Text style={styles.statNumber}>{records.length}</Text>
                        <Text style={styles.statLabel}>Total Graduates</Text>
                    </View>
                    {(Object.entries(awardCounts) as [string, number][]).map(([award, count]) => (
                        <View key={award} style={styles.statItem}>
                            <Text style={styles.statNumber}>{count}</Text>
                            <Text style={styles.statLabel}>{award}</Text>
                        </View>
                    ))}
                </View>

                {/* Award Breakdown Cards */}
                <View style={styles.awardRow}>
                    {(Object.entries(awardCounts) as [string, number][]).map(([award, count]) => (
                        <View key={award} style={styles.awardCard}>
                            <Text style={[styles.awardCount, { color: AWARD_COLORS[award] || colors.slate700 }]}>{count}</Text>
                            <Text style={[styles.awardLabel, { color: AWARD_COLORS[award] || colors.slate700 }]}>{award}</Text>
                        </View>
                    ))}
                </View>

                {/* Graduates Table */}
                <View style={styles.tableHeader}>
                    <View style={styles.colNo}><Text style={styles.thText}>#</Text></View>
                    <View style={styles.colStudent}><Text style={styles.thText}>Full Name</Text></View>
                    <View style={styles.colId}><Text style={styles.thText}>Student ID</Text></View>
                    <View style={styles.colCgpa}><Text style={styles.thText}>CGPA</Text></View>
                    <View style={styles.colAward}><Text style={styles.thText}>Award</Text></View>
                    <View style={styles.colProgram}><Text style={styles.thText}>Programme</Text></View>
                    <View style={styles.colYear}><Text style={styles.thText}>Year</Text></View>
                </View>

                {records.map((record, idx) => (
                    <View key={record.id} style={[styles.tableRow, idx % 2 === 1 ? styles.tableRowAlt : {}]}>
                        <View style={styles.colNo}><Text style={styles.tdText}>{idx + 1}</Text></View>
                        <View style={styles.colStudent}><Text style={styles.tdBold}>{record.studentName}</Text></View>
                        <View style={styles.colId}>
                            <Text style={[styles.tdText, { fontFamily: 'Helvetica' }]}>{record.studentId}</Text>
                        </View>
                        <View style={styles.colCgpa}>
                            <Text style={[styles.tdBold, { color: colors.brand }]}>{record.cgpa.toFixed(2)}</Text>
                        </View>
                        <View style={styles.colAward}>
                            <Text style={[styles.tdText, {
                                fontFamily: 'Helvetica-Bold',
                                color: AWARD_COLORS[record.award] || colors.slate700,
                            }]}>
                                {record.award}
                            </Text>
                        </View>
                        <View style={styles.colProgram}>
                            <Text style={styles.tdText}>{record.programName || '—'}</Text>
                        </View>
                        <View style={styles.colYear}>
                            <Text style={styles.tdText}>{record.graduationYear}</Text>
                        </View>
                    </View>
                ))}

                {/* Footer */}
                <View style={styles.footer} fixed>
                    <Text style={styles.footerText}>{institution.shortName} — Graduation List</Text>
                    <Text style={styles.footerText}>Generated: {new Date().toLocaleDateString('en-GB')}</Text>
                </View>
            </Page>
        </Document>
    );
};

export default GraduationListPDF;
