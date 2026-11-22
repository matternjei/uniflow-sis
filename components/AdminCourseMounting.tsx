import {bulkMountOfferings,bulkUpdateRegistration} from '../services/api/academicService';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Course, CourseOffering, CourseType, Programme, User, UserRole } from '../types';
import { fetchCourses, fetchStaffUsers, fetchAcademicConfig, fetchProgrammes } from '../services/dataService';
import { assignTutorToMountedCourse, unmountCourseInstance, fetchMountedInstances } from '../services/courseService';
import { Badge, Button, Card, Input, ConfirmDialog, HelpHint } from './ui';
import SessionSelect from './admin/SessionSelect';
import SemesterSelect from './admin/SemesterSelect';
import { useActiveSession } from '../hooks/useActiveSession';
import { useToast } from './Toast';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

type Stage = 'VIEW' | 'SELECT' | 'ASSIGN';

interface StagedCourse {
  courseId: string;
  code: string;
  title: string;
  credits: number;
  type: CourseType;
  tutorId: string;
}

interface MountedCourse {
  id: string;
  academicYear: string;
  semester: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  credits: number;
  type: CourseType;
  level: number;
  tutorId: string;
  tutorName: string;
  tutorResolved: boolean;
  programmeId: string;
  programmeName?: string;
  isRegistrationOpen: boolean;
  registrationDeadline: string; // ISO string or ''
  courseDepartment?: string;
  semesterType?: 'REGULAR' | 'RESIT';
}

const LEGACY_PROGRAMME_FILTER = '__legacy__';
const PAGE_SIZE = 25;
const CATALOG_PAGE_SIZE = 25;

const defaultRegistrationDeadline = () => {
  const deadline = new Date();
  deadline.setFullYear(deadline.getFullYear() + 1);
  deadline.setHours(23, 59, 0, 0);
  const offsetMs = deadline.getTimezoneOffset() * 60_000;
  return new Date(deadline.getTime() - offsetMs).toISOString().slice(0, 16);
};

const staffAssignmentId = (staffMember: User) =>
  String((staffMember as any).userId ?? (staffMember as any).user_id ?? '');

const resolveCanonicalTutor = (staff: User[], value: unknown, serverName?: unknown) => {
  const id = value == null ? '' : String(value);
  if (!id) return { id: '', name: '', resolved: true };
  const matches = staff.filter(s => staffAssignmentId(s) === id);
  return matches.length === 1
    ? { id, name: matches[0].name, resolved: true }
    : { id, name: typeof serverName === 'string' && serverName.trim() ? `${serverName.trim()} (not in staff list)` : `Unresolved tutor (${id})`, resolved: false };
};

const resolveLegacyTutor = (staff: User[], value: unknown) => {
  const key = value == null ? '' : String(value);
  if (!key) return resolveCanonicalTutor(staff, null);
  const matches = staff.filter(s => [
    (s as any).firebaseUid, (s as any).firebase_uid,
    (s as any).authUid, (s as any).username, s.email,
  ].some(alias => alias != null && String(alias) === key));
  if (matches.length === 1 && staffAssignmentId(matches[0])) {
    return resolveCanonicalTutor(staff, staffAssignmentId(matches[0]));
  }
  return { id: `unresolved:${key}`, name: `Unresolved tutor (${key})`, resolved: false };
};

interface AdminCourseMountingProps {
  /**
   * Optional UX hint from the host page. `assign` pre-filters the existing-
   * mounts table to rows without a tutor, so the operator lands directly on
   * what they need to fix. P6 follow-up for the "Assign Tutors" tab of
   * CourseManager — the original plan called for `defaultStage="ASSIGN"`,
   * but ASSIGN requires staged courses from a prior SELECT, so this is the
   * pragmatic equivalent.
   */
  focus?: 'mount' | 'assign';
  selectedSessionId?: string;
  selectedSemesterId?: string;
  onSessionChange?: (id: string) => void;
  onSemesterChange?: (id: string) => void;
  onMountingChanged?: () => void | Promise<void>;
  readOnly?: boolean;
  setupUnlocked?: boolean;
  initialLevel?: string;
}

