import { defaultInstitution } from '../../services/schoolBranding';
import React from 'react';
import {
  Document,
  Page,
  View,
  Text,
  Image,
  StyleSheet,
  Font,
} from '@react-pdf/renderer';
import type {
  InstitutionSettings,
  TranscriptResponse,
  TranscriptResult,
  TranscriptSemester,
  TranscriptYear,
} from '../../types';

Font.registerHyphenationCallback((word) => [word]);

const BLUE = '#0000EE';
const GREEN = '#008000';

const YEAR_LABELS: Record<number, string> = {
  1: 'FIRST YEAR',
  2: 'SECOND YEAR',
  3: 'THIRD YEAR',
  4: 'FOURTH YEAR',
  5: 'FIFTH YEAR',
};

const DEFAULT_INSTITUTION = defaultInstitution;

const styles = StyleSheet.create({
  page: {
    backgroundColor: '#FFFFFF',
    color: '#000000',
    fontFamily: 'Courier',
    fontSize: 9.4,
    lineHeight: 1.16,
    paddingTop: 137,
    paddingRight: 31,
    paddingBottom: 52,
    paddingLeft: 31,
  },
  fixedHeader: {
    position: 'absolute',
    top: 14,
    left: 31,
    right: 31,
    height: 120,
  },
  headerImages: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  ghanaCoat: {
    width: 84,
    height: 94,
    objectFit: 'contain',
  },
  collegeCrest: {
    width: 88,
    height: 88,
    objectFit: 'contain',
  },
  headerCenter: {
    paddingTop: 20,
    alignItems: 'center',
  },
  collegeName: {
    color: BLUE,
    fontFamily: 'Helvetica',
    fontSize: 18,
    lineHeight: 1,
    textAlign: 'center',
  },
  contactLine: {
    color: BLUE,
    fontFamily: 'Helvetica',
    fontSize: 10.4,
    lineHeight: 1.15,
    marginTop: 8,
    textAlign: 'center',
  },
  webLine: {
    color: BLUE,
    fontFamily: 'Times-Bold',
    fontSize: 11.4,
    lineHeight: 1,
    marginTop: 7,
    textAlign: 'center',
  },
  title: {
    color: '#000000',
    fontFamily: 'Helvetica-Bold',
    fontSize: 15.3,
    lineHeight: 1,
    marginTop: 15,
    textAlign: 'center',
  },
  starLine: {
    position: 'absolute',
    top: 113,
    left: 12,
    right: 12,
    color: GREEN,
    fontFamily: 'Courier-Bold',
    fontSize: 11.2,
    lineHeight: 1,
    textAlign: 'center',
  },
  watermark: {
    position: 'absolute',
    top: 184,
    left: 96,
    width: 420,
    height: 420,
    objectFit: 'contain',
    opacity: 0.08,
  },
  footer: {
    position: 'absolute',
    left: 31,
    right: 31,
    bottom: 20,
    height: 50,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  barcodeBlock: {
    width: 142,
    alignItems: 'center',
  },
  barcodeBars: {
    height: 25,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  barcodeText: {
    fontFamily: 'Courier',
    fontSize: 9.6,
    marginTop: 10,
  },
  pageNumber: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 8.7,
    marginBottom: 5,
  },
  bio: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 29,
  },
  bioLeft: {
    width: 360,
  },
  bioRight: {
    width: 215,
  },
  bioRow: {
    flexDirection: 'row',
    minHeight: 15.2,
    marginBottom: 4.5,
  },
  bioLabel: {
    color: BLUE,
    fontFamily: 'Courier-Bold',
    fontSize: 9.8,
    width: 118,
  },
  bioValue: {
    fontFamily: 'Courier-Bold',
    fontSize: 9.8,
    flex: 1,
  },
  bioRightLabel: {
    color: BLUE,
    fontFamily: 'Courier-Bold',
    fontSize: 9.8,
    width: 122,
  },
  classLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  classLabel: {
    color: BLUE,
    fontFamily: 'Courier-Bold',
    fontSize: 9.8,
    marginLeft: 52,
    marginRight: 4,
  },
  yearTitle: {
    fontFamily: 'Courier-Bold',
    fontSize: 12.2,
    lineHeight: 1,
    marginBottom: 18,
    textAlign: 'center',
  },
  semester: {
    marginBottom: 7,
  },
  semesterHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 8,
  },
  semesterTitle: {
    width: 235,
    fontFamily: 'Courier-Bold',
    fontSize: 11.8,
    lineHeight: 1,
  },
  semesterCc: {
    fontFamily: 'Courier-Bold',
    fontSize: 11.8,
    lineHeight: 1,
    marginLeft: 26,
  },
  tableHeader: {
    flexDirection: 'row',
    marginBottom: 5,
  },
  th: {
    fontFamily: 'Courier-Bold',
    fontSize: 10.6,
    textDecoration: 'underline',
  },
  resultRow: {
    flexDirection: 'row',
    minHeight: 13.2,
    marginBottom: 0.8,
  },
  colCode: {
    width: 88,
  },
  colTitle: {
    width: 284,
  },
  colGrade: {
    width: 50,
  },
  colCredit: {
    width: 55,
  },
  colPoint: {
    width: 79,
  },
  courseCode: {
    fontFamily: 'Courier',
    fontSize: 8.9,
  },
  courseTitle: {
    fontFamily: 'Courier',
    fontSize: 8.3,
  },
  resultCell: {
    fontFamily: 'Courier',
    fontSize: 8.9,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 2,
    marginBottom: 4,
  },
  summaryGpa: {
    width: 88,
    fontFamily: 'Courier-Bold',
    fontSize: 12.2,
  },
  summaryCgpa: {
    width: 318,
    fontFamily: 'Courier-Bold',
    fontSize: 12.2,
  },
  summaryCredits: {
    width: 58,
    fontFamily: 'Courier-Bold',
    fontSize: 12.2,
  },
  dashLine: {
    fontFamily: 'Courier-Bold',
    fontSize: 9.6,
    lineHeight: 1,
    marginTop: 1,
    marginBottom: 9,
  },
  finalBlock: {
    marginTop: 8,
    paddingLeft: 148,
  },
  finalLine: {
    fontFamily: 'Courier-Bold',
    fontSize: 11.2,
    marginBottom: 9,
  },
  headLine: {
    flexDirection: 'row',
    marginTop: 8,
    marginLeft: -119,
    marginBottom: 12,
  },
  headLabel: {
    width: 245,
    fontFamily: 'Courier-Bold',
    fontSize: 10.6,
  },
  headValue: {
    fontFamily: 'Courier-Bold',
    fontSize: 10.6,
    flex: 1,
  },
  signatureLine: {
    fontFamily: 'Courier-Bold',
    fontSize: 10.6,
    marginLeft: -119,
    marginBottom: 12,
  },
  gradingPageText: {
    fontFamily: 'Courier',
    fontSize: 10.2,
    lineHeight: 1.18,
  },
  gradingTitle: {
    fontFamily: 'Courier',
    fontSize: 10.2,
    marginBottom: 9,
  },
  gradingColumns: {
    fontFamily: 'Courier',
    fontSize: 10.2,
    marginBottom: 2,
  },
  gradingDash: {
    fontFamily: 'Courier',
    fontSize: 10.2,
    marginBottom: 6,
  },
  gradingSection: {
    fontFamily: 'Courier',
    fontSize: 10.2,
    marginTop: 14,
    marginBottom: 3,
  },
});

