import React from 'react';
import {
  Document, Page, View, Text, StyleSheet, Font,
} from '@react-pdf/renderer';
import type {
  TranscriptResponse, TranscriptYear, TranscriptSemester, TranscriptResult,
} from '../../types';

Font.registerHyphenationCallback((word) => [word]);

// ── Colours ──────────────────────────────────────────────────────────────────
const C = {
  blue:      '#0000CD',
  black:     '#000000',
  white:     '#FFFFFF',
  gray:      '#555555',
  lightGray: '#AAAAAA',
  red:       '#CC0000',
  bg:        '#F5F5F5',
};

// ── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  page: {
    fontFamily: 'Helvetica',
    fontSize: 8,
    paddingHorizontal: 36,
    paddingVertical: 36,
    color: C.black,
    backgroundColor: C.white,
  },
  watermark: {
    position: 'absolute',
    top: 260,
    left: 40,
    fontSize: 28,
    color: C.red,
    opacity: 0.08,
    fontFamily: 'Helvetica-Bold',
    transform: 'rotate(-45deg)',
  },
  slipTitle: {
    fontSize: 11,
    fontFamily: 'Helvetica-Bold',
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  separatorLine: { textAlign: 'center', fontSize: 7, color: C.lightGray, marginBottom: 8 },
  infoBox: { flexDirection: 'row', marginBottom: 10, gap: 20 },
  infoCol: { flex: 1 },
  infoLabel: {
    fontSize: 7, color: C.blue, fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase', marginBottom: 1,
  },
  infoValue: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: C.black },
  yearHeading: {
    fontSize: 8, fontFamily: 'Helvetica-Bold', textAlign: 'center',
    textTransform: 'uppercase', marginBottom: 4, marginTop: 8,
  },
  semHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  semHeaderText: { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  tableHeaderRow: {
    flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.black,
    paddingVertical: 2, marginBottom: 2,
  },
  tableRow: {
    flexDirection: 'row', paddingVertical: 2,
    borderBottomWidth: 0.5, borderBottomColor: '#DDDDDD',
  },
  colCode:   { width: '15%', fontSize: 7, fontFamily: 'Helvetica-Bold' },
  colTitle:  { flex: 1,      fontSize: 7 },
  colGrade:  { width: '10%', fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  colCredit: { width: '10%', fontSize: 7, textAlign: 'center' },
  colGP:     { width: '15%', fontSize: 7, textAlign: 'center' },
  thText:    { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerRow: {
    flexDirection: 'row', justifyContent: 'flex-end',
    gap: 16, marginTop: 3, marginBottom: 6,
  },
  footerLabel: { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerValue: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  dashed: {
    borderBottomWidth: 1, borderBottomColor: C.lightGray,
    borderStyle: 'dashed', marginBottom: 6,
  },
  noteBox: {
    marginTop: 16, padding: 8,
    borderWidth: 0.5, borderColor: C.lightGray,
    borderStyle: 'dashed',
  },
  noteText: { fontSize: 7, color: C.gray, fontFamily: 'Helvetica-Oblique', textAlign: 'center' },
  pageFooter: {
    position: 'absolute', bottom: 16, left: 36, right: 36,
    flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center',
  },
  footerPageNo: { fontSize: 7, color: C.gray },
});

// ── Sub-components ────────────────────────────────────────────────────────────

const SlipResultRow: React.FC<{ result: TranscriptResult; odd: boolean }> = ({ result, odd }) => {
  const code = result.attemptNumber > 1 ? `*${result.courseCode}` : result.courseCode;
  return (
    <View style={[styles.tableRow, odd ? { backgroundColor: C.bg } : {}]}>
      <Text style={styles.colCode}>{code}</Text>
      <Text style={styles.colTitle}>{result.courseTitle}</Text>
      <Text style={styles.colGrade}>{result.gradeLetter}</Text>
      <Text style={styles.colCredit}>{result.creditUnits}</Text>
      <Text style={styles.colGP}>{Number(result.gradePoint).toFixed(2)}</Text>
    </View>
  );
};

const SlipSemesterBlock: React.FC<{ semester: TranscriptSemester }> = ({ semester }) => (
  <View>
    <View style={styles.semHeaderRow}>
      <Text style={styles.semHeaderText}>
        {semester.semesterLabel}
        {semester.semesterType === 'RESIT' ? ' (RESIT)' : ''}
      </Text>
      <Text style={styles.semHeaderText}>CC: {semester.cumulativeCreditCount}</Text>
    </View>
    <View style={styles.tableHeaderRow}>
      <Text style={[styles.colCode,   styles.thText]}>Course Code</Text>
      <Text style={[styles.colTitle,  styles.thText]}>Course Title</Text>
      <Text style={[styles.colGrade,  styles.thText]}>Grade</Text>
      <Text style={[styles.colCredit, styles.thText]}>Credit</Text>
      <Text style={[styles.colGP,     styles.thText]}>Grade Point</Text>
    </View>
    {semester.results.map((r, i) => (
      <SlipResultRow key={r.resultId} result={r} odd={i % 2 === 1} />
    ))}
    <View style={styles.footerRow}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.footerLabel}>GPA:</Text>
        <Text style={styles.footerValue}>{Number(semester.semesterGpa).toFixed(2)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.footerLabel}>CGPA:</Text>
        <Text style={styles.footerValue}>{Number(semester.cumulativeGpa).toFixed(2)}</Text>
      </View>
    </View>
    <View style={styles.dashed} />
  </View>
);

// ── Main Component ────────────────────────────────────────────────────────────

interface StudentResultSlipPDFProps {
  transcript: TranscriptResponse;
  filteredYear: number | null;
  filteredSemesterId: string | null;
  filteredSessionLabel?: string | null;
}

export const StudentResultSlipPDF: React.FC<StudentResultSlipPDFProps> = ({
  transcript,
  filteredYear,
  filteredSemesterId,
  filteredSessionLabel,
}) => {
  // Apply year/semester filter
  const visibleYears: TranscriptYear[] = filteredYear !== null
    ? transcript.years
        .filter((y) => y.programmeYear === filteredYear && (!filteredSessionLabel || y.academicSessionLabel === filteredSessionLabel))
        .map((y) => {
          if (filteredSemesterId !== null) {
            return {
              ...y,
              semesters: y.semesters.filter((s) => s.semesterLabel === filteredSemesterId),
            };
          }
          return y;
        })
    : transcript.years;

  const pageFooter = (
    <View style={styles.pageFooter} fixed>
      <Text
        style={styles.footerPageNo}
        render={({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
          `Page ${pageNumber} of ${totalPages}`
        }
      />
    </View>
  );

  return (
    <Document title={`Result Slip — ${transcript.studentName}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.watermark}>UNOFFICIAL — FOR PERSONAL USE ONLY</Text>

        <Text style={styles.slipTitle}>Result Slip — Unofficial Copy</Text>
        <Text style={styles.separatorLine}>- - - - - - - - - - - - - - - - - - - - - - - - -</Text>

        {/* Student info: Name, Registration No, Programme only */}
        <View style={styles.infoBox}>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Name</Text>
            <Text style={styles.infoValue}>{transcript.studentName}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Registration No.</Text>
            <Text style={styles.infoValue}>{transcript.studentId}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Programme</Text>
            <Text style={styles.infoValue}>{transcript.programme}</Text>
          </View>
        </View>

        {/* Results */}
        {visibleYears.map((year: TranscriptYear) => (
          <View key={`${year.programmeYear}-${year.academicSessionLabel}`}>
            <Text style={styles.yearHeading}>
              Year {year.programmeYear} — {year.academicSessionLabel}
            </Text>
            {year.semesters.map((sem: TranscriptSemester) => (
              <SlipSemesterBlock
                key={`${sem.semesterLabel}-${sem.semesterType}`}
                semester={sem}
              />
            ))}
          </View>
        ))}

        {/* Disclaimer */}
        <View style={styles.noteBox}>
          <Text style={styles.noteText}>
            This is an unofficial result slip for personal reference only. It is not a valid
            academic document. For an official transcript, submit a Transcript Request through
            the Student Services office.
          </Text>
          <Text style={[styles.noteText, { marginTop: 4 }]}>
            * Courses marked with an asterisk (*) were retaken.
          </Text>
        </View>

        {pageFooter}
      </Page>
    </Document>
  );
};

export default StudentResultSlipPDF;
