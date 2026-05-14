import React from 'react';
import { AcademicResult, AssessmentComponent, ResultStatus, RegistrationType, Student, RegistrationStatus } from '../../types';
import { Badge, EmptyState, Button } from '../../components/ui';

interface TableRow {
  student: Student & { registrationType?: RegistrationType; registrationStatus?: RegistrationStatus };
  registrationType: RegistrationType;
  isTrail: boolean;
  isDebarred: boolean;
  result: AcademicResult;
  caTotal: string;
}

export interface ResultsTableProps {
  tableData: TableRow[];
  selectedBulkCourseId: string;
  enrolledStudents: (Student & { registrationType?: RegistrationType; registrationStatus?: RegistrationStatus })[];
  assessmentComponents: AssessmentComponent[];
  isVacationPracticum: boolean;
  isTutor: boolean;
  isHODOrAdmin: boolean;
  courseConfig: { quizMax: number; midsemMax: number; examMax: number };
  isSaving: boolean;
  isDirty: boolean;
  handleManualEntry: (studentId: string, componentId: string, value: string) => void;
  handleBatchSave: (status: ResultStatus) => void;
  getScoreForComponent: (result: AcademicResult, componentId: string) => number | undefined;
}

export const ResultsTable: React.FC<ResultsTableProps> = ({
  tableData,
  selectedBulkCourseId,
  enrolledStudents,
  assessmentComponents,
  isVacationPracticum,
  isTutor,
  isHODOrAdmin,
  courseConfig,
  isSaving,
  isDirty,
  handleManualEntry,
  handleBatchSave,
  getScoreForComponent,
}) => {
  const visibleAssessmentComponents = [...assessmentComponents]
    .sort((a, b) => a.order - b.order)
    .filter(comp => !isTutor || (!comp.isExamOnly && comp.id !== 'exam'));

  return (
    <>
      {tableData.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-clipboard-list"
          title={selectedBulkCourseId ? "No students are currently registered." : "Select a course to load the grade sheet."}
        />
      ) : isTutor && isVacationPracticum ? (
        <EmptyState
          icon="fa-solid fa-lock"
          title="Practical result entry is reserved for HOD/Admin."
          description="Tutors enter regular continuous assessment only."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
              <tr>
                <th className="px-4 py-4 min-w-[220px]">
                  <span>Student Name / Index No.</span>
                  <span className="block text-[10px] font-normal text-slate-400 mt-0.5">{enrolledStudents.length} enrolled</span>
                </th>
                {isVacationPracticum ? (
                  <th className="px-4 py-4 w-40 text-center bg-amber-50/50 dark:bg-amber-900/10">Practicum Score (100%)</th>
                ) : (
                  visibleAssessmentComponents.map(comp => (
                    <th key={comp.id} className={`px-4 py-4 w-32 text-center ${comp.isExamOnly ? 'bg-purple-50/50 dark:bg-purple-900/10' : 'bg-blue-50/50 dark:bg-blue-900/10'}`}>
                      {comp.label} ({comp.weight}%)
                    </th>
                  ))
                )}
                <th className="px-4 py-4 w-20 text-center">Total</th>
                {isTutor ? <th className="px-4 py-4 w-24 text-center bg-slate-100 dark:bg-slate-800">Total CA (40%)</th> : <th className="px-4 py-4 w-16 text-center">Grade</th>}
                <th className="px-4 py-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {tableData.map(({ student, result, caTotal, registrationType, isTrail, isDebarred }) => {
                const isLocked = isDebarred || (isTutor
                  ? [ResultStatus.SUBMITTED, ResultStatus.APPROVED, ResultStatus.DEPT_APPROVED, ResultStatus.PRINCIPAL_APPROVED, ResultStatus.PUBLISHED].includes(result.status)
                  : result.status === ResultStatus.PUBLISHED);
                return (
                  <tr key={student.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 ${isTrail ? 'bg-amber-50/30 dark:bg-amber-900/5' : ''}`}>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-900 dark:text-white">{student.name}</span>
                        {isTrail && (
                          <Badge variant="warning" size="sm">RESIT</Badge>
                        )}
                        {isDebarred && (
                          <Badge variant="danger" size="sm">DEBARRED</Badge>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{student.studentId}</div>
                    </td>
                    {isVacationPracticum ? (
                      <td className="px-4 py-4 text-center bg-amber-50/20">
                        <input
                          disabled={isLocked || !isHODOrAdmin}
                          className="w-20 p-1.5 text-center border rounded bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 font-bold"
                          value={result.examScore ?? ''}
                          onChange={(e) => handleManualEntry(student.studentId || student.id, 'exam', e.target.value)}
                          type="number" min="0" max={100}
                          placeholder="-"
                        />
                      </td>
                    ) : (
                      visibleAssessmentComponents.map(comp => (
                        <td key={comp.id} className={`px-4 py-4 text-center ${comp.isExamOnly ? 'bg-purple-50/20' : 'bg-blue-50/20'}`}>
                          <input
                            disabled={isLocked || (isTutor && !!comp.isExamOnly)}
                            className={`w-16 p-1.5 text-center border rounded bg-white dark:bg-slate-900 transition-colors ${
                              (getScoreForComponent(result, comp.id) ?? 0) > (comp.maxScore || 100)
                                ? 'border-red-500 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                            value={getScoreForComponent(result, comp.id) ?? ''}
                            onChange={(e) => handleManualEntry(student.studentId || student.id, comp.id, e.target.value)}
                            type="number" min="0" max={comp.maxScore}
                            placeholder="-"
                            title={((getScoreForComponent(result, comp.id) ?? 0) > (comp.maxScore || 100)) ? `Max: ${comp.maxScore}` : ''}
                          />
                        </td>
                      ))
                    )}
                    <td className="px-4 py-4 text-center font-bold text-slate-900 dark:text-white">
                      {result.id.startsWith('temp_') ? '-' : (
                        <span className="flex flex-col items-center gap-0.5">
                          <span>{result.score}</span>
                          {isTrail && result.score <= 50 && !result.id.startsWith('temp_') && (
                            <span className="text-[8px] font-black text-amber-600 uppercase tracking-wider">capped</span>
                          )}
                        </span>
                      )}
                    </td>
                    {isTutor ? <td className="px-4 py-4 text-center font-bold text-slate-500 bg-slate-50 dark:bg-slate-900/50">{caTotal === '0.0' ? '-' : caTotal}</td> : <td className={`px-4 py-4 text-center font-bold ${result.grade === 'F' && !result.id.startsWith('temp_') ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>{result.id.startsWith('temp_') ? '-' : result.grade}</td>}
                    <td className="px-4 py-4">
                      <Badge variant={[ResultStatus.PUBLISHED, ResultStatus.APPROVED, ResultStatus.DEPT_APPROVED, ResultStatus.PRINCIPAL_APPROVED].includes(result.status) ? 'success' : result.status === ResultStatus.SUBMITTED ? 'info' : 'neutral'} size="sm">{result.status}</Badge>
                      {result.returnReason && [ResultStatus.DRAFT, ResultStatus.DEPT_RETURNED].includes(result.status as ResultStatus) && (
                        <div className="flex items-start gap-1 mt-1 text-amber-700 dark:text-amber-400">
                          <i className="fa-solid fa-triangle-exclamation text-[10px] mt-0.5 shrink-0"></i>
                          <span className="text-[11px] leading-tight">Returned: {result.returnReason}</span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {tableData.length > 0 && (
        <div className="p-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between sticky bottom-0 z-20">
          {isDirty && (
            <span className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-400">
              <span className="w-2 h-2 bg-amber-500 rounded-full animate-pulse"></span>
              Unsaved changes
            </span>
          )}
          {!isDirty && <span />}
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => handleBatchSave(ResultStatus.DRAFT)} loading={isSaving} icon="fa-solid fa-floppy-disk" size="lg">
              {isSaving ? 'Processing...' : 'Save as Draft'}
            </Button>
            {isTutor ? (
              <Button variant="primary" onClick={() => handleBatchSave(ResultStatus.SUBMITTED)} loading={isSaving} icon="fa-solid fa-paper-plane" size="lg" className="font-black uppercase tracking-wider shadow-lg shadow-brand-500/20">
                {isSaving ? 'Submitting...' : 'Submit for Approval'}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => handleBatchSave(ResultStatus.SUBMITTED)} loading={isSaving} icon="fa-solid fa-paper-plane" size="lg" className="font-black uppercase tracking-wider shadow-lg shadow-brand-500/20">
                {isSaving ? 'Submitting...' : 'Submit for Approval'}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
