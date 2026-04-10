import React, { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, ResultStatus } from '../types';
import { Navigate } from 'react-router-dom';
import { bulkImportPastResults } from '../services/dataService';
import { useToast } from '../components/Toast';
import { PageHeader, Card, Badge, Button } from '../components/ui';
import { logAudit } from '../services/auditService';
import { AuditAction } from '../types';

interface ParsedRecord {
  studentId: string;
  studentName: string;
  courseCode: string;
  quizScore: number;
  midsemScore: number;
  examScore: number;
  totalScore: number;
  grade: string;
  academicYear: string;
  semester: string;
}

const GRADE_MAP: Record<string, [number, number]> = {
  'A+': [80, 100], 'A': [75, 79], 'B+': [70, 74], 'B': [65, 69],
  'B-': [60, 64], 'C+': [55, 59], 'C': [50, 54], 'D': [45, 49],
  'E': [40, 44], 'F': [0, 39],
};

function calculateGrade(score: number): string {
  for (const [grade, [min, max]] of Object.entries(GRADE_MAP)) {
    if (score >= min && score <= max) return grade;
  }
  return score >= 80 ? 'A+' : 'F';
}

const TEMPLATE_CSV = `Student ID,Student Name,Course Code,Quiz Score,Midsem Score,Exam Score,Total Score,Grade,Academic Year,Semester
NTCBGRGN250001,John Doe,HAP 111,12,20,45,77,A,2024/2025,1
NTCBGRGN250002,Jane Smith,HAP 111,10,18,35,63,B-,2024/2025,1`;