const AdminCourseMounting: React.FC<AdminCourseMountingProps> = ({
  focus = 'mount',
  selectedSessionId: controlledSessionId,
  selectedSemesterId: controlledSemesterId,
  onSessionChange,
  onSemesterChange,
  onMountingChanged,
  readOnly = false,
  setupUnlocked = true,
  initialLevel,
}) => {
  const { showToast } = useToast();
  const [stage, setStage] = useState<Stage>('VIEW');
  // When focus='assign', start with the unassigned-only filter on. The
  // operator can clear it via a toggle in the active-courses header.
  const [showOnlyUnassigned, setShowOnlyUnassigned] = useState<boolean>(focus === 'assign');
  const [loading, setLoading] = useState(true);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  
  const [bulkDeadline, setBulkDeadline] = useState('');
  const [mounted, setMounted] = useState<MountedCourse[]>([]);
  const [catalog, setCatalog] = useState<Course[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [academicYear, setAcademicYear] = useState('');
  const [semester, setSemester] = useState('');
  // P5 — canonical session list comes from useActiveSession. `selectedSessionId`
  // owns the dropdown choice so a user override survives the hook's re-fetch.
  const [localSessionId, setLocalSessionId] = useState('');
  const [localSemesterId, setLocalSemesterId] = useState('');
  const selectedSessionId = controlledSessionId ?? localSessionId;
  const selectedSemesterId = controlledSemesterId ?? localSemesterId;
  const setSelectedSessionId = onSessionChange ?? setLocalSessionId;
  const setSelectedSemesterId = onSemesterChange ?? setLocalSemesterId;
  const {
    sessions: hookSessions,
    activeSession: hookActiveSession,
    activeSemester: hookActiveSemester,
    semesters: hookSemesters,
    activeConfig,
    loading: hookSessionLoading,
  } = useActiveSession();
  const [level, setLevel] = useState(initialLevel || '100');
  const [programmeId, setProgrammeId] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [catalogSearch, setCatalogSearch] = useState('');
  const debouncedCatalogSearch = useDebouncedValue(catalogSearch, 300);
  const [stagedCourses, setStagedCourses] = useState<StagedCourse[]>([]);
  const [viewSearch, setViewSearch] = useState('');
  const debouncedViewSearch = useDebouncedValue(viewSearch, 300);
  const [unmountTarget, setUnmountTarget] = useState<MountedCourse | null>(null);
  const [mountedPage, setMountedPage] = useState(1);
  const [catalogPage, setCatalogPage] = useState(1);

  const tutors = useMemo(() => staff.filter(s => s.role === UserRole.TUTOR || s.role === UserRole.HOD), [staff]);
  const selectedProgramme = useMemo(() => programmes.find(p => String(p.id) === programmeId), [programmes, programmeId]);
  const selectedProgrammeLabel = programmeId === LEGACY_PROGRAMME_FILTER
    ? 'Unassigned / Legacy'
    : selectedProgramme?.name || 'All programmes';
  const canMountForProgramme = !!programmeId && programmeId !== LEGACY_PROGRAMME_FILTER;
  const catalogById = useMemo(() => new Map(catalog.map(c => [String((c as any).id), c as any])), [catalog]);

  useEffect(() => {
    if (focus === 'assign' && initialLevel) {
      setLevel(initialLevel);
    }
  }, [focus, initialLevel, selectedSemesterId]);

  // Pre-select the active session on first non-null read.
  useEffect(() => {
    if (selectedSessionId || !hookActiveSession) return;
    setSelectedSessionId(hookActiveSession.id);
  }, [hookActiveSession, selectedSessionId]);

  useEffect(() => {
    if (selectedSemesterId || !hookActiveSemester) return;
    setSelectedSemesterId(hookActiveSemester.id);
  }, [hookActiveSemester, selectedSemesterId]);

  // Keep the existing `academicYear` state in sync with the SessionSelect.
  useEffect(() => {
    const sess = hookSessions.find(s => s.id === selectedSessionId);
    if (sess) setAcademicYear(sess.label);
  }, [selectedSessionId, hookSessions]);

  useEffect(() => {
    const sem = hookSemesters.find(s => String(s.id) === String(selectedSemesterId));
    if (!sem) return;
    setAcademicYear(sem.academicSessionLabel);
    setSemester(String(sem.semesterNumber));
  }, [selectedSemesterId, hookSemesters]);

  const selectedSemester = useMemo(
    () => hookSemesters.find(s => String(s.id) === String(selectedSemesterId)) ?? null,
    [hookSemesters, selectedSemesterId],
  );
  const selectedPeriodIsActive = !!selectedSemester && (
    String(selectedSemester.id) === String(hookActiveSemester?.id ?? '')
    || (
      selectedSemester.semesterType === 'RESIT'
      && String(selectedSemester.parentSemester ?? '') === String(hookActiveSemester?.id ?? '')
    )
  );
  const isHistoricalReadOnly = !!selectedSemester && !selectedPeriodIsActive;
  const isReadOnly = readOnly || isHistoricalReadOnly;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [instances, catalogData, staffData, config, programmeData] = await Promise.all([
        fetchMountedInstances(selectedSemesterId ? { semesterId: selectedSemesterId } : undefined),
        fetchCourses() as Promise<any[]>,
        fetchStaffUsers(),
        fetchAcademicConfig(),
        fetchProgrammes(),
      ]);

      const loadedCatalogMap = new Map((catalogData as any[]).map((c: any) => [String(c.id), c]));
      const programmeMap = new Map((programmeData as Programme[]).map(p => [String((p as any).id), p.name]));

      const mountedData: MountedCourse[] = instances.map((inst: any) => {
        const catalogEntry = loadedCatalogMap.get(String(inst.courseId));
        const tutor = Object.prototype.hasOwnProperty.call(inst, 'tutor') && inst.tutor !== undefined
          ? resolveCanonicalTutor(staffData, inst.tutor, inst.tutorName)
          : resolveLegacyTutor(staffData, inst.tutorFirebaseUid || inst.tutor_firebase_uid || inst.tutorId);
        return {
        id: inst.id,
        academicYear: inst.academicYear || '',
        semester: inst.semester || '',
        courseId: inst.courseId || '',
        courseCode: inst.courseCode || '',
        courseTitle: catalogEntry?.title || '',
        credits: catalogEntry?.credits || 0,
        type: inst.type || 'CORE',
        level: inst.level || 100,
        tutorId: tutor.id,
        tutorName: tutor.name,
        tutorResolved: tutor.resolved,
        programmeId: String((inst as any).programmeId || (inst as any).programme_id || ''),
        programmeName: String(
          (inst as any).programmeName ||
          (inst as any).programme_name ||
          programmeMap.get(String((inst as any).programmeId || (inst as any).programme_id || '')) ||
          ''
        ),
        isRegistrationOpen: !!(inst as any).isRegistrationOpen || !!(inst as any).is_registration_open || false,
        registrationDeadline: (inst as any).registrationDeadline || (inst as any).registration_deadline || '',
        };
      });

      setMounted(mountedData);
      setCatalog(catalogData as Course[]);
      setStaff(staffData);
      setProgrammes(programmeData as Programme[]);
      setLoadError(null);
      setHasLoadedData(true);
      setProgrammeId(prev => prev || ((programmeData as Programme[]).length === 1 ? String((programmeData as Programme[])[0].id) : prev));

      if (config && !selectedSemesterId) {
        setAcademicYear(config.academicYear);
        setSemester(config.semester);
      } else if (!selectedSemesterId) {
        showToast('No active academic semester. Ask Admin to open a semester in Settings.', 'error');
      }
    } catch (e) {
      console.error('Failed to load course mounting data:', e);
      setLoadError('Failed to load course mounting data.');
      showToast('Failed to load data. Please try again.', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedSemesterId, showToast]);

  useEffect(() => { loadData(); }, [loadData]);

  // Filter mounted courses for current year/semester
  const currentMounted = useMemo(() => {
    let result = mounted.filter(m => m.academicYear === academicYear && m.semester === semester && m.level === parseInt(level));
    if (programmeId === LEGACY_PROGRAMME_FILTER) {
      result = result.filter(m => !m.programmeId);
    } else if (programmeId) {
      result = result.filter(m => m.programmeId === programmeId);
    }
    if (showOnlyUnassigned) {
      result = result.filter(m => !m.tutorId);
    }
    if (debouncedViewSearch) {
      const s = debouncedViewSearch.toLowerCase();
      result = result.filter(m =>
        m.courseCode.toLowerCase().includes(s) ||
        m.courseTitle.toLowerCase().includes(s) ||
        m.tutorName.toLowerCase().includes(s)
      );
    }
    return result.sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  }, [mounted, academicYear, semester, level, programmeId, debouncedViewSearch, showOnlyUnassigned]);

  useEffect(() => {
    setMountedPage(1);
  }, [academicYear, semester, level, programmeId, debouncedViewSearch, showOnlyUnassigned]);

  const totalMountedPages = Math.max(1, Math.ceil(currentMounted.length / PAGE_SIZE));
  const visibleMounted = useMemo(() => {
    const safePage = Math.min(mountedPage, totalMountedPages);
    return currentMounted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  }, [currentMounted, mountedPage, totalMountedPages]);

  useEffect(() => {
    if (bulkDeadline || currentMounted.length === 0) return;
    setBulkDeadline(defaultRegistrationDeadline());
  }, [bulkDeadline, currentMounted.length]);

  // Count unassigned mounts across the full (non-filtered) snapshot so the
  // focus chip stays meaningful when the operator clears the filter.
  const unassignedCount = useMemo(() => {
    return mounted.filter(m =>
      m.academicYear === academicYear
      && m.semester === semester
      && m.level === parseInt(level)
      && !m.tutorId
      && (
        !programmeId
        || (programmeId === LEGACY_PROGRAMME_FILTER
          ? !m.programmeId
          : m.programmeId === programmeId)
      )
    ).length;
  }, [mounted, academicYear, semester, level, programmeId]);

  useEffect(() => {
    if (showOnlyUnassigned && unassignedCount === 0) {
      setShowOnlyUnassigned(false);
    }
  }, [showOnlyUnassigned, unassignedCount]);

  const mountedCourseIds = useMemo(() => new Set(currentMounted.map(m => m.courseId)), [currentMounted]);
  const sortedCatalog = useMemo(() =>
    (catalog as any[]).slice().sort((a: any, b: any) => (a.code || '').localeCompare(b.code || '')),
    [catalog]
  );
  const filteredCatalog = useMemo(() => {
    let result = sortedCatalog.filter((c: any) => !mountedCourseIds.has(String(c.id)));
    if (debouncedCatalogSearch) {
      const s = debouncedCatalogSearch.toLowerCase();
      result = result.filter((c: any) =>
        (c.code || '').toLowerCase().includes(s) ||
        (c.title || '').toLowerCase().includes(s)
      );
    }
    return result;
  }, [sortedCatalog, mountedCourseIds, debouncedCatalogSearch]);
  useEffect(() => {
    setCatalogPage(1);
  }, [academicYear, semester, level, programmeId, debouncedCatalogSearch]);
  const totalCatalogPages = Math.max(1, Math.ceil(filteredCatalog.length / CATALOG_PAGE_SIZE));
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const visibleCatalog = useMemo(() => {
    return filteredCatalog.slice((safeCatalogPage - 1) * CATALOG_PAGE_SIZE, safeCatalogPage * CATALOG_PAGE_SIZE);
  }, [filteredCatalog, safeCatalogPage]);

  const handleStartSetup = () => {
    if (isReadOnly) {
      showToast('Past academic periods are read-only.', 'error');
      return;
    }
    if (!setupUnlocked) {
      showToast('Complete the academic year, semester and schedule setup first.', 'error');
      return;
    }
    if (!canMountForProgramme) {
      showToast('Select a programme before setting up courses.', 'error');
      return;
    }
    setSelectedIds(new Set());
    setCatalogSearch('');
    setStage('SELECT');
  };

  const toggleCourseSelection = (courseId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedIds.size === filteredCatalog.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredCatalog.map((c: any) => String(c.id))));
    }
  };

  const handleMountSelected = () => {
    const staged: StagedCourse[] = Array.from(selectedIds).map(id => {
      const c = catalogById.get(id);
      return {
        courseId: id,
        code: c?.code || id,
        title: c?.title || 'Untitled',
        credits: c?.credits || 0,
        type: 'CORE' as CourseType,
        tutorId: '',
      };
    }).sort((a, b) => a.code.localeCompare(b.code));
    setStagedCourses(staged);
    setStage('ASSIGN');
  };

  const handleTutorChange = (courseId: string, tutorId: string) => {
    setStagedCourses(prev => prev.map(c => c.courseId === courseId ? { ...c, tutorId } : c));
  };

  const handleTypeChange = (courseId: string, type: CourseType) => {
    setStagedCourses(prev => prev.map(c => c.courseId === courseId ? { ...c, type } : c));
  };

  const handleRemoveStaged = (courseId: string) => {
    setStagedCourses(prev => {
      const next = prev.filter(c => c.courseId !== courseId);
      if (next.length === 0) setStage('SELECT');
      return next;
    });
  };

  const handleAssignAllTutor = (tutorId: string) => {
    setStagedCourses(prev => prev.map(c => ({ ...c, tutorId })));
  };

  const allTutorsAssigned = stagedCourses.length > 0 && stagedCourses.every(c => c.tutorId);

  const handleSaveSession = async () => {
    if (isReadOnly || !setupUnlocked) return;
    if (!allTutorsAssigned) return;
    if (!canMountForProgramme) {
      showToast('Select a programme before saving mounted courses.', 'error');
      return;
    }
    setSaving(true);
    try {
      const results = await bulkMountOfferings(stagedCourses.map(course=>({
        course:course.courseId,semester,year:parseInt(academicYear.replace(/[\/\s\-]/g,'_').split('_')[0],10)||new Date().getFullYear(),
        type:course.type,tutor:course.tutorId||null,programme_id:programmeId,level:parseInt(level),
      })));
      const updated = results.filter(r => (r as any)?.mountMeta?.isUpdate).length;
      const created = results.length - updated;
      if (updated > 0) {
        showToast(
          `Mounted ${created} new, updated ${updated} existing offering${updated > 1 ? 's' : ''} — prior tutor assignments were overwritten.`,
          'warning',
        );
      } else {
        showToast(
          `Successfully mounted ${created} course${created !== 1 ? 's' : ''} for ${academicYear} Semester ${semester}.`,
          'success',
        );
      }
      setStagedCourses([]);
      setSelectedIds(new Set());
      setStage('VIEW');
      await loadData();
      await Promise.resolve(onMountingChanged?.());
    } catch (e: any) {
      console.error('Save session failed:', e);
      showToast(`Failed to save: ${e?.message || 'Unknown error'}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUnmount = async () => {
    if (isReadOnly) return;
    if (!unmountTarget) return;
    try {
      await unmountCourseInstance(unmountTarget.id);
      setMounted(prev => prev.filter(m => m.id !== unmountTarget.id));
      showToast(`${unmountTarget.courseCode} unmounted.`, 'success');
      await Promise.resolve(onMountingChanged?.());
    } catch (e) {
      showToast('Failed to unmount course.', 'error');
    }
    setUnmountTarget(null);
  };

  const handleReassignTutor = async (mountId: string, tutorId: string) => {
    if (isReadOnly || !setupUnlocked) return;
    const tutor = resolveCanonicalTutor(staff, tutorId);
    if (!tutor.resolved) return;
    try {
      await assignTutorToMountedCourse(mountId, tutor.id);
      setMounted(prev => prev.map(m => m.id === mountId
        ? { ...m, tutorId: tutor.id, tutorName: tutor.name, tutorResolved: tutor.resolved }
        : m
      ));
      await Promise.resolve(onMountingChanged?.());
    } catch (e) {
      showToast('Failed to reassign tutor.', 'error');
    }
  };

  const handleBulkRegistrationUpdate = async (open: boolean) => {
    if (isReadOnly || !setupUnlocked) return;
    if (currentMounted.length === 0) return;
    if (open) {
      if (!bulkDeadline) {
        showToast('Please set a registration deadline before opening registration.', 'error');
        return;
      }
      if (new Date(bulkDeadline).getTime() <= Date.now()) {
        showToast('Registration deadline must be in the future.', 'error');
        return;
      }
    }
    try {
      setProcessing(true);
      await bulkUpdateRegistration(currentMounted.map(m=>m.id), {
        isRegistrationOpen:open,registrationDeadline:bulkDeadline ? new Date(bulkDeadline).toISOString() : null,
      });
      const updatedIds = new Set(currentMounted.map(m => m.id));
      setMounted(prev => prev.map(m =>
        updatedIds.has(m.id)
          ? { ...m, isRegistrationOpen: open, registrationDeadline: bulkDeadline ? new Date(bulkDeadline).toISOString() : '' }
          : m
      ));
      showToast(`Successfully ${open ? 'opened' : 'closed'} registration for all courses ${bulkDeadline ? 'with a deadline' : ''}.`, 'success');
      await Promise.resolve(onMountingChanged?.());
    } catch (e) {
      showToast('Bulk update failed.', 'error');
    } finally {
      setProcessing(false);
    }
  };


  if (loading && !hasLoadedData) {
    return (
      <Card>
        <div className="flex items-center justify-center py-16">
          <i className="fa-solid fa-spinner fa-spin text-2xl text-brand-500 mr-3" />
          <span className="text-slate-500">Loading course data...</span>
        </div>
      </Card>
    );
  }

  if (loadError && !hasLoadedData) {
    return (
      <Card>
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <i className="fa-solid fa-triangle-exclamation text-2xl text-red-500" />
          <p className="text-sm text-slate-600 dark:text-slate-300">{loadError}</p>
          <Button variant="secondary" onClick={loadData} icon="fa-solid fa-rotate-right">
            Retry
          </Button>
        </div>
      </Card>
    );
  }

  if (stage === 'SELECT') {
    return (
      <div className="space-y-4">
        {/* Header */}
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <i className="fa-solid fa-list-check mr-2 text-brand-500" />
                Select Courses to Mount
                <HelpHint content={`Choose courses from the catalog for ${academicYear} Semester ${semester} — Level ${level}. Selecting courses queues them for tutor assignment on the next screen.`} />
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Tick the courses to mount, then move on to assign tutors.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Badge variant="info" size="sm">{selectedIds.size} selected</Badge>
              <Button variant="ghost" size="sm" onClick={() => setStage('VIEW')} icon="fa-solid fa-arrow-left">
                Cancel
              </Button>
            </div>
          </div>
        </Card>

        {/* Search + Select All */}
        <div className="flex flex-col sm:flex-row gap-3 items-center">
          <div className="flex-1 w-full">
            <Input
              type="text"
              placeholder="Search courses by code or title..."
              icon="fa-solid fa-magnifying-glass"
              value={catalogSearch}
              onChange={e => setCatalogSearch(e.target.value)}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={handleSelectAll}>
            {selectedIds.size === filteredCatalog.length ? 'Deselect All' : 'Select All'}
          </Button>
        </div>

        {/* Course list */}
        <Card>
          {filteredCatalog.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <i className="fa-solid fa-check-circle text-4xl mb-3" />
              <p className="text-sm">
                {catalog.length === 0
                  ? 'No courses exist in the catalog.'
                  : `All available courses for ${selectedProgrammeLabel} Level ${level} are already mounted.`}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[60vh] overflow-y-auto">
              {visibleCatalog.map((c: any) => {
                const id = String(c.id);
                const isSelected = selectedIds.has(id);
                return (
                  <label
                    key={id}
                    className={`flex items-center gap-4 px-4 py-3 cursor-pointer transition-colors ${
                      isSelected ? 'bg-brand-50 dark:bg-brand-900/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleCourseSelection(id)}
                      className="rounded text-brand-600 focus:ring-brand-500"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white text-sm">
                        {c.code || id}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{c.title || 'Untitled'}</div>
                    </div>
                    <Badge variant="info" size="sm">{c.credits || 0} credits</Badge>
                  </label>
                );
              })}
              {filteredCatalog.length > CATALOG_PAGE_SIZE && (
                <div className="flex items-center justify-between px-4 py-3 text-xs text-slate-500">
                  <span>
                    Showing {(safeCatalogPage - 1) * CATALOG_PAGE_SIZE + 1}-{Math.min(safeCatalogPage * CATALOG_PAGE_SIZE, filteredCatalog.length)} of {filteredCatalog.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setCatalogPage(p => Math.max(1, p - 1))} disabled={safeCatalogPage <= 1}>
                      Previous
                    </Button>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">Page {safeCatalogPage} / {totalCatalogPages}</span>
                    <Button variant="ghost" size="sm" onClick={() => setCatalogPage(p => Math.min(totalCatalogPages, p + 1))} disabled={safeCatalogPage >= totalCatalogPages}>
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Action */}
        <div className="flex justify-end">
          <Button
            variant="primary"
            onClick={handleMountSelected}
            disabled={selectedIds.size === 0}
            icon="fa-solid fa-arrow-right"
          >
            Mount {selectedIds.size} Course{selectedIds.size !== 1 ? 's' : ''} — Assign Tutors
          </Button>
        </div>
      </div>
    );
  }

  if (stage === 'ASSIGN') {
    return (
      <div className="space-y-4">
        {/* Header */}
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <i className="fa-solid fa-user-tie mr-2 text-brand-500" />
                Assign Tutors
                <HelpHint content={`Assign a tutor to each course for ${academicYear} Semester ${semester} — Level ${level}. All courses must have a tutor before saving.`} />
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Pick a tutor for every staged course.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Badge variant={allTutorsAssigned ? 'success' : 'warning'} size="sm">
                {stagedCourses.filter(c => c.tutorId).length}/{stagedCourses.length} assigned
              </Badge>
              <Button variant="ghost" size="sm" onClick={() => setStage('SELECT')} icon="fa-solid fa-arrow-left">
                Back
              </Button>
            </div>
          </div>
        </Card>

        {/* Bulk assign */}
        {tutors.length > 0 && stagedCourses.length > 1 && (
          <Card className="bg-slate-50 dark:bg-slate-800/50">
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Assign all to:</span>
              <select
                onChange={e => { if (e.target.value) handleAssignAllTutor(e.target.value); }}
                defaultValue=""
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
              >
                <option value="" disabled>— Select tutor for all —</option>
                {tutors.map(t => <option key={t.id} value={staffAssignmentId(t)} disabled={!staffAssignmentId(t)}>{t.name} ({t.role})</option>)}
              </select>
            </div>
          </Card>
        )}

        {/* Course table with tutor assignment */}
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-left">
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Course</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Credits</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Type</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Tutor</th>
                  <th className="pb-3 font-bold text-slate-500 uppercase text-xs w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stagedCourses.map(c => (
                  <tr key={c.courseId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{c.code}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px]">{c.title}</div>
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">{c.credits}</td>
                    <td className="py-3 pr-4">
                      <select
                        value={c.type}
                        onChange={e => handleTypeChange(c.courseId, e.target.value as CourseType)}
                        className="px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="CORE">CORE</option>
                        <option value="ELECTIVE">ELECTIVE</option>
                      </select>
                    </td>
                    <td className="py-3 pr-4">
                      <select
                        value={c.tutorId}
                        onChange={e => handleTutorChange(c.courseId, e.target.value)}
                        className={`px-2 py-1.5 border rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white max-w-[180px] ${
                          c.tutorId ? 'border-slate-300 dark:border-slate-600' : 'border-amber-400 dark:border-amber-600'
                        }`}
                      >
                        <option value="">— Select tutor —</option>
                        {tutors.map(t => <option key={t.id} value={staffAssignmentId(t)} disabled={!staffAssignmentId(t)}>{t.name} ({t.role})</option>)}
                      </select>
                    </td>
                    <td className="py-3">
                      <button
                        onClick={() => handleRemoveStaged(c.courseId)}
                        className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                        title="Remove"
                      >
                        <i className="fa-solid fa-xmark text-xs" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Save button */}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setStage('SELECT')}>
            Back to Selection
          </Button>
          <Button
            variant="primary"
            onClick={handleSaveSession}
            disabled={!allTutorsAssigned || saving}
            loading={saving}
            icon="fa-solid fa-floppy-disk"
          >
            Save Session ({stagedCourses.length} course{stagedCourses.length !== 1 ? 's' : ''})
          </Button>
        </div>

        {!allTutorsAssigned && (
          <p className="text-center text-sm text-amber-600 dark:text-amber-400">
            <i className="fa-solid fa-triangle-exclamation mr-1" />
            All courses must have a tutor assigned before saving.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Year/Semester selector */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:flex sm:items-center sm:gap-4 sm:flex-wrap">
            <SessionSelect
              value={selectedSessionId}
              onChange={(id) => {
                setSelectedSessionId(id);
                const first = hookSemesters.find(s => String(s.academicSession) === String(id));
                setSelectedSemesterId(first?.id ?? '');
              }}
              sessions={hookSessions}
              loading={hookSessionLoading && hookSessions.length === 0}
              label="Academic Year"
              helpHint="Pre-selected to the currently active session. Switch to a different session to browse historical mounts."
              className="col-span-2 min-w-0 sm:min-w-[180px]"
            />
            <SemesterSelect
              value={selectedSemesterId}
              onChange={setSelectedSemesterId}
              semesters={hookSemesters}
              filter={{ academicSession: selectedSessionId }}
              loading={hookSessionLoading && hookSemesters.length === 0}
              label="Semester"
              helpHint="Choose a regular or resit semester. Historical semesters are shown read-only."
              className="min-w-0 sm:min-w-[220px]"
            />
            <div className="min-w-0">
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Level</label>
              <select
                value={level}
                onChange={e => setLevel(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
              >
                <option value="100">Level 100 (1st Year)</option>
                <option value="200">Level 200 (2nd Year)</option>
                <option value="300">Level 300 (3rd Year)</option>
                <option value="400">Level 400 (4th Year)</option>
              </select>
            </div>
            <div className="col-span-2 min-w-0">
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Programme</label>
              <select
                value={programmeId}
                onChange={e => setProgrammeId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm sm:min-w-[220px]"
              >
                <option value="">All programmes</option>
                {programmes.map(p => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
                <option value={LEGACY_PROGRAMME_FILTER}>Unassigned / Legacy</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
              {loading && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                  <i className="fa-solid fa-spinner fa-spin text-brand-600" aria-hidden="true" />
                  Refreshing
                </span>
              )}

              <Button
                variant="primary"
                onClick={handleStartSetup}
                disabled={!canMountForProgramme || isReadOnly || !setupUnlocked}
                icon="fa-solid fa-plus-circle"
                title={isReadOnly ? 'Past academic periods are read-only.' : !setupUnlocked ? 'Complete academic year, semester and schedule setup first.' : undefined}
              >
                Setup Courses
              </Button>
            </div>
        </div>
      </Card>

      {loadError && hasLoadedData && (
        <Card className="border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/20">
          <div className="flex items-center justify-between gap-3 text-sm text-red-700 dark:text-red-300">
            <span>{loadError}</span>
            <button type="button" className="font-semibold underline" onClick={loadData}>Retry</button>
          </div>
        </Card>
      )}

      {(isReadOnly || !setupUnlocked) && (
        <Card className={isReadOnly ? 'border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20' : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40'}>
          <div className="flex items-start gap-3 text-sm">
            <i className={`fa-solid ${isReadOnly ? 'fa-clock-rotate-left text-amber-600' : 'fa-lock text-slate-500'} mt-0.5`} />
            <div>
              <p className="font-bold text-slate-800 dark:text-slate-100">
                {isReadOnly ? 'Historical semester view' : 'Waiting for academic setup'}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                {isReadOnly
                  ? 'Mounted courses for this period can be reviewed, but edits, unmounting, tutor changes and registration gates are disabled.'
                  : 'Admin must create the academic year, create the semester and save the registration schedule before department setup starts.'}
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Empty state or table */}
      {currentMounted.length === 0 && !debouncedViewSearch ? (
        <Card>
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-20 h-20 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-6">
              <i className="fa-solid fa-folder-open text-3xl text-slate-400" />
            </div>
            <h3 className="text-lg font-semibold text-slate-700 dark:text-slate-300 mb-2">
              No courses have been mounted for {selectedProgrammeLabel} ? {academicYear} Semester {semester} Level {level} yet.
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mb-6">
              Mount courses from the catalog, assign tutors, and open registration for students.
            </p>
            <Button
              variant="primary"
              onClick={handleStartSetup}
              disabled={!canMountForProgramme || isReadOnly || !setupUnlocked}
              icon="fa-solid fa-plus-circle"
            >
              Setup Courses
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* Search + count */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Active Courses
                {loading && <i className="ml-2 fa-solid fa-spinner fa-spin text-xs text-brand-600" aria-label="Refreshing active courses" />}
                <span className="ml-2 text-sm font-normal text-slate-500">({currentMounted.length})</span>
              </h2>
              {/* Focus chip — visible whenever there's something unassigned to fix,
                  regardless of which tab the operator entered from. */}
              {unassignedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOnlyUnassigned((v) => !v)}
                  aria-pressed={showOnlyUnassigned}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                    showOnlyUnassigned
                      ? 'bg-amber-500 border-amber-500 text-white shadow-sm'
                      : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/20 dark:border-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/30'
                  }`}
                >
                  <i className="fa-solid fa-user-slash text-[10px]" aria-hidden="true" />
                  {showOnlyUnassigned ? 'Showing unassigned' : `${unassignedCount} unassigned`}
                  <HelpHint
                    content={
                      showOnlyUnassigned
                        ? 'Filter is on — only courses without a tutor are shown. Click to show every active course again.'
                        : 'Click to filter the active courses table to just the ones missing a tutor.'
                    }
                  />
                </button>
              )}
            </div>
            <div className="w-full sm:w-64">
              <Input
                type="text"
                placeholder="Search mounted courses..."
                icon="fa-solid fa-magnifying-glass"
                value={viewSearch}
                onChange={e => setViewSearch(e.target.value)}
              />
            </div>
          </div>

          {currentMounted.length > 0 && !isReadOnly && setupUnlocked && (() => {
            const isAllOpen = currentMounted.every(m => m.isRegistrationOpen === true);
            const isSomeOpen = currentMounted.some(m => m.isRegistrationOpen === true);
            
            return (
            <Card className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="max-w-lg">
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                      Batch Registration Controls
                      <HelpHint content="Open or close the course gates shown below. Students can register only when course setup is ready, the semester registration gate is open, and the schedule window allows registration." />
                    </h3>
                    {isAllOpen ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 shadow-[0_0_15px_rgba(16,185,129,0.15)] relative overflow-hidden">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]"></div>
                        <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">All Open</span>
                      </div>
                    ) : isSomeOpen ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 shadow-[0_0_15px_rgba(245,158,11,0.15)]">
                        <div className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shadow-[0_0_8px_rgba(245,158,11,0.8)]"></div>
                        <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">Partially Open</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/20 shadow-[0_0_15px_rgba(243,63,98,0.15)]">
                        <div className="w-1.5 h-1.5 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(243,63,98,0.8)]"></div>
                        <span className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">All Closed</span>
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">Set the deadline and toggle access for all {currentMounted.length} active courses at once.</p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="datetime-local"
                    value={bulkDeadline}
                    onChange={e => setBulkDeadline(e.target.value)}
                    className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white min-w-[200px]"
                  />
                  <Button variant="ghost" size="sm" onClick={() => handleBulkRegistrationUpdate(true)} disabled={processing} icon="fa-solid fa-lock-open">
                    Open All
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleBulkRegistrationUpdate(false)} disabled={processing} icon="fa-solid fa-lock">
                    Close All
                  </Button>
                </div>
              </div>
            </Card>
           );
          })()}

          <Card>
            {currentMounted.length === 0 ? (
              <div className="text-center py-8 text-slate-400">
                <p className="text-sm">No courses match your search.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-left">
                      <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Course</th>
                      <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Programme / Session</th>
                      <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Credits</th>
                      <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Type</th>
                      <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Tutor</th>
                      <th className="pb-3 font-bold text-slate-500 uppercase text-xs w-10">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleMounted.map(m => (
                      <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-slate-900 dark:text-white">{m.courseCode}</div>
                          {m.courseTitle && <div className="text-xs text-slate-500 truncate max-w-[200px]">{m.courseTitle}</div>}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300 min-w-[180px]">
                          <div className="font-semibold">{(m as any).programmeName || selectedProgrammeLabel}</div>
                          <div className="text-slate-500">Level {m.level} • {m.academicYear} Sem {m.semester}</div>
                        </td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">{m.credits}</td>
                        <td className="py-3 pr-4">
                          <Badge variant={m.type === 'CORE' ? 'info' : 'warning'} size="sm">{m.type}</Badge>
                        </td>
                        <td className="py-3 pr-4">
                          <select
                            value={m.tutorId}
                            onChange={e => handleReassignTutor(m.id, e.target.value)}
                            disabled={isReadOnly || !setupUnlocked}
                            className="px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white max-w-[180px]"
                          >
                            <option value="">Unassigned</option>
                            {m.tutorResolved === false && <option value={m.tutorId} disabled>{m.tutorName}</option>}
                            {m.tutorResolved && m.tutorId && !tutors.some(t => staffAssignmentId(t) === m.tutorId) && <option value={m.tutorId} disabled>{m.tutorName}</option>}
                            {tutors.map(t => <option key={t.id} value={staffAssignmentId(t)} disabled={!staffAssignmentId(t)}>{t.name}</option>)}
                          </select>
                        </td>
                        <td className="py-3">
                          {isReadOnly || !setupUnlocked ? (
                            <span className="text-xs text-slate-400">Read-only</span>
                          ) : (
                            <button
                              onClick={() => setUnmountTarget(m)}
                              className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded cursor-pointer"
                              title="Unmount course"
                            >
                              <i className="fa-solid fa-trash-can text-xs" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {currentMounted.length > PAGE_SIZE && (
                  <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
                    <span>
                      Showing {(mountedPage - 1) * PAGE_SIZE + 1}-{Math.min(mountedPage * PAGE_SIZE, currentMounted.length)} of {currentMounted.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setMountedPage(p => Math.max(1, p - 1))} disabled={mountedPage <= 1}>
                        Previous
                      </Button>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">Page {mountedPage} / {totalMountedPages}</span>
                      <Button variant="ghost" size="sm" onClick={() => setMountedPage(p => Math.min(totalMountedPages, p + 1))} disabled={mountedPage >= totalMountedPages}>
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>
        </>
      )}

      <ConfirmDialog
        isOpen={!!unmountTarget}
        onConfirm={handleUnmount}
        onCancel={() => setUnmountTarget(null)}
        title="Unmount Course"
        message={`Remove ${unmountTarget?.courseCode || ''} from ${academicYear} Semester ${semester}? This will delete the course offering and any related registrations.`}
        variant="danger"
        confirmLabel="Unmount"
      />
    </div>
  );
};

export default AdminCourseMounting;
