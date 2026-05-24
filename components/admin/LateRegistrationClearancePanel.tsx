import React, { useEffect, useState } from 'react';
import type { AcademicConfig, RegistrationClearance, RegistrationClearancePendingStudent, Student } from '../../types';
import {
  bulkSaveRegistrationClearances,
  deleteRegistrationClearance,
  fetchPendingRegistrationClearances,
  fetchRegistrationClearances,
  getStudentById,
  saveRegistrationClearance,
  setLateRegistrationMode,
} from '../../services/api';
import { Badge, Button, Card, Input } from '../ui';
import { useToast } from '../Toast';

type RegistrationType = 'REGULAR' | 'TRAIL';

export type ClearanceConfig = Pick<
  AcademicConfig,
  'academicYear' | 'semester' | 'lateRegistrationMode' | 'lateRegistrationEnabledAt' | 'lateRegistrationEnabledByName'
> & { id?: string | number } | null;

interface LateRegistrationClearancePanelProps {
  config: ClearanceConfig;
  isAdmin: boolean;
  selectedAcademicYear: string;
  selectedSemesterLabel: string;
  onConfigChange?: (config: ClearanceConfig) => void;
  initialClearances?: RegistrationClearance[];
  initialPendingStudents?: RegistrationClearancePendingStudent[];
}