const PastRecordsImport: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [records, setRecords] = useState<ParsedRecord[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(false);
  const [importSummary, setImportSummary] = useState<{ created: number; students_created: number; errors: string[] } | null>(null);
  const [fileName, setFileName] = useState('');

  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const handleDownloadTemplate = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'past_records_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const parseCSV = (text: string) => {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) {
      setErrors(['CSV must have a header row and at least one data row.']);
      return;
    }

    const parsed: ParsedRecord[] = [];
    const errs: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 10) {
        errs.push(`Row ${i + 1}: Expected 10 columns, got ${cols.length}`);
        continue;
      }

      const [studentId, studentName, courseCode, quizStr, midsemStr, examStr, totalStr, grade, academicYear, semester] = cols;

      if (!studentId || !courseCode || !academicYear || !semester) {
        errs.push(`Row ${i + 1}: Missing required fields (studentId, courseCode, academicYear, semester)`);
        continue;
      }

      const quiz = parseFloat(quizStr) || 0;
      const midsem = parseFloat(midsemStr) || 0;
      const exam = parseFloat(examStr) || 0;
      const total = parseFloat(totalStr) || (quiz + midsem + exam);

      parsed.push({
        studentId: studentId.toUpperCase(),
        studentName: studentName || studentId,
        courseCode: courseCode.toUpperCase().replace(/\s+/g, ' '),
        quizScore: quiz,
        midsemScore: midsem,
        examScore: exam,
        totalScore: Math.min(total, 100),
        grade: grade || calculateGrade(total),
        academicYear,
        semester,
      });
    }

    setRecords(parsed);
    setErrors(errs);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setImported(false);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      parseCSV(text);
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (records.length === 0) return;
    setImporting(true);
    try {
      const result = await bulkImportPastResults(records.map(rec => ({
        studentId: rec.studentId,
        studentName: rec.studentName,
        courseCode: rec.courseCode,
        quizScore: rec.quizScore,
        midsemScore: rec.midsemScore,
        examScore: rec.examScore,
        totalScore: rec.totalScore,
        grade: rec.grade,
        academicYear: rec.academicYear,
        semester: rec.semester,
      })));

      await logAudit(
        user?.id || 'admin',
        AuditAction.RESULT_UPLOAD,
        'academic_results',
        'batch_import',
        undefined,
        undefined,
        `Imported ${result.created} historical records, ${result.students_created} students auto-created`
      );

      setImported(true);
      setImportSummary(result);
      const msg = result.students_created > 0
        ? `Imported ${result.created} records. ${result.students_created} new student profile(s) auto-created.`
        : `Successfully imported ${result.created} historical records.`;
      showToast(msg, 'success');
    } catch (e: any) {
      console.error('Import failed:', e);
      showToast(`Import failed: ${e.message}`, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleReset = () => {
    setRecords([]);
    setErrors([]);
    setImported(false);
    setImportSummary(null);
    setFileName('');
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Past Records Import"
        subtitle="Import historical academic results from CSV files. Admin only."
        icon="fa-solid fa-clock-rotate-left"
      />

      <Card padding="md">
        <div className="space-y-6">
          {/* Instructions */}
          <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800 rounded-xl p-4">
            <h3 className="text-sm font-bold text-blue-800 dark:text-blue-300 mb-2">
              <i className="fa-solid fa-circle-info mr-2"></i>How to Import Past Records
            </h3>
            <ol className="text-xs text-blue-700 dark:text-blue-400 space-y-1.5 list-decimal pl-4">
              <li>Download the CSV template below</li>
              <li>Fill in student results — one row per student per course per semester</li>
              <li>Upload the completed CSV file</li>
              <li>Review the parsed data, then click Import</li>
            </ol>
            <p className="text-xs text-blue-600 dark:text-blue-500 mt-3 font-semibold">
              Records are imported as PUBLISHED and appear in student transcripts immediately.
              Students not yet in the system are auto-created — you can add details (DOB, program, etc.) later in User Management.
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="ghost"
              icon="fa-solid fa-download"
              onClick={handleDownloadTemplate}
            >
              Download Template
            </Button>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv"
                onChange={handleFileUpload}
                className="hidden"
                id="csv-upload"
              />
              <Button
                variant="primary"
                icon="fa-solid fa-file-csv"
                onClick={() => fileRef.current?.click()}
              >
                {fileName || 'Upload CSV'}
              </Button>
            </div>
            {records.length > 0 && (
              <Button variant="ghost" icon="fa-solid fa-xmark" onClick={handleReset}>
                Clear
              </Button>
            )}
          </div>

          {/* Errors */}
          {errors.length > 0 && (
            <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 rounded-xl p-4">
              <h4 className="text-sm font-bold text-red-700 dark:text-red-400 mb-2">
                <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                {errors.length} Warning{errors.length !== 1 ? 's' : ''}
              </h4>
              <ul className="text-xs text-red-600 dark:text-red-400 space-y-1 list-disc pl-4 max-h-32 overflow-y-auto">
                {errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
          )}

          {/* Preview Table */}
          {records.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Preview — {records.length} records
                </h3>
                {!imported && (
                  <Button
                    variant="primary"
                    icon="fa-solid fa-cloud-arrow-up"
                    loading={importing}
                    onClick={handleImport}
                  >
                    Import {records.length} Records
                  </Button>
                )}
                {imported && (
                  <Badge variant="success" size="md">
                    <i className="fa-solid fa-check-circle mr-1"></i>Imported Successfully
                  </Badge>
                )}
              </div>

              {/* Import Summary */}
              {importSummary && (
                <div className="bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 mb-3">
                  <h4 className="text-sm font-bold text-emerald-800 dark:text-emerald-300 mb-2">
                    <i className="fa-solid fa-chart-bar mr-2"></i>Import Summary
                  </h4>
                  <div className="grid grid-cols-3 gap-4 text-center">
                    <div>
                      <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{importSummary.created}</div>
                      <div className="text-xs text-emerald-600 dark:text-emerald-400">Results Created</div>
                    </div>
                    <div>
                      <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{importSummary.students_created}</div>
                      <div className="text-xs text-blue-600 dark:text-blue-400">Students Auto-Created</div>
                    </div>
                    <div>
                      <div className="text-2xl font-bold text-red-700 dark:text-red-300">{importSummary.errors.length}</div>
                      <div className="text-xs text-red-600 dark:text-red-400">Skipped/Errors</div>
                    </div>
                  </div>
                  {importSummary.students_created > 0 && (
                    <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-3">
                      <i className="fa-solid fa-info-circle mr-1"></i>
                      New student profiles were auto-created. Go to <strong>User Management</strong> to add details like date of birth, program, and year of completion.
                    </p>
                  )}
                  {importSummary.errors.length > 0 && (
                    <div className="mt-3">
                      <h5 className="text-xs font-bold text-red-700 dark:text-red-400 mb-1">Skipped Records:</h5>
                      <ul className="text-xs text-red-600 dark:text-red-400 space-y-0.5 list-disc pl-4 max-h-24 overflow-y-auto">
                        {importSummary.errors.map((e, i) => <li key={i}>{e}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 text-left">
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase">#</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase">Student ID</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase">Name</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase">Course</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase text-center">Quiz</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase text-center">Midsem</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase text-center">Exam</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase text-center">Total</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase text-center">Grade</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase">Year</th>
                      <th className="px-3 py-2 font-bold text-slate-500 uppercase">Sem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {records.slice(0, 100).map((r, i) => (
                      <tr key={i} className={i % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/30' : ''}>
                        <td className="px-3 py-2 text-slate-400">{i + 1}</td>
                        <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-white">{r.studentId}</td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{r.studentName}</td>
                        <td className="px-3 py-2 font-semibold">{r.courseCode}</td>
                        <td className="px-3 py-2 text-center">{r.quizScore}</td>
                        <td className="px-3 py-2 text-center">{r.midsemScore}</td>
                        <td className="px-3 py-2 text-center">{r.examScore}</td>
                        <td className="px-3 py-2 text-center font-bold">{r.totalScore}</td>
                        <td className="px-3 py-2 text-center">
                          <Badge variant={r.grade.startsWith('A') ? 'success' : r.grade === 'F' ? 'danger' : 'info'} size="sm">
                            {r.grade}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-500">{r.academicYear}</td>
                        <td className="px-3 py-2 text-slate-500">{r.semester}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {records.length > 100 && (
                  <div className="px-3 py-2 text-xs text-slate-400 bg-slate-50 dark:bg-slate-800 text-center">
                    Showing first 100 of {records.length} records
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};

export default PastRecordsImport;
