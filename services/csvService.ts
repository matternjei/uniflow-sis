
import { AcademicResult, ResultStatus, Student } from "../types";

export interface ParseResult {
  data: AcademicResult[];
  errors: string[];
  meta: {
    matchCount: number;
  };
}

export interface ScoreConfig {
  quizMax: number;
  midsemMax: number;
  examMax: number;
}

/**
 * SECURITY HASH GENERATION
 * Generates a SHA-256 hex digest for the specific course instance.
 * Replaces btoa() (base64, trivially reversible) with the Web Crypto API
 * (SHA-256, cryptographically one-way). The function is async because
 * crypto.subtle.digest() is Promise-based.
 */
export const generateSecurityHash = async (courseId: string, academicYear: string): Promise<string> => {
  if (!courseId || !academicYear) return "INVALID_HASH_CONTEXT";
  // Salt with year and course context
  const rawString = `UNIFLOW_V2_SECURE_${courseId}_${academicYear}`;
  try {
    const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawString));
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex.slice(0, 16);
  } catch (e) {
    return "HASH_ERROR";
  }
};

/**
 * TEMPLATE GENERATOR
 * Row 1: Course Code
 * Row 2: Security Hash (Salted with Year)
 * Row 3: Course Title
 * Row 4: Target Academic Year (CRITICAL VALIDATION ROW)
 * Row 5: Empty
 * Row 6: Headers
 */