function assetUrl(fileName: string): string {
  if (typeof window === 'undefined') return `/${fileName}`;
  return `${window.location.origin}/${fileName}`;
}

function normalizeInstitution(institution?: InstitutionSettings): InstitutionSettings {
  const merged = { ...DEFAULT_INSTITUTION, ...(institution ?? {}) };
  return {
    ...merged,
    name: (merged.name || DEFAULT_INSTITUTION.name).toUpperCase(),
    address: merged.address || DEFAULT_INSTITUTION.address,
    contact: merged.contact || DEFAULT_INSTITUTION.contact,
    website: merged.website || DEFAULT_INSTITUTION.website,
    email: merged.email || DEFAULT_INSTITUTION.email,
    headOfInstitution: merged.headOfInstitution || DEFAULT_INSTITUTION.headOfInstitution,
  };
}

function semExamLabel(semesterLabel: string, semesterType: string): string {
  if (semesterType === 'RESIT') return 'RESIT EXAMINATION';
  const label = semesterLabel.toUpperCase();
  if (label.includes('FIRST')) return 'FIRST SEMESTER EXAMINATION';
  if (label.includes('SECOND')) return 'SECOND SEMESTER EXAMINATION';
  return `${label} EXAMINATION`;
}

function classify(cgpa: number): string {
  if (cgpa >= 3.6) return 'DISTINCTION';
  if (cgpa >= 1.5) return 'PASS';
  return 'FAIL';
}

