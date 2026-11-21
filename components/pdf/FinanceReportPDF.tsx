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
import { OutstandingBalanceRow, PaymentCollectionSummary } from '../../services/dataService';

Font.registerHyphenationCallback(word => [word]);

const colors = {
    brand: '#6366f1',
    slate900: '#0f172a',
    slate700: '#334155',
    slate500: '#64748b',
    slate300: '#cbd5e1',
    slate200: '#e2e8f0',
    slate100: '#f1f5f9',
    emerald: '#059669',
    red: '#dc2626',
    amber: '#d97706',
    white: '#ffffff',
};

const fmt = (n: number) =>
    `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
        paddingBottom: 10,
        marginBottom: 14,
    },
    universityName: {
        fontSize: 15,
        fontFamily: 'Helvetica-Bold',
        color: colors.brand,
    },
    docTitle: {
        fontSize: 12,
        fontFamily: 'Helvetica-Bold',
        color: colors.slate900,
        marginTop: 4,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
    },
    metaRow: {
        flexDirection: 'row',
        gap: 20,
        marginTop: 4,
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
    // Summary cards
    cardsRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 14,
    },
    card: {
        flex: 1,
        borderRadius: 4,
        padding: 10,
    },
    cardNumber: {
        fontSize: 13,
        fontFamily: 'Helvetica-Bold',
    },
    cardLabel: {
        fontSize: 6.5,
        color: colors.slate500,
        textTransform: 'uppercase',
        letterSpacing: 0.3,
        marginTop: 2,
    },
    // Status row
    statusRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 14,
    },
    statusCard: {
        flex: 1,
        borderRadius: 4,
        padding: 8,
        alignItems: 'center',
        borderWidth: 0.5,
        borderColor: colors.slate200,
    },
    statusNumber: {
        fontSize: 16,
        fontFamily: 'Helvetica-Bold',
    },
    statusLabel: {
        fontSize: 7,
        color: colors.slate500,
        textTransform: 'uppercase',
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
        borderTopWidth: 0.5,
        borderTopColor: colors.slate200,
        paddingTop: 10,
    },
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
        paddingVertical: 3.5,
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
    colSemester: { width: '18%' },
    colBilled: { width: '14%', textAlign: 'right' },
    colPaid: { width: '14%', textAlign: 'right' },
    colOutstanding: { width: '14%', textAlign: 'right' },
    colStatus: { width: '11%', textAlign: 'center' },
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

interface FinanceReportPDFProps {
    institution?: InstitutionSettings;
    semesterId: string;
    summary: PaymentCollectionSummary | null;
    balances: OutstandingBalanceRow[];
}

const FinanceReportPDF: React.FC<FinanceReportPDFProps> = ({ semesterId, summary, balances, institution = defaultInstitution }) => (
    <Document title="Finance Collection Report" author={institution.shortName}>
        <Page size="A4" style={styles.page}>
            {/* Header */}
            <View style={styles.header}>
                <Text style={styles.universityName}>{institution.shortName} — Finance Office</Text>
                <Text style={styles.docTitle}>Finance Collection Report</Text>
                <View style={styles.metaRow}>
                    <View>
                        <Text style={styles.metaLabel}>Semester</Text>
                        <Text style={styles.metaValue}>{semesterId || 'All Semesters'}</Text>
                    </View>
                    <View>
                        <Text style={styles.metaLabel}>Generated</Text>
                        <Text style={styles.metaValue}>
                            {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}
                        </Text>
                    </View>
                </View>
            </View>

            {/* Summary Cards */}
            {summary && (
                <>
                    <View style={styles.cardsRow}>
                        {[
                            { label: 'Total Billed', value: fmt(summary.totalBilled), bg: colors.slate100, numColor: colors.slate900 },
                            { label: 'Total Collected', value: fmt(summary.totalCollected), bg: '#d1fae5', numColor: colors.emerald },
                            { label: 'Outstanding', value: fmt(summary.totalOutstanding), bg: '#fee2e2', numColor: colors.red },
                            { label: 'Collection Rate', value: `${summary.collectionRate}%`, bg: '#e0e7ff', numColor: colors.brand },
                        ].map(card => (
                            <View key={card.label} style={[styles.card, { backgroundColor: card.bg }]}>
                                <Text style={[styles.cardNumber, { color: card.numColor }]}>{card.value}</Text>
                                <Text style={styles.cardLabel}>{card.label}</Text>
                            </View>
                        ))}
                    </View>
                    <View style={styles.statusRow}>
                        {[
                            { label: 'Fully Paid', value: summary.paidCount, color: colors.emerald, bg: '#d1fae5' },
                            { label: 'Partial', value: summary.partialCount, color: colors.amber, bg: '#fef3c7' },
                            { label: 'Unpaid', value: summary.unpaidCount, color: colors.red, bg: '#fee2e2' },
                        ].map(card => (
                            <View key={card.label} style={[styles.statusCard, { backgroundColor: card.bg }]}>
                                <Text style={[styles.statusNumber, { color: card.color }]}>{card.value}</Text>
                                <Text style={styles.statusLabel}>{card.label}</Text>
                            </View>
                        ))}
                    </View>
                </>
            )}

            {/* Outstanding Balances Table */}
            {balances.length > 0 && (
                <>
                    <Text style={styles.sectionTitle}>Outstanding Balances ({balances.length} students)</Text>
                    <View style={styles.tableHeader}>
                        <View style={styles.colNo}><Text style={styles.thText}>#</Text></View>
                        <View style={styles.colStudent}><Text style={styles.thText}>Student</Text></View>
                        <View style={styles.colSemester}><Text style={styles.thText}>Semester</Text></View>
                        <View style={styles.colBilled}><Text style={styles.thText}>Billed</Text></View>
                        <View style={styles.colPaid}><Text style={styles.thText}>Paid</Text></View>
                        <View style={styles.colOutstanding}><Text style={styles.thText}>Outstanding</Text></View>
                        <View style={styles.colStatus}><Text style={styles.thText}>Status</Text></View>
                    </View>
                    {balances.map((row, idx) => (
                        <View key={`${row.studentId}-${row.semesterId}`} style={[styles.tableRow, idx % 2 === 1 ? styles.tableRowAlt : {}]}>
                            <View style={styles.colNo}><Text style={styles.tdText}>{idx + 1}</Text></View>
                            <View style={styles.colStudent}>
                                <Text style={styles.tdBold}>{row.studentName}</Text>
                                <Text style={[styles.tdText, { fontSize: 7, color: colors.slate500 }]}>{row.studentId}</Text>
                            </View>
                            <View style={styles.colSemester}>
                                <Text style={[styles.tdText, { fontSize: 7.5 }]}>{row.semesterId.replace(/_/g, '/')}</Text>
                            </View>
                            <View style={styles.colBilled}>
                                <Text style={styles.tdText}>{fmt(row.totalAmount)}</Text>
                            </View>
                            <View style={styles.colPaid}>
                                <Text style={[styles.tdText, { color: colors.emerald }]}>{fmt(row.paidAmount)}</Text>
                            </View>
                            <View style={styles.colOutstanding}>
                                <Text style={[styles.tdBold, { color: row.outstandingAmount > 0 ? colors.red : colors.emerald }]}>
                                    {fmt(row.outstandingAmount)}
                                </Text>
                            </View>
                            <View style={styles.colStatus}>
                                <Text style={[styles.tdText, {
                                    fontSize: 7,
                                    fontFamily: 'Helvetica-Bold',
                                    color: row.status === 'PAID' ? colors.emerald : row.status === 'PARTIAL' ? colors.amber : colors.red,
                                }]}>
                                    {row.status}
                                </Text>
                            </View>
                        </View>
                    ))}
                </>
            )}

            {/* Footer */}
            <View style={styles.footer} fixed>
                <Text style={styles.footerText}>{institution.shortName} — Finance Report · CONFIDENTIAL</Text>
                <Text style={styles.footerText}>Generated: {new Date().toLocaleDateString('en-GB')}</Text>
            </View>
        </Page>
    </Document>
);

export default FinanceReportPDF;
