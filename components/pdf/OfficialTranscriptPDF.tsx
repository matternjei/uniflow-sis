import React from 'react';
import {
  Document, Page, View, Text, Image, StyleSheet, Font,
} from '@react-pdf/renderer';
import type {
  TranscriptResponse, TranscriptYear, TranscriptSemester, TranscriptResult, GradeScaleRow, InstitutionSettings,
} from '../../types';

Font.registerHyphenationCallback((word) => [word]);

// ── Colours ──────────────────────────────────────────────────────────────────
const C = {
  blue:      '#0000CD',
  black:     '#000000',
  white:     '#FFFFFF',
  gray:      '#555555',
  lightGray: '#AAAAAA',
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
    top: 280,
    left: 60,
    fontSize: 40,
    color: C.black,
    opacity: 0.08,
    fontFamily: 'Helvetica-Bold',
    transform: 'rotate(-45deg)',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  logoBox: { width: 60, height: 60, justifyContent: 'center', alignItems: 'center' },
  logoImage: { width: 52, height: 52, objectFit: 'contain' },
  logoPlaceholder: {
    fontSize: 7, color: C.blue, fontFamily: 'Helvetica-Bold', textAlign: 'center',
  },
  headerCenter: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  collegeName: {
    fontSize: 14, fontFamily: 'Helvetica-Bold', color: C.blue,
    textAlign: 'center', letterSpacing: 0.4,
  },
  contactLine: { fontSize: 7, color: C.gray, textAlign: 'center', marginTop: 2 },
  transcriptTitle: {
    fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center',
    textTransform: 'uppercase', letterSpacing: 1, marginTop: 4,
  },
  separatorLine: { textAlign: 'center', fontSize: 7, color: C.lightGray, marginVertical: 3 },
  infoBox: { flexDirection: 'row', marginBottom: 10, gap: 20 },
  infoCol: { flex: 1 },
  infoLabel: {
    fontSize: 7, color: C.blue, fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase', marginBottom: 1,
  },
  infoValue: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: C.black },
  yearHeading: {
    fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center',
    textTransform: 'uppercase', marginBottom: 6, marginTop: 10,
  },
  semHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  semHeaderText: { fontSize: 8, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  semCC: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  tableHeaderRow: {
    flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.black,
    paddingVertical: 3, marginBottom: 2,
  },
  tableRow: {
    flexDirection: 'row', paddingVertical: 2,
    borderBottomWidth: 0.5, borderBottomColor: '#DDDDDD',
  },
  colCode:   { width: '15%', fontSize: 7, fontFamily: 'Helvetica-Bold' },
  colTitle:  { flex: 1,      fontSize: 7 },
  colGrade:  { width: '10%', fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  colCredit: { width: '10%', fontSize: 7, textAlign: 'center' },
  colGP:     { width: '15%', fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Bold' },
  thText:   { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerRow: {
    flexDirection: 'row', justifyContent: 'flex-end',
    gap: 20, marginTop: 3, marginBottom: 8,
  },
  footerLabel: { fontSize: 7, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
  footerValue: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  dashed: {
    borderBottomWidth: 1, borderBottomColor: C.lightGray,
    borderStyle: 'dashed', marginBottom: 10,
  },
  finalBlock: { marginTop: 16, borderTopWidth: 1, borderTopColor: C.black, paddingTop: 10 },
  finalLine: { fontSize: 8, marginBottom: 6 },
  signatureLine: {
    borderBottomWidth: 1, borderBottomColor: C.black,
    width: 180, marginTop: 8, marginBottom: 4,
  },
  pageFooter: {
    position: 'absolute', bottom: 16, left: 36, right: 36,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  footerRegNo: { fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 1 },
  footerPageNo: { fontSize: 7, color: C.gray },
  scalesTitle: {
    fontSize: 10, fontFamily: 'Helvetica-Bold', textTransform: 'uppercase',
    textAlign: 'center', marginBottom: 8,
  },
  scaleGroupTitle: {
    fontSize: 8, fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase', marginTop: 8, marginBottom: 4,
  },
  scaleRow: {
    flexDirection: 'row', paddingVertical: 2,
    borderBottomWidth: 0.5, borderBottomColor: '#DDDDDD',
  },
  scaleCell: { flex: 1, fontSize: 7 },
  glossaryRow: { flexDirection: 'row', marginBottom: 3 },
  glossaryKey: { width: 60, fontSize: 7, fontFamily: 'Helvetica-Bold' },
  glossaryVal: { flex: 1, fontSize: 7 },
  authenticityNote: {
    fontSize: 7, color: C.gray, textAlign: 'center',
    marginTop: 16, fontFamily: 'Helvetica-Oblique',
  },
});

// ── Helpers ───────────────────────────────────────────────────────────────────
const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR', 2: 'SECOND YEAR', 3: 'THIRD YEAR', 4: 'FOURTH YEAR',
};

const DEFAULT_INSTITUTION: InstitutionSettings = {
  name: 'NURSING TRAINING COLLEGE',
  address: 'Bolgatanga',
  contact: '+233382097440',
  website: 'ntcbolga.edu.gh',
  email: 'info@ntcbolga.edu.gh',
  headOfInstitution: 'MRS. WINIFRED PORSAA WONDONG',
};

function getSemExamLabel(semesterLabel: string, semesterType: string): string {
  if (semesterType === 'RESIT') return 'RESIT EXAMINATION';
  if (semesterLabel.toUpperCase().includes('FIRST')) return 'FIRST SEMESTER EXAMINATION';
  if (semesterLabel.toUpperCase().includes('SECOND')) return 'SECOND SEMESTER EXAMINATION';
  return `${semesterLabel} EXAMINATION`;
}

function classify(cgpa: number): string {
  if (cgpa >= 3.6) return 'DISTINCTION';
  if (cgpa >= 1.5) return 'PASS';
  return 'FAIL';
}

function fmt(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'long', year: 'numeric',
    });
  } catch {
    return iso;
  }
}