export const generateSignedTemplate = async (
  course: { id: string; code: string; title: string },
  academicYear: string,
  config: ScoreConfig,
  students: Student[],
  isTutor: boolean,
  isSingleScore = false,
  singleScoreLabel = 'Score / 100'
): Promise<void> => {
  const securityKey = await generateSecurityHash(course.id, academicYear);

  const metaBlock = [
    `Course Code: ${course.code}`,
    `Security Key: ${securityKey}`,
    `Course Title: ${course.title.replace(/,/g, '')}`,
    `Academic Year: ${academicYear}`,
    `` 
  ].join('\n');

  const headerCols = isSingleScore
    ? [
        'Index Number',
        'Student Name',
        `${singleScoreLabel} (max 100)`,
      ]
    : [
        'Index Number',
        'Student Name',
        `Quiz Score (max ${config.quizMax})`,
        `Mid-Semester Score (max ${config.midsemMax})`
      ];

  // Logic: Only add Exam column if user is HOD/Admin. Tutors cannot access this.
  if (!isTutor && !isSingleScore) {
      headerCols.push(`Exam Raw Score (max ${config.examMax || 100})`);
  }

  const headerRow = headerCols.join(',');
  const dataRows = students.map(s => {
    const safeName = `"${s.name.replace(/"/g, '""')}"`;
    return isSingleScore
      ? `\n${s.studentId || s.id},${safeName},`
      : isTutor
      ? `\n${s.studentId || s.id},${safeName},,`
      : `\n${s.studentId || s.id},${safeName},,,`;
  }).join('');

  const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(metaBlock + '\n' + headerRow + dataRows);
  const link = document.createElement("a");
  link.setAttribute("href", csvContent);
  link.setAttribute("download", `SECURE_ENTRY_${course.code}_${academicYear.replace(/[\/\s\-]/g, '_')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

/**
 * STRICT PARSER & VALIDATOR
 * Performs validation of the 5-row header before processing data.
 * Rejects files if Row 4 (Academic Year) does not match system context.
 */
export const parseSecureCSV = async (
  rawText: string,
  context: {
    courseId: string;
    courseCode: string;
    academicYear: string;
    config: ScoreConfig;
    validStudentIds: Set<string>;
    existingResults: AcademicResult[];
    isTutor: boolean;
    isSingleScore?: boolean;
    singleScoreLabel?: string;
  }
): Promise<ParseResult> => {
  const errors: string[] = [];
  const results: AcademicResult[] = [];
  let matchCount = 0;

  let cleanText = rawText;
  if (cleanText.charCodeAt(0) === 0xFEFF) cleanText = cleanText.slice(1);
  const lines = cleanText.split(/\r\n|\n|\r/);

  if (lines.length < 6) {
    return { data: [], errors: ["Invalid Format: Security block missing."], meta: { matchCount: 0 } };
  }

  const extractVal = (line: string) => line.split(':').slice(1).join(':').trim();

  // 1. SECURITY KEY VALIDATION (Row 2)
  const fileKey = extractVal(lines[1]);
  const expectedKey = await generateSecurityHash(context.courseId, context.academicYear);
  if (fileKey !== expectedKey) {
    return { 
      data: [], 
      errors: [
        "SECURITY TAMPER ALERT: File Security Key mismatch.",
        `The provided file was generated for a different course instance or version.`,
        `Security Signature Ref: ${fileKey || 'NULL'}`
      ], 
      meta: { matchCount: 0 } 
    };
  }

  // 2. STRICT ACADEMIC YEAR VALIDATION (Row 4)
  const fileYear = extractVal(lines[3]);
  if (fileYear !== context.academicYear) {
    return { 
      data: [], 
      errors: [
        `SESSION MISMATCH: You are attempting to upload results for '${fileYear}'.`,
        `Context Error: The system is currently locked to session '${context.academicYear}' for this upload action.`,
        "Cross-year result backfilling is blocked for data integrity."
      ], 
      meta: { matchCount: 0 } 
    };
  }

  // 3. DATA PARSING (Start Index 6)
  const dataLines = lines.slice(6);
  const parseLine = (text: string) => {
    const regex = /(?:^|,)(\s*"(?:[^"]|"")*"\s*|[^,]*)/g;
    const matches = [];
    let match;
    while ((match = regex.exec(text)) !== null) {
        let val = match[1] || '';
        if (val.startsWith(',')) val = val.substring(1);
        val = val.trim().replace(/^"|"$/g, '').replace(/""/g, '"');
        matches.push(val);
    }
    return matches.filter(m => m !== undefined);
  };

  dataLines.forEach((line, index) => {
    if (!line.trim()) return;
    const parts = parseLine(line);
    const rowIndex = index + 7;
    if (parts.length < 2) return;

    const studentId = parts[0].trim();
    const studentName = parts[1].trim();

    // Mapping to valid enrollment
    if (!Array.from(context.validStudentIds).map(id => id.toLowerCase()).includes(studentId.toLowerCase())) {
        errors.push(`Row ${rowIndex}: Student '${studentId}' is not registered for this specific session.`);
        return;
    }

    const parseScore = (val: string) => val && val.trim() !== '' ? parseFloat(val) : 0;
    if (context.isSingleScore) {
        const rawScore = parseScore(parts[2]);
        if (isNaN(rawScore)) {
            errors.push(`Row ${rowIndex} (${studentName}): Non-numeric ${context.singleScoreLabel || 'Score / 100'} detected.`);
            return;
        }
        if (rawScore > 100) {
            errors.push(`Row ${rowIndex}: ${studentId} / ${studentName} ${context.singleScoreLabel || 'Score / 100'} ${rawScore} exceeds allowed maximum 100.`);
            return;
        }
        const existing = context.existingResults.find(r => r.studentId.toLowerCase() === studentId.toLowerCase());
        results.push({
            id: existing ? existing.id : `${studentId}_${context.courseCode}_${context.academicYear.replace(/[\/\s]/g, '_')}`,
            studentName,
            studentId,
            courseCode: context.courseCode,
            quizScore: undefined,
            midsemScore: undefined,
            examScore: rawScore,
            score: rawScore,
            grade: existing?.grade || 'E',
            status: existing?.status === ResultStatus.PUBLISHED || existing?.status === ResultStatus.APPROVED ? existing.status : ResultStatus.DRAFT,
            isCAPublished: existing?.isCAPublished || false
        });
        matchCount++;
        return;
    }
    const quiz = parseScore(parts[2]);
    const midsem = parseScore(parts[3]);
    
    // Ownership Rule: Only HOD can process Column 5 (Exam Score)
    let exam = 0;
    if (!context.isTutor && parts[4]) {
        exam = parseScore(parts[4]);
    } else if (context.isTutor && parts[4]) {
        errors.push(`Row ${rowIndex}: Tutors are restricted from uploading end-of-semester examination scores.`);
        return;
    }

    if (isNaN(quiz) || isNaN(midsem) || isNaN(exam)) {
        errors.push(`Row ${rowIndex} (${studentName}): Non-numeric score detected.`);
        return;
    }

    if (quiz > context.config.quizMax) {
        errors.push(`Row ${rowIndex}: ${studentId} / ${studentName} Quiz Score ${quiz} exceeds configured maximum ${context.config.quizMax}.`);
        return;
    }
    if (midsem > context.config.midsemMax) {
        errors.push(`Row ${rowIndex}: ${studentId} / ${studentName} Mid-Semester Score ${midsem} exceeds configured maximum ${context.config.midsemMax}.`);
        return;
    }
    if (!context.isTutor && exam > (context.config.examMax || 100)) {
        errors.push(`Row ${rowIndex}: ${studentId} / ${studentName} Exam Raw Score ${exam} exceeds allowed maximum ${context.config.examMax || 100}.`);
        return;
    }

    const qW = (quiz / context.config.quizMax) * 15;
    const mW = (midsem / context.config.midsemMax) * 25;
    const eW = (exam / context.config.examMax) * 60;
    const total = Math.round(qW + mW + eW);

    if (errors.length === 0) {
        matchCount++;
        let grade = 'F';
        if (total >= 80) grade = 'A';
        else if (total >= 75) grade = 'B+';
        else if (total >= 70) grade = 'B';
        else if (total >= 65) grade = 'C+';
        else if (total >= 60) grade = 'C';
        else if (total >= 55) grade = 'D+';
        else if (total >= 50) grade = 'D';
        else if (total >= 0) grade = 'E';

        const existing = context.existingResults.find(r => r.studentId.toLowerCase() === studentId.toLowerCase());
        
        // Final Document Mapping: Ensures results are instance-bound
        results.push({
            id: existing ? existing.id : `${studentId}_${context.courseCode}_${context.academicYear.replace(/[\/\s]/g, '_')}`,
            studentName: studentName,
            studentId: studentId,
            courseCode: context.courseCode,
            quizScore: quiz,
            midsemScore: midsem,
            examScore: context.isTutor ? existing?.examScore : exam, // Tutors preserve existing exam score; undefined if none yet
            score: total,
            grade: grade,
            status: existing?.status === ResultStatus.PUBLISHED || existing?.status === ResultStatus.APPROVED ? existing.status : ResultStatus.DRAFT,
            isCAPublished: existing?.isCAPublished || false
        });
    }
  });

  return { data: results, errors, meta: { matchCount } };
};