function fixed(value: number | string | null | undefined, places = 2): string {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toFixed(places) : '';
}

function compactYear(value?: string | null): string {
  if (!value) return '';
  const match = String(value).match(/\b(19|20)\d{2}\b/);
  return match ? match[0] : String(value);
}

function formatShortDate(value?: string | null): string {
  if (!value) return '';
  const text = String(value);
  if (/^\d+(\.\d+)?$/.test(text)) return text;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function displayPeriod(transcript: TranscriptResponse): string {
  if (transcript.periodOfTraining) return transcript.periodOfTraining.replace(/\s+-\s+/g, '-');
  const first = transcript.years[0]?.academicSessionLabel;
  const last = transcript.years[transcript.years.length - 1]?.academicSessionLabel;
  if (!first && !last) return '';
  if (first === last || !last) return compactYear(first);
  return `${compactYear(first)}-${compactYear(last)}`;
}

function yearLabel(year: TranscriptYear): string {
  return YEAR_LABELS[year.programmeYear] ?? `YEAR ${year.programmeYear}`;
}

function barcodePattern(value: string): number[] {
  const source = `*${value}*`;
  const widths: number[] = [];
  for (const char of source) {
    const code = char.charCodeAt(0);
    for (let bit = 0; bit < 6; bit += 1) {
      widths.push(((code >> bit) & 1) ? 2.2 : 0.9);
      widths.push(0.9);
    }
  }
  return widths.slice(0, 86);
}

const FixedChrome: React.FC<{
  institution: InstitutionSettings;
  studentId: string;
}> = ({ institution, studentId }) => {
  const logoSrc = assetUrl('logo.jpeg');
  return (
    <>
      <Image src={logoSrc} fixed style={styles.watermark} />
      <View fixed style={styles.fixedHeader}>
        <View style={styles.headerImages}>
          <Image src={assetUrl('ghana-coat.png')} style={styles.ghanaCoat} />
          <Image src={assetUrl('transcript-logo-box.png')} style={styles.collegeCrest} />
        </View>
        <View style={styles.headerCenter}>
          <Text style={styles.collegeName}>{institution.name}</Text>
          <Text style={styles.contactLine}>{institution.address} Tel:{institution.contact}</Text>
          <Text style={styles.webLine}>
            Web :{institution.website}    E-mail:{institution.email}
          </Text>
          <Text style={styles.title}>TRANSCRIPT OF ACADEMIC RECORD</Text>
        </View>
        <Text style={styles.starLine}>
          **********************************************************************************************
        </Text>
      </View>
      <View fixed style={styles.footer}>
        <View style={styles.barcodeBlock}>
          <View style={styles.barcodeBars}>
            {barcodePattern(studentId).map((width, index) => (
              <View
                key={`${width}-${index}`}
                style={{
                  width,
                  height: 25,
                  backgroundColor: index % 2 === 0 ? '#000000' : '#FFFFFF',
                }}
              />
            ))}
          </View>
          <Text style={styles.barcodeText}>{`*${studentId}*`}</Text>
        </View>
        <Text
          style={styles.pageNumber}
          render={({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
            `Page ${pageNumber} of ${totalPages}`
          }
        />
      </View>
    </>
  );
};

const BioRow: React.FC<{
  label: string;
  value?: React.ReactNode;
  right?: boolean;
}> = ({ label, value, right = false }) => (
  <View style={styles.bioRow}>
    <Text style={right ? styles.bioRightLabel : styles.bioLabel}>{label}:</Text>
    <Text style={styles.bioValue}>{value ?? ''}</Text>
  </View>
);

const StudentBio: React.FC<{
  transcript: TranscriptResponse;
  institution: InstitutionSettings;
}> = ({ transcript }) => {
  const studentClass = classify(Number(transcript.finalCgpa));
  return (
    <View style={styles.bio}>
      <View style={styles.bioLeft}>
        <BioRow label="Name" value={transcript.studentName?.toUpperCase()} />
        <BioRow label="Programme" value={transcript.programme?.toUpperCase()} />
        <View style={[styles.bioRow, { marginTop: 19 }]}>
          <Text style={styles.bioLabel}>Final CGPA:</Text>
          <View style={styles.classLine}>
            <Text style={styles.bioValue}>{fixed(transcript.finalCgpa)}</Text>
            <Text style={styles.classLabel}>Class: </Text>
            <Text style={styles.bioValue}>{studentClass}</Text>
          </View>
        </View>
        <BioRow label="Period of Training" value={displayPeriod(transcript)} />
      </View>
      <View style={styles.bioRight}>
        <BioRow label="Registration No" value={transcript.studentId} right />
        <BioRow label="Date of Birth" value={formatShortDate(transcript.dateOfBirth)} right />
        <BioRow label="Gender" value={(transcript.gender || '').toUpperCase()} right />
        <BioRow label="Date of Award" value={formatShortDate(transcript.dateOfAward)} right />
        <BioRow label="Date Printed" value={formatShortDate(transcript.generatedAt)} right />
      </View>
    </View>
  );
};

const ResultRow: React.FC<{ result: TranscriptResult }> = ({ result }) => {
  const code = result.attemptNumber > 1 ? `*${result.courseCode}` : result.courseCode;
  return (
    <View style={styles.resultRow}>
      <Text style={[styles.colCode, styles.courseCode]}>{code}</Text>
      <Text style={[styles.colTitle, styles.courseTitle]}>{result.courseTitle?.toUpperCase()}</Text>
      <Text style={[styles.colGrade, styles.resultCell]}>{result.gradeLetter}</Text>
      <Text style={[styles.colCredit, styles.resultCell]}>{result.creditUnits}</Text>
      <Text style={[styles.colPoint, styles.resultCell]}>{fixed(result.gradePoint)}</Text>
    </View>
  );
};

const SemesterBlock: React.FC<{ semester: TranscriptSemester }> = ({ semester }) => (
  <View style={styles.semester}>
    <View style={styles.semesterHeader}>
      <Text style={styles.semesterTitle}>
        {semExamLabel(semester.semesterLabel, semester.semesterType)}
      </Text>
      <Text style={styles.semesterCc}>CC: {semester.semesterCreditCount}</Text>
    </View>
    <View style={styles.tableHeader}>
      <Text style={[styles.colCode, styles.th]}>COURSE CODE</Text>
      <Text style={[styles.colTitle, styles.th]}>COURSE TITLE</Text>
      <Text style={[styles.colGrade, styles.th]}>GRADE</Text>
      <Text style={[styles.colCredit, styles.th]}>CREDIT</Text>
      <Text style={[styles.colPoint, styles.th]}>GRADE POINT</Text>
    </View>
    {semester.results.map((result) => (
      <ResultRow key={result.resultId} result={result} />
    ))}
    <View style={styles.summary}>
      <Text style={styles.summaryGpa}>GPA:{fixed(semester.semesterGpa)}</Text>
      <Text style={styles.summaryCgpa}>CGPA:{fixed(semester.cumulativeGpa)}</Text>
      <Text style={styles.summaryCredits}>{semester.cumulativeCreditCount}</Text>
    </View>
    <Text style={styles.dashLine}>
      --------------------------------------------------------------------------------------------------
    </Text>
  </View>
);

const TranscriptYears: React.FC<{ years: TranscriptYear[] }> = ({ years }) => (
  <>
    {years.map((year) => (
      <View key={`${year.programmeYear}-${year.academicSessionLabel}`}>
        <Text style={styles.yearTitle}>{yearLabel(year)}</Text>
        {year.semesters.map((semester) => (
          <SemesterBlock
            key={`${year.programmeYear}-${semester.sequence}-${semester.semesterType}`}
            semester={semester}
          />
        ))}
      </View>
    ))}
  </>
);

const FinalBlock: React.FC<{
  transcript: TranscriptResponse;
  institution: InstitutionSettings;
}> = ({ transcript, institution }) => (
  <View style={styles.finalBlock}>
    <Text style={styles.finalLine}>FCGPA:{fixed(transcript.finalCgpa)}</Text>
    <Text style={styles.finalLine}>Class: {classify(Number(transcript.finalCgpa))}</Text>
    <View style={styles.headLine}>
      <Text style={styles.headLabel}>NAME OF HEAD OF INSTITUTION:</Text>
      <Text style={styles.headValue}>{institution.headOfInstitution}</Text>
    </View>
    <Text style={styles.signatureLine}>SIGNATURE:____________________</Text>
    <Text style={styles.signatureLine}>DATE:____________________</Text>
  </View>
);

const GradingPage: React.FC<{displayName?: string}> = ({displayName}) => (
  <View>
    <Text style={styles.gradingTitle}>Grading System</Text>
    <Text style={styles.gradingColumns}>MARK                 GRADE                GRADE POINT</Text>
    <Text style={styles.gradingDash}>------------------------------------------------------------</Text>
    <Text style={styles.gradingPageText}>80.00-100.00         A                    4</Text>
    <Text style={styles.gradingPageText}>75.00-79.99          B+                   3.5</Text>
    <Text style={styles.gradingPageText}>70.00-74.99          B                    3</Text>
    <Text style={styles.gradingPageText}>65.00-69.99          C+                   2.5</Text>
    <Text style={styles.gradingPageText}>60.00-64.99          C                    2</Text>
    <Text style={styles.gradingPageText}>55.00-59.99          D+                   1.5</Text>
    <Text style={styles.gradingPageText}>50.00-54.99          D                    1</Text>
    <Text style={styles.gradingPageText}>0.00-49.99           E                    0</Text>

    <Text style={styles.gradingSection}>Vacational practical grading System</Text>
    <Text style={styles.gradingPageText}>85-100               A                    4</Text>
    <Text style={styles.gradingPageText}>70-84.99             B                    3</Text>
    <Text style={styles.gradingPageText}>65-69.99             C                    2</Text>
    <Text style={styles.gradingPageText}>0-64.99              D                    1</Text>

    <Text style={styles.gradingSection}>Patient family care grading System</Text>
    <Text style={styles.gradingPageText}>90-100               A                    4</Text>
    <Text style={styles.gradingPageText}>75-89.99             B                    3</Text>
    <Text style={styles.gradingPageText}>65-74.99             C                    2</Text>
    <Text style={styles.gradingPageText}>0-64.99              D                    1</Text>

    <Text style={styles.gradingSection}>GRADE POINT AVERAGE                         AWARD</Text>
    <Text style={styles.gradingPageText}>3.60-4.00                                DISTINCTION</Text>
    <Text style={styles.gradingPageText}>1.50-3.59                                PASS</Text>

    <Text style={styles.gradingSection}>GLOSSARY</Text>
    <Text style={styles.gradingPageText}>*       FAIL AND RETAKEN</Text>
    <Text style={styles.gradingPageText}>CC      CUMMULATIVE CREDIT</Text>
    <Text style={styles.gradingPageText}>GPA     GRADE POINT AVERAGE</Text>
    <Text style={styles.gradingPageText}>CGPA    COMULATIVE GRADE POINT AVERAGE</Text>
    <Text style={styles.gradingPageText}>FCGP    FINAL COMULATIVE GRADE POINT AVERAGE</Text>

    <Text style={[styles.gradingPageText, { marginTop: 28 }]}>
      NOTE: The Authenticity of this transcript may be checked from the Academic office,
    </Text>
    <Text style={styles.gradingPageText}>{displayName}.</Text>
  </View>
);

interface OfficialTranscriptPDFProps {
  transcript: TranscriptResponse;
  institution?: InstitutionSettings;
}

export const OfficialTranscriptPDF: React.FC<OfficialTranscriptPDFProps> = ({ transcript, institution: branding = defaultInstitution }) => {
  const institution = normalizeInstitution(transcript.institution ?? branding);
  const title = `Transcript - ${transcript.studentName}`;

  return (
    <Document title={title}>
      <Page size="LETTER" style={styles.page}>
        <FixedChrome institution={institution} studentId={transcript.studentId} />
        <StudentBio transcript={transcript} institution={institution} />
        <TranscriptYears years={transcript.years} />
        <FinalBlock transcript={transcript} institution={institution} />
      </Page>
      <Page size="LETTER" style={styles.page}>
        <FixedChrome institution={institution} studentId={transcript.studentId} />
        <GradingPage displayName={branding.displayName} />
      </Page>
    </Document>
  );
};

export default OfficialTranscriptPDF;
