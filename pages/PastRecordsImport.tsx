import React, { useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { bulkImportPastResults, validatePastResultsImport } from '../services/dataService';
import type {
  HistoricalImportErrorRow,
  HistoricalImportMode,
  HistoricalImportResult,
  HistoricalImportValidationSummary,
} from '../services/api';
import { useToast } from '../components/Toast';
import { PageHeader, Card, Badge, Button } from '../components/ui';
import { logAudit } from '../services/auditService';
import { AuditAction } from '../types';
import { extractErrorMessage } from '../utils/errorMessages';

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const MODE_COPY: Record<HistoricalImportMode, { title: string; note: string; template: string }> = {
  CURRENT_STUDENT: {
    title: 'Current Student Joining Portal',
    note: 'Creates active student profiles and imports catalog-mapped historical scores for students joining the portal.',
    template: `Student ID,Student Name,Email,Programme Code,Level,Course Level,Current Programme Year,Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,Registration Type (REGULAR/RESIT/TRAIL),Attempt Number
NTCBGRGN250001,John Doe,john@example.com,RGN,200,,2,2024/2025,1,HAP 111,Human Anatomy and Physiology,3,77,REGULAR,1
NTCBGRGN250002,Jane Smith,jane@example.com,RGN,200,,2,2024/2025,1,HAP 112,Nursing Foundations,3,63,REGULAR,1`,
  },
  ALUMNI_WITH_SCORES: {
    title: 'Alumni With Score Records',
    note: 'Creates alumni profiles and imports legacy score records, including old course codes not in the current catalog.',
    template: `Student ID,Student Name,Email,Programme Code,Level,Current Programme Year,Academic Year,Semester,Course Code,Course Title,Credit Hours,Total Score,Registration Type (REGULAR/RESIT/TRAIL),Attempt Number
NTCBGRGN190001,Amina Alumni,amina@example.com,RGN,300,3,2020/2021,1,NUR 301,Legacy Community Nursing,3,72,REGULAR,1
NTCBGRGN190002,Kojo Alumni,kojo@example.com,RM,300,3,2020/2021,2,OLD 302,"Nursing, Midwifery and Ethics",3,68,REGULAR,1`,
  },
  ALUMNI_SERVICE_ONLY: {
    title: 'Alumni Service-Only Profile',
    note: 'Creates alumni login/profile records only. No academic results are imported.',
    template: `Student ID,Student Name,Email,Programme Code
NTCBGRGN180001,Service Alumni,service@example.com,RGN
NTCBGRGN180002,Records Request,records@example.com,RM`,
  },
};

function downloadText(filename: string, content: string, type = 'text/csv') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function errorsToCsv(errors: HistoricalImportErrorRow[]): string {
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [
    ['Row', 'Message'].map(escape).join(','),
    ...errors.map(error => [error.row ?? '', error.message].map(escape).join(',')),
  ].join('\n');
}

const Stat: React.FC<{ label: string; value: number | string; tone?: string }> = ({ label, value, tone = 'text-slate-900 dark:text-white' }) => (
  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3">
    <div className={`text-2xl font-black ${tone}`}>{value}</div>
    <div className="text-xs font-bold uppercase text-slate-500">{label}</div>
  </div>
);

const PastRecordsImport: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<HistoricalImportMode>('CURRENT_STUDENT');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validation, setValidation] = useState<HistoricalImportValidationSummary | null>(null);
  const [importResult, setImportResult] = useState<HistoricalImportResult | null>(null);
  const [localError, setLocalError] = useState('');
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);

  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const resetReview = () => {
    setValidation(null);
    setImportResult(null);
    setLocalError('');
  };

  const handleModeChange = (nextMode: HistoricalImportMode) => {
    setMode(nextMode);
    setSelectedFile(null);
    resetReview();
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleDownloadTemplate = () => {
    downloadText(`past_records_${mode.toLowerCase()}_template.csv`, MODE_COPY[mode].template);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(null);
    resetReview();
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      setLocalError(`File is too large (${(file.size / (1024 * 1024)).toFixed(1)}MB). Maximum is 10MB.`);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setSelectedFile(file);
  };

  const handleValidate = async () => {
    if (!selectedFile) return;
    setValidating(true);
    setImportResult(null);
    setLocalError('');
    try {
      const result = await validatePastResultsImport(selectedFile, mode);
      setValidation(result);
      showToast(
        result.rejectedRows > 0
          ? `Validation completed with ${result.rejectedRows} rejected row(s).`
          : `Validation passed for ${result.validRows} row(s).`,
        result.rejectedRows > 0 ? 'warning' : 'success',
      );
    } catch (e) {
      setValidation(null);
      setLocalError(extractErrorMessage(e, 'Validation failed.'));
      showToast(extractErrorMessage(e, 'Validation failed.'), 'error');
    } finally {
      setValidating(false);
    }
  };

  const handleImport = async () => {
    if (!selectedFile || !validation) return;
    setImporting(true);
    setLocalError('');
    try {
      const result = await bulkImportPastResults(selectedFile, mode);
      setImportResult(result);
      await logAudit(
        user?.id || 'admin',
        AuditAction.RESULT_UPLOAD,
        'academic_results',
        'batch_import',
        undefined,
        undefined,
        `Imported ${result.created} historical records, ${result.studentsCreated} students auto-created`,
      );
      showToast(`${MODE_COPY[mode].title}: ${result.created} result(s), ${result.studentsCreated} profile(s) created.`, 'success');
    } catch (e) {
      setLocalError(extractErrorMessage(e, 'Import failed.'));
      showToast(extractErrorMessage(e, 'Import failed.'), 'error');
    } finally {
      setImporting(false);
    }
  };

  const currentErrors = importResult?.errors ?? validation?.errors ?? [];

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Past Records Import"
        subtitle="Historical intake for current students, alumni transcripts, and alumni services."
        icon="fa-solid fa-clock-rotate-left"
      />

      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(MODE_COPY) as HistoricalImportMode[]).map(option => (
          <button
            key={option}
            type="button"
            onClick={() => handleModeChange(option)}
            className={`text-left rounded-lg border p-4 transition ${
              mode === option
                ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 shadow-sm'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-brand-300'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-black text-slate-900 dark:text-white">{MODE_COPY[option].title}</h2>
              {mode === option && <Badge variant="info" size="sm">Selected</Badge>}
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">{MODE_COPY[option].note}</p>
          </button>
        ))}
      </div>

      <Card padding="md">
        <div className="space-y-6">
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/10">
            <h3 className="mb-2 text-sm font-bold text-blue-800 dark:text-blue-300">
              <i className="fa-solid fa-circle-info mr-2"></i>{MODE_COPY[mode].title}
            </h3>
            <ol className="list-decimal space-y-1.5 pl-4 text-xs text-blue-700 dark:text-blue-400">
              <li>Download the CSV template.</li>
              <li>Select a completed CSV file no larger than 10MB.</li>
              <li>Validate the file and review the summary.</li>
              <li>Import after validation.</li>
            </ol>
            {mode === 'CURRENT_STUDENT' && (
              <p className="mt-2 text-xs text-blue-700 dark:text-blue-400">Level is the student's current level; Course Level is only needed when a course is listed at more than one level.</p>
            )}
            <p className="mt-3 text-xs font-semibold text-blue-600 dark:text-blue-500">
              Current-student course rows must match the course catalog; alumni score rows preserve legacy course codes.
            </p>
            <p className="mt-2 text-xs text-blue-600 dark:text-blue-500">
              Email is optional. Total Score is the final score out of 100. Registration Type accepts REGULAR, RESIT, or TRAIL. Attempt Number is normally 1.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button variant="ghost" icon="fa-solid fa-download" onClick={handleDownloadTemplate}>
              Download Template
            </Button>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                className="hidden"
                id="csv-upload"
              />
              <Button variant="primary" icon="fa-solid fa-file-csv" onClick={() => fileRef.current?.click()}>
                {selectedFile?.name || 'Select CSV'}
              </Button>
            </div>
            <Button
              variant="ghost"
              icon="fa-solid fa-list-check"
              disabled={!selectedFile}
              loading={validating}
              onClick={handleValidate}
            >
              Validate
            </Button>
            <Button
              variant="primary"
              icon="fa-solid fa-cloud-arrow-up"
              disabled={!selectedFile || !validation || validation.validRows === 0}
              loading={importing}
              onClick={handleImport}
            >
              Import
            </Button>
          </div>

          {localError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700 dark:border-red-800 dark:bg-red-900/10 dark:text-red-300">
              {localError}
            </div>
          )}

          {selectedFile && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <span className="font-bold">Selected file:</span> {selectedFile.name}
              <span className="ml-3 text-slate-500">({(selectedFile.size / 1024).toFixed(1)} KB)</span>
            </div>
          )}

          {validation && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-black uppercase text-slate-500">Validation Summary</h3>
                {validation.errors.length > 0 && (
                  <Button
                    variant="ghost"
                    icon="fa-solid fa-download"
                    onClick={() => downloadText('past_records_validation_errors.csv', errorsToCsv(validation.errors))}
                  >
                    Download Errors
                  </Button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <Stat label="Total Rows" value={validation.totalRows} />
                <Stat label="Valid" value={validation.validRows} tone="text-emerald-700 dark:text-emerald-300" />
                <Stat label="Rejected" value={validation.rejectedRows} tone="text-red-700 dark:text-red-300" />
                <Stat label="Students" value={validation.affectedStudents} />
                <Stat label="Duplicates" value={validation.duplicatesFound} />
                <Stat label="Years" value={validation.affectedAcademicYears.length} />
              </div>
            </div>
          )}

          {importResult && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-900/10">
              <h3 className="mb-3 text-sm font-bold text-emerald-800 dark:text-emerald-300">Import Complete</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <Stat label="Results" value={importResult.created} tone="text-emerald-700 dark:text-emerald-300" />
                <Stat label="Skipped" value={importResult.skipped} />
                <Stat label="Kept inactive" value={importResult.inactiveAttempts} />
                <Stat label="Profiles" value={importResult.studentsCreated} />
                <Stat label="Offerings" value={importResult.offeringsCreated} />
                <Stat label="Registrations" value={importResult.registrationsCreated} />
              </div>
              {importResult.inactiveAttempts > 0 && (
                <p className="mt-3 text-sm text-emerald-800 dark:text-emerald-300">Another attempt for the same course counts for GPA instead.</p>
              )}
            </div>
          )}

          {currentErrors.length > 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-900/10">
              <h4 className="mb-2 text-sm font-bold text-red-700 dark:text-red-300">
                {currentErrors.length} Error{currentErrors.length === 1 ? '' : 's'}
              </h4>
              <ul className="max-h-56 list-disc space-y-1 overflow-y-auto pl-4 text-xs text-red-600 dark:text-red-300">
                {currentErrors.map((error, index) => (
                  <li key={`${error.row ?? 'file'}-${index}`}>
                    {error.row ? `Row ${error.row}: ` : ''}{error.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};

export default PastRecordsImport;