// ── Sub-components ────────────────────────────────────────────────────────────

const PageHeader: React.FC<{ logoSrc: string; institution: InstitutionSettings }> = ({
  logoSrc,
  institution,
}) => (
  <View style={styles.headerRow}>
    <View style={styles.logoBox}>
      <Text style={styles.logoPlaceholder}>{'✦\nNTC\nBGR'}</Text>
    </View>
    <View style={styles.headerCenter}>
      <Text style={styles.collegeName}>{institution.name}</Text>
      <Text style={styles.contactLine}>{institution.address}  Tel: {institution.contact}</Text>
      <Text style={styles.contactLine}>Web: {institution.website}   E-mail: {institution.email}</Text>
      <Text style={styles.transcriptTitle}>Transcript of Academic Record</Text>
      <Text style={styles.separatorLine}>* * * * * * * * * * * * * * * * * * * * * * * * *</Text>
    </View>
    <View style={styles.logoBox}>
      <Image src={logoSrc} style={styles.logoImage} />
    </View>
  </View>
);

const ResultRow: React.FC<{ result: TranscriptResult; odd: boolean }> = ({ result, odd }) => {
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

const SemesterBlock: React.FC<{ semester: TranscriptSemester }> = ({ semester }) => (
  <View>
    <View style={styles.semHeaderRow}>
      <Text style={styles.semHeaderText}>
        {getSemExamLabel(semester.semesterLabel, semester.semesterType)}
      </Text>
      <Text style={styles.semCC}>CC: {semester.cumulativeCreditCount}</Text>
    </View>
    <View style={styles.tableHeaderRow}>
      <Text style={[styles.colCode,   styles.thText]}>Course Code</Text>
      <Text style={[styles.colTitle,  styles.thText]}>Course Title</Text>
      <Text style={[styles.colGrade,  styles.thText]}>Grade</Text>
      <Text style={[styles.colCredit, styles.thText]}>Credit</Text>
      <Text style={[styles.colGP,     styles.thText]}>Grade Point</Text>
    </View>
    {semester.results.map((r, i) => (
      <ResultRow key={r.resultId} result={r} odd={i % 2 === 1} />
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
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.footerLabel}>CC:</Text>
        <Text style={styles.footerValue}>{semester.cumulativeCreditCount}</Text>
      </View>
    </View>
    <View style={styles.dashed} />
  </View>
);

const GradingScalesPage: React.FC<{ transcript: TranscriptResponse }> = ({ transcript }) => {
  const scalesByType: Record<string, GradeScaleRow[]> = {};
  for (const row of transcript.gradingScales) {
    if (!scalesByType[row.gradingType]) scalesByType[row.gradingType] = [];
    scalesByType[row.gradingType].push(row);
  }
  return (
    <View>
      <Text style={styles.scalesTitle}>Grading System</Text>
      {Object.entries(scalesByType).map(([type, rows]) => (
        <View key={type}>
          <Text style={styles.scaleGroupTitle}>{type.replace(/_/g, ' ')}</Text>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.scaleCell, styles.thText]}>Min</Text>
            <Text style={[styles.scaleCell, styles.thText]}>Max</Text>
            <Text style={[styles.scaleCell, styles.thText]}>Grade</Text>
            <Text style={[styles.scaleCell, styles.thText]}>G.P.</Text>
          </View>
          {rows.map((r, i) => (
            <View key={i} style={styles.scaleRow}>
              <Text style={styles.scaleCell}>{r.minScore}</Text>
              <Text style={styles.scaleCell}>{r.maxScore}</Text>
              <Text style={[styles.scaleCell, { fontFamily: 'Helvetica-Bold' }]}>{r.gradeLetter}</Text>
              <Text style={styles.scaleCell}>{Number(r.gradePoint).toFixed(1)}</Text>
            </View>
          ))}
        </View>
      ))}
      <Text style={styles.scaleGroupTitle}>GPA Award Classification</Text>
      {[
        ['3.60 – 4.00', 'DISTINCTION'],
        ['1.50 – 3.59', 'PASS'],
        ['Below 1.50',  'FAIL'],
      ].map(([range, award]) => (
        <View key={award} style={styles.scaleRow}>
          <Text style={styles.scaleCell}>{range}</Text>
          <Text style={[styles.scaleCell, { fontFamily: 'Helvetica-Bold' }]}>{award}</Text>
        </View>
      ))}
      <Text style={[styles.scaleGroupTitle, { marginTop: 12 }]}>Glossary</Text>
      {Object.entries(transcript.glossary).map(([k, v]) => (
        <View key={k} style={styles.glossaryRow}>
          <Text style={styles.glossaryKey}>{k}:</Text>
          <Text style={styles.glossaryVal}>{v}</Text>
        </View>
      ))}
      <Text style={styles.authenticityNote}>
        NOTE: The Authenticity of this transcript may be checked from the Academic office,
        Nursing Training College, Bolgatanga.
      </Text>
    </View>
  );
};

// ── Main Component ────────────────────────────────────────────────────────────

interface OfficialTranscriptPDFProps {
  transcript: TranscriptResponse;
}

export const OfficialTranscriptPDF: React.FC<OfficialTranscriptPDFProps> = ({ transcript }) => {
  const logoSrc =
    typeof window !== 'undefined'
      ? `${window.location.origin}/logo.jpeg`
      : '/logo.jpeg';
  const institution = transcript.institution ?? DEFAULT_INSTITUTION;

  const pageFooter = (
    <View style={styles.pageFooter} fixed>
      <Text style={styles.footerRegNo}>{`*${transcript.studentId}*`}</Text>
      <Text
        style={styles.footerPageNo}
        render={({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
          `Page ${pageNumber} of ${totalPages}`
        }
      />
    </View>
  );

  return (
    <Document title={`Transcript — ${transcript.studentName}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.watermark}>NURSING TRAINING COLLEGE</Text>
        <PageHeader logoSrc={logoSrc} institution={institution} />

        {/* Student info block */}
        <View style={styles.infoBox}>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Name</Text>
            <Text style={styles.infoValue}>{transcript.studentName}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Programme</Text>
            <Text style={styles.infoValue}>{transcript.programme}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Final CGPA</Text>
            <Text style={styles.infoValue}>{Number(transcript.finalCgpa).toFixed(2)}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Class</Text>
            <Text style={styles.infoValue}>{classify(Number(transcript.finalCgpa))}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Period of Training</Text>
            <Text style={styles.infoValue}>{transcript.periodOfTraining ?? '—'}</Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Registration No.</Text>
            <Text style={styles.infoValue}>{transcript.studentId}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Date of Birth</Text>
            <Text style={styles.infoValue}>{fmt(transcript.dateOfBirth ?? null)}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Gender</Text>
            <Text style={styles.infoValue}>{transcript.gender ?? '—'}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Date of Award</Text>
            <Text style={styles.infoValue}>{fmt(transcript.dateOfAward ?? null)}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Date Printed</Text>
            <Text style={styles.infoValue}>{fmt(transcript.generatedAt)}</Text>
          </View>
        </View>

        {/* Academic history */}
        {transcript.years.map((year: TranscriptYear) => (
          <View key={`${year.programmeYear}-${year.academicSessionLabel}`} wrap={false}>
            <Text style={styles.yearHeading}>
              {YEAR_LABELS[year.programmeYear] ?? `YEAR ${year.programmeYear}`} — {year.academicSessionLabel}
            </Text>
            {year.semesters.map((sem: TranscriptSemester) => (
              <SemesterBlock
                key={`${sem.semesterLabel}-${sem.semesterType}`}
                semester={sem}
              />
            ))}
          </View>
        ))}

        {/* Final block */}
        <View style={styles.finalBlock}>
          <Text style={styles.finalLine}>FCGPA: {Number(transcript.finalCgpa).toFixed(2)}</Text>
          <Text style={styles.finalLine}>Class: {classify(Number(transcript.finalCgpa))}</Text>
          <Text style={[styles.finalLine, { marginTop: 10 }]}>
            NAME OF HEAD OF INSTITUTION: {institution.headOfInstitution}
          </Text>
          <View style={styles.signatureLine} />
          <Text style={styles.finalLine}>SIGNATURE: _______________________________</Text>
          <View style={styles.signatureLine} />
          <Text style={styles.finalLine}>DATE: _______________________________</Text>
        </View>

        {pageFooter}
      </Page>

      {/* Grading scales page */}
      <Page size="A4" style={styles.page}>
        <Text style={styles.watermark}>NURSING TRAINING COLLEGE</Text>
        <PageHeader logoSrc={logoSrc} institution={institution} />
        <GradingScalesPage transcript={transcript} />
        {pageFooter}
      </Page>
    </Document>
  );
};

export default OfficialTranscriptPDF;