const LateRegistrationClearancePanel: React.FC<LateRegistrationClearancePanelProps> = ({
  config,
  isAdmin,
  selectedAcademicYear,
  selectedSemesterLabel,
  onConfigChange,
  initialClearances = [],
  initialPendingStudents = [],
}) => {
  const { showToast } = useToast();
  const [clearanceType, setClearanceType] = useState<RegistrationType>('REGULAR');
  const [clearances, setClearances] = useState<RegistrationClearance[]>(initialClearances);
  const [pendingStudents, setPendingStudents] = useState<RegistrationClearancePendingStudent[]>(initialPendingStudents);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Array<string | number>>([]);
  const [clearanceStudentId, setClearanceStudentId] = useState('');
  const [resolvedStudent, setResolvedStudent] = useState<Student | null>(null);
  const [studentLookupState, setStudentLookupState] = useState<'idle' | 'checking' | 'found' | 'missing'>('idle');
  const [clearanceReason, setClearanceReason] = useState('');
  const [clearanceBusy, setClearanceBusy] = useState(false);
  const [lateMode, setLateMode] = useState(!!config?.lateRegistrationMode);
  const configId = config?.id;
  const canSaveSingleClearance = !!configId && !!resolvedStudent && studentLookupState === 'found' && !clearanceBusy;

  useEffect(() => {
    setLateMode(!!config?.lateRegistrationMode);
  }, [config?.lateRegistrationMode, config?.id]);

  useEffect(() => {
    const studentId = clearanceStudentId.trim();
    setResolvedStudent(null);
    if (!studentId) {
      setStudentLookupState('idle');
      return;
    }

    let alive = true;
    setStudentLookupState('checking');
    const timer = window.setTimeout(() => {
      getStudentById(studentId)
        .then((student) => {
          if (!alive) return;
          setResolvedStudent(student);
          setStudentLookupState('found');
        })
        .catch(() => {
          if (!alive) return;
          setResolvedStudent(null);
          setStudentLookupState('missing');
        });
    }, 250);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [clearanceStudentId]);

  const refreshClearanceData = async () => {
    if (!configId) {
      setClearances([]);
      setPendingStudents([]);
      setSelectedPendingIds([]);
      return;
    }
    const [records, pending] = await Promise.all([
      fetchRegistrationClearances({ academicConfigId: configId, registrationType: clearanceType }),
      fetchPendingRegistrationClearances({ academicConfigId: configId, registrationType: clearanceType }),
    ]);
    setClearances(records);
    setPendingStudents(pending.students);
    setSelectedPendingIds([]);
  };

  useEffect(() => {
    let alive = true;
    if (!configId) {
      setClearances([]);
      setPendingStudents([]);
      setSelectedPendingIds([]);
      return;
    }
    Promise.all([
      fetchRegistrationClearances({ academicConfigId: configId, registrationType: clearanceType }),
      fetchPendingRegistrationClearances({ academicConfigId: configId, registrationType: clearanceType }),
    ]).then(([records, pending]) => {
      if (!alive) return;
      setClearances(records);
      setPendingStudents(pending.students);
      setSelectedPendingIds([]);
    }).catch(() => {
      if (!alive) return;
      setClearances([]);
      setPendingStudents([]);
      setSelectedPendingIds([]);
    });
    return () => { alive = false; };
  }, [configId, clearanceType, lateMode]);

  const handleToggleLateMode = async (enabled: boolean) => {
    if (!configId) {
      showToast('Save the semester registration gate before enabling late registration mode.', 'error');
      return;
    }
    setClearanceBusy(true);
    try {
      const next = await setLateRegistrationMode(configId, enabled);
      setLateMode(!!next.lateRegistrationMode);
      onConfigChange?.(next as ClearanceConfig);
      showToast(`Late registration mode ${enabled ? 'enabled' : 'disabled'}.`, 'success');
      await refreshClearanceData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to update late registration mode.', 'error');
    } finally {
      setClearanceBusy(false);
    }
  };

  const saveSingleClearance = async (statusValue: 'CLEARED' | 'DENIED') => {
    if (!configId || !resolvedStudent) return;
    setClearanceBusy(true);
    try {
      const studentPk = (resolvedStudent as any).djangoPk || (resolvedStudent as any).pkId || resolvedStudent.id;
      await saveRegistrationClearance({
        student: studentPk,
        academicConfig: configId,
        registrationType: clearanceType,
        status: statusValue,
        reason: clearanceReason,
      });
      setClearanceStudentId('');
      setResolvedStudent(null);
      setStudentLookupState('idle');
      setClearanceReason('');
      showToast(statusValue === 'CLEARED' ? 'Student cleared for registration.' : 'Student denied registration.', 'success');
      await refreshClearanceData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to save registration clearance.', 'error');
    } finally {
      setClearanceBusy(false);
    }
  };

  const clearSelectedPending = async () => {
    if (!configId || selectedPendingIds.length === 0) return;
    setClearanceBusy(true);
    try {
      await bulkSaveRegistrationClearances({
        studentIds: selectedPendingIds,
        academicConfig: configId,
        registrationType: clearanceType,
        status: 'CLEARED',
        reason: clearanceReason || 'Late registration clearance',
      });
      setClearanceReason('');
      showToast('Selected students cleared.', 'success');
      await refreshClearanceData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to clear selected students.', 'error');
    } finally {
      setClearanceBusy(false);
    }
  };

  const revokeClearance = async (id: string | number) => {
    setClearanceBusy(true);
    try {
      await deleteRegistrationClearance(id);
      showToast('Registration clearance removed.', 'success');
      await refreshClearanceData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to remove clearance.', 'error');
    } finally {
      setClearanceBusy(false);
    }
  };

  return (
    <Card padding="md" className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Late Registration Clearance</h2>
          <p className="text-sm text-slate-500 mt-1">
            {selectedAcademicYear && selectedSemesterLabel
              ? `${selectedAcademicYear} - ${selectedSemesterLabel}`
              : 'Select an academic year and semester to manage late registration.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={clearanceType}
            onChange={(e) => setClearanceType(e.target.value as RegistrationType)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold uppercase text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="REGULAR">Regular</option>
            <option value="TRAIL">Trail/Resit</option>
          </select>
          {isAdmin && (
            <button
              type="button"
              onClick={() => handleToggleLateMode(!lateMode)}
              disabled={!configId || clearanceBusy}
              className={`relative inline-flex h-8 w-14 items-center rounded-full transition ${lateMode ? 'bg-amber-500' : 'bg-slate-300'} disabled:opacity-50`}
              aria-label="Toggle late registration mode"
            >
              <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${lateMode ? 'translate-x-7' : 'translate-x-1'}`} />
            </button>
          )}
        </div>
      </header>

      {!configId && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          Create or save the registration gate for this academic period before managing late registration clearance.
        </div>
      )}

      {lateMode && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          Students with existing {clearanceType.toLowerCase()} registration are locked. Students without registration need clearance before they can submit.
          {config?.lateRegistrationEnabledAt && (
            <span className="block mt-1">
              Enabled {new Date(config.lateRegistrationEnabledAt).toLocaleString()} {config.lateRegistrationEnabledByName ? `by ${config.lateRegistrationEnabledByName}` : ''}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Pending Students</h3>
              <p className="text-xs text-slate-500">{pendingStudents.length} students need clearance</p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={clearSelectedPending}
              loading={clearanceBusy}
              disabled={!lateMode || selectedPendingIds.length === 0 || clearanceBusy}
              icon="fa-solid fa-user-check"
            >
              Clear Selected
            </Button>
          </div>
          <div className="mt-3 max-h-64 overflow-auto rounded-lg border border-slate-100 dark:border-slate-800">
            {pendingStudents.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No pending students for this selection.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-2">Select</th>
                    <th className="px-3 py-2">Student</th>
                    <th className="px-3 py-2">Programme</th>
                    <th className="px-3 py-2">Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingStudents.map(student => (
                    <tr key={String(student.id)}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={selectedPendingIds.some(id => String(id) === String(student.id))}
                          onChange={(e) => {
                            setSelectedPendingIds(current => e.target.checked
                              ? [...current, student.id]
                              : current.filter(id => String(id) !== String(student.id)));
                          }}
                          className="accent-brand-600"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className="block font-semibold text-slate-900 dark:text-white">{student.name}</span>
                        <span className="text-xs text-slate-500">{student.studentId}</span>
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{student.program || student.department}</td>
                      <td className="px-3 py-2">{student.level}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Single Student Clearance</h3>
          <div className="mt-3 grid grid-cols-1 gap-3">
            <Input
              label="Student ID"
              value={clearanceStudentId}
              onChange={(e) => setClearanceStudentId(e.target.value)}
              placeholder="Student ID"
            />
            <Input
              label="Student Name"
              value={
                studentLookupState === 'checking'
                  ? 'Checking...'
                  : studentLookupState === 'missing'
                    ? 'Student not found'
                    : resolvedStudent?.name || ''
              }
              readOnly
              placeholder="Student name appears after lookup"
              error={studentLookupState === 'missing' ? 'Enter a valid student ID before saving clearance.' : undefined}
              helperText={studentLookupState === 'found' ? 'Confirm this student before applying clearance.' : undefined}
            />
            <Input
              label="Reason"
              value={clearanceReason}
              onChange={(e) => setClearanceReason(e.target.value)}
              placeholder="Penalty paid, disciplinary block, or admin note"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                onClick={() => saveSingleClearance('CLEARED')}
                loading={clearanceBusy}
                disabled={!canSaveSingleClearance}
                icon="fa-solid fa-check"
              >
                Grant
              </Button>
              <Button
                variant="danger"
                onClick={() => saveSingleClearance('DENIED')}
                loading={clearanceBusy}
                disabled={!canSaveSingleClearance}
                icon="fa-solid fa-ban"
              >
                Deny
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Active Clearances and Denials</h3>
        </div>
        <div className="max-h-72 overflow-auto">
          {clearances.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No clearance records for this semester and type.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 dark:bg-slate-800">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">By</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {clearances.map(record => (
                  <tr key={record.id}>
                    <td className="px-3 py-2">
                      <span className="block font-semibold text-slate-900 dark:text-white">{record.studentName}</span>
                      <span className="text-xs text-slate-500">{record.studentIdNumber}</span>
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant={record.status === 'CLEARED' ? 'success' : 'danger'} size="sm">{record.status}</Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{record.reason || 'No reason recorded'}</td>
                    <td className="px-3 py-2 text-slate-500">{record.grantedByName || 'System'}</td>
                    <td className="px-3 py-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => revokeClearance(record.id)}
                        disabled={clearanceBusy}
                        icon="fa-solid fa-xmark"
                      >
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Card>
  );
};

export default LateRegistrationClearancePanel;
