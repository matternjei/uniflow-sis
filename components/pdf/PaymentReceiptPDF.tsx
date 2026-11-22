import type { InstitutionSettings } from '../../types';
import React from 'react';
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';

const colors = {
  brand: '#0284c7',
  brandDark: '#0369a1',
  text: '#1e293b',
  muted: '#64748b',
  border: '#e2e8f0',
  bg: '#f8fafc',
  success: '#059669',
  white: '#ffffff',
};

const styles = StyleSheet.create({
  page: {
    padding: 40,
    fontSize: 10,
    fontFamily: 'Helvetica',
    color: colors.text,
    backgroundColor: colors.white,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: 2,
    borderBottomColor: colors.brand,
  },
  schoolName: {
    fontSize: 16,
    fontFamily: 'Helvetica-Bold',
    color: colors.brand,
  },
  schoolSub: {
    fontSize: 9,
    color: colors.muted,
    marginTop: 2,
  },
  receiptLabel: {
    fontSize: 20,
    fontFamily: 'Helvetica-Bold',
    color: colors.brand,
    textAlign: 'right',
  },
  receiptDate: {
    fontSize: 9,
    color: colors.muted,
    textAlign: 'right',
    marginTop: 4,
  },
  section: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 10,
    fontFamily: 'Helvetica-Bold',
    color: colors.brand,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  label: {
    fontSize: 9,
    color: colors.muted,
    width: '40%',
  },
  value: {
    fontSize: 10,
    fontFamily: 'Helvetica-Bold',
    color: colors.text,
    width: '60%',
    textAlign: 'right',
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginVertical: 8,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.bg,
    borderRadius: 4,
    marginTop: 8,
  },
  totalLabel: {
    fontSize: 12,
    fontFamily: 'Helvetica-Bold',
    color: colors.text,
  },
  totalValue: {
    fontSize: 14,
    fontFamily: 'Helvetica-Bold',
    color: colors.success,
  },
  footer: {
    position: 'absolute',
    bottom: 30,
    left: 40,
    right: 40,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footerText: {
    fontSize: 8,
    color: colors.muted,
  },
  badge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    backgroundColor: '#dcfce7',
    borderRadius: 4,
    alignSelf: 'flex-end',
  },
  badgeText: {
    fontSize: 9,
    fontFamily: 'Helvetica-Bold',
    color: colors.success,
  },
});

interface PaymentReceiptProps {
  schoolName: string;
  institution?: InstitutionSettings;
  studentName: string;
  studentId: string;
  programme?: string;
  level?: string;
  transactionRef: string;
  date: string;
  amount: number;
  description: string;
  method?: string;
}

const PaymentReceiptPDF: React.FC<PaymentReceiptProps> = ({
  schoolName: suppliedName,
  institution,
  studentName,
  studentId,
  programme,
  level,
  transactionRef,
  date,
  amount,
  description,
  method,
}) => {
  const schoolName = institution?.displayName ?? suppliedName;
  return (
    <Document>
      <Page size="A5" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.schoolName}>{schoolName}</Text>
            <Text style={styles.schoolSub}>Student Information System</Text>
          </View>
          <View>
            <Text style={styles.receiptLabel}>RECEIPT</Text>
            <Text style={styles.receiptDate}>{date}</Text>
          </View>
        </View>

        {/* Student Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Student Details</Text>
          <View style={styles.row}>
            <Text style={styles.label}>Name</Text>
            <Text style={styles.value}>{studentName}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Student ID</Text>
            <Text style={styles.value}>{studentId}</Text>
          </View>
          {programme && (
            <View style={styles.row}>
              <Text style={styles.label}>Programme</Text>
              <Text style={styles.value}>{programme}</Text>
            </View>
          )}
          {level && (
            <View style={styles.row}>
              <Text style={styles.label}>Level</Text>
              <Text style={styles.value}>{level}</Text>
            </View>
          )}
        </View>

        <View style={styles.divider} />

        {/* Transaction Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Transaction Details</Text>
          <View style={styles.row}>
            <Text style={styles.label}>Reference</Text>
            <Text style={styles.value}>{transactionRef}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Description</Text>
            <Text style={styles.value}>{description}</Text>
          </View>
          {method && (
            <View style={styles.row}>
              <Text style={styles.label}>Payment Method</Text>
              <Text style={styles.value}>{method}</Text>
            </View>
          )}
          <View style={styles.row}>
            <Text style={styles.label}>Status</Text>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>PAID</Text>
            </View>
          </View>
        </View>

        {/* Total */}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Amount Paid</Text>
          <Text style={styles.totalValue}>GH₵{amount.toLocaleString()}</Text>
        </View>

        {/* Footer */}
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{schoolName} — Payment Receipt</Text>
          <Text style={styles.footerText}>Ref: {transactionRef}</Text>
        </View>
      </Page>
    </Document>
  );
};

export default PaymentReceiptPDF;
