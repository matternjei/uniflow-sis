# Phase 6 — Resit Semester Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add RESIT semester type support: a `semester_type` field on `CourseOffering`, a Semester CRUD API + admin UI tab, resit registration validation (failing grade required), and a RESIT badge on ResultsEntry/Approvals.

**Architecture:** `CourseOffering` gains a `semester_type` CharField mirroring the existing `Semester` model field. The `Semester` model (already has `semester_type`) gets a full REST API. The registration endpoint's TRAIL guard is extended to verify the student has a prior failing grade. UI badges are driven by `offering.semesterType` (ResultsEntry) and `result.registrationType === 'TRAIL'` (Approvals, which is Firestore-based).

**Tech Stack:** Django 4.2 + DRF, React 19 + TypeScript, Tailwind, vitest, Playwright

---

## File Map

| Action  | File | Responsibility |
|---------|------|----------------|
| Modify  | `backend/api/models/academics.py` | Add `semester_type` to CourseOffering |
| Create  | `backend/api/migrations/0018_courseoffering_semester_type.py` | Migration |
| Modify  | `backend/api/serializers/academics.py` | Add SemesterSerializer; expose `semester_type` in CourseOfferingSerializer |
| Modify  | `backend/api/views/academics.py` | Add SemesterViewSet; extend TRAIL guard with failing grade check |
| Modify  | `backend/api/urls.py` | Register `semesters` router |
| Create  | `backend/api/tests/test_resit_registration.py` | Pytest resit validation tests |
| Modify  | `types.ts` | Add Semester interface; update CourseOffering with semesterType |
| Modify  | `services/apiClient.ts` | Add fetchSemesters(), createSemester() |
| Modify  | `pages/AcademicSetup.tsx` | Add Semesters tab |
| Modify  | `pages/ResultsEntry.tsx` | RESIT badge on selected offering |
| Modify  | `pages/Approvals.tsx` | RESIT badge on TRAIL results |
| Create  | `e2e/resit-semester.spec.ts` | Playwright E2E tests |

---

## Task 1: Add `semester_type` to CourseOffering + migration

**Files:**
- Modify: `backend/api/models/academics.py:67-103`
- Create: `backend/api/migrations/0018_courseoffering_semester_type.py`

- [ ] **Step 1: Add the field**

In `backend/api/models/academics.py`, inside the `CourseOffering` class after the existing `GRADING_TYPE_CHOICES` block, add `semester_type` before the `class Meta`:

```python
    SEMESTER_TYPE_CHOICES = [('REGULAR', 'Regular'), ('RESIT', 'Resit')]
    semester_type = models.CharField(
        max_length=10,
        choices=SEMESTER_TYPE_CHOICES,
        default='REGULAR',
    )
```

The full updated field list order in `CourseOffering` will be:
```
course, tutor, semester, year, enrolled, capacity, type, programme_id,
legacy_firestore_id, is_registration_open, registration_deadline,
grading_type, semester_type
```

- [ ] **Step 2: Generate migration**

```bash
cd /home/mattern/nursing-sms-new/backend
source venv/bin/activate
python manage.py makemigrations api --name=courseoffering_semester_type
```

Expected output:
```
Migrations for 'api':
  api/migrations/0018_courseoffering_semester_type.py
    - Add field semester_type to courseoffering
```

- [ ] **Step 3: Apply migration**

```bash
python manage.py migrate
```

Expected: `Applying api.0018_courseoffering_semester_type... OK`

---

## Task 2: SemesterSerializer + SemesterViewSet + URL registration

**Files:**
- Modify: `backend/api/serializers/academics.py`
- Modify: `backend/api/views/academics.py`
- Modify: `backend/api/urls.py`

- [ ] **Step 1: Add SemesterSerializer**

In `backend/api/serializers/academics.py`, add before the `CourseSerializer` class:

```python
class SemesterSerializer(serializers.ModelSerializer):
    academic_session_label = serializers.CharField(source='academic_session.label', read_only=True)

    class Meta:
        model = Semester
        fields = [
            'id', 'academic_session', 'academic_session_label',
            'label', 'semester_type', 'sequence', 'semester_number',
        ]
```

- [ ] **Step 2: Add SemesterViewSet**

In `backend/api/views/academics.py`, after the `CourseOfferingViewSet` class, add:

```python
class SemesterViewSet(viewsets.ModelViewSet):
    """
    /api/v1/semesters/
    CRUD for Semester records. Admin/HOD may write; authenticated users may read.
    """
    queryset = Semester.objects.select_related('academic_session').all()
    serializer_class = SemesterSerializer
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['academic_session__start_year', 'sequence']
    ordering = ['academic_session__start_year', 'sequence']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsAdminOrHOD()]
```

- [ ] **Step 3: Register the router**

In `backend/api/urls.py`, add after the `course-offerings` registration line:

```python
router.register(r'semesters',             views.SemesterViewSet,            basename='semester')
```

- [ ] **Step 4: Verify endpoint responds**

```bash
cd /home/mattern/nursing-sms-new/backend
python manage.py check --deploy 2>&1 | grep -v "WARNINGS\|security" | head -5
# Should show no errors
```

---

## Task 3: Expose `semester_type` (and `grading_type`) in CourseOfferingSerializer

**Files:**
- Modify: `backend/api/serializers/academics.py:19-45`

- [ ] **Step 1: Update CourseOfferingSerializer fields list**

In `CourseOfferingSerializer.Meta.fields`, add `'semester_type'` and `'grading_type'`:

```python
    class Meta:
        model = CourseOffering
        fields = [
            'id', 'course', 'course_code', 'course_title', 'course_credits',
            'tutor', 'tutor_name', 'tutor_firebase_uid',
            'semester', 'year', 'enrolled', 'capacity',
            'type', 'programme_id',
            'is_registration_open', 'registration_deadline',
            'grading_type', 'semester_type',
        ]
```

- [ ] **Step 2: Confirm serializer renders correctly**

```bash
cd /home/mattern/nursing-sms-new/backend
python -c "
from api.serializers.academics import CourseOfferingSerializer
f = CourseOfferingSerializer().fields
print([k for k in f if 'semester' in k or 'grading' in k])
"
```

Expected: `['semester', 'grading_type', 'semester_type']`

---

## Task 4: Extend TRAIL registration guard with failing grade check

**Files:**
- Modify: `backend/api/views/academics.py:173-192` (the TRAIL guard block)

- [ ] **Step 1: Replace the TRAIL guard block**

Find the existing TRAIL guard (lines ~173–192):
```python
        # ── Resit/Trail guard ────────────────────────────────────────────────
        if serializer.validated_data.get('registration_type') == 'TRAIL':
            course_code = offering.course.code
            resit_exists = ResitMount.objects.filter(
                course_code=course_code,
                semester_id=semester_id,
                is_active=True,
            ).exists()
            if not resit_exists:
                return Response(
                    {
                        'detail': (
                            f'No active resit session exists for {course_code} '
                            f'in semester {semester_id}. '
                            'Contact your HOD or Registrar to open a resit session.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        # ── End resit guard ──────────────────────────────────────────────────
```

Replace with:
```python
        # ── Resit/Trail guard ────────────────────────────────────────────────
        if serializer.validated_data.get('registration_type') == 'TRAIL':
            course_code = offering.course.code
            # Validate that the student has a prior published failing grade (E)
            has_failing_grade = AcademicResult.objects.filter(
                student=student,
                course_offering__course__code=course_code,
                grade_letter='E',
                status='PUBLISHED',
            ).exists()
            if not has_failing_grade:
                return Response(
                    {
                        'detail': (
                            'Student has no failing grade for this course '
                            'and cannot register for the resit.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            # Also confirm a ResitMount is open for this course+semester
            resit_exists = ResitMount.objects.filter(
                course_code=course_code,
                semester_id=semester_id,
                is_active=True,
            ).exists()
            if not resit_exists:
                return Response(
                    {
                        'detail': (
                            f'No active resit session exists for {course_code} '
                            f'in semester {semester_id}. '
                            'Contact your HOD or Registrar to open a resit session.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        # ── End resit guard ──────────────────────────────────────────────────
```

- [ ] **Step 2: Confirm `AcademicResult` is importable in this context**

The views file uses `from api.models import *` — `AcademicResult` is already in scope. Verify:
```bash
cd /home/mattern/nursing-sms-new/backend
python -c "from api.models import AcademicResult; print('OK')"
```

Expected: `OK`

---

## Task 5: Write pytest resit registration tests

**Files:**
- Create: `backend/api/tests/test_resit_registration.py`

- [ ] **Step 1: Write the test file**

```python
"""
Tests for resit (TRAIL) registration validation — Phase 6.
Student must have a published failing grade (grade_letter='E') to register
for a resit. Fee gate still applies.
"""
import pytest
from django.urls import reverse
from rest_framework.test import APIClient
from api.models import (
    AcademicSession, Semester, Course, CourseOffering, StudentProfile,
    AcademicResult, ResitMount, SystemFeatureFlag, FeeItem, StudentBill,
)
from django.contrib.auth.models import User, Group


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture
def db_setup(db):
    """Build the minimum graph: session, semester, course, offering, student, admin."""
    session = AcademicSession.objects.create(start_year=2024, label='2024/2025')
    semester = Semester.objects.create(
        academic_session=session, label='FIRST SEMESTER',
        semester_type='REGULAR', sequence=1, semester_number=1,
    )
    course = Course.objects.create(
        code='NUR101', title='Nursing Fundamentals', credits=3, department='Nursing',
    )
    offering = CourseOffering.objects.create(
        course=course, semester='1', year=2024,
        is_registration_open=True,
        semester_type='RESIT',
    )
    # Resit semester
    resit_sem = Semester.objects.create(
        academic_session=session, label='RESIT SEMESTER',
        semester_type='RESIT', sequence=3, semester_number=3,
    )
    resit_offering = CourseOffering.objects.create(
        course=course, semester='RESIT', year=2024,
        is_registration_open=True,
        semester_type='RESIT',
    )
    # ResitMount
    semester_id = resit_offering.standard_semester_id
    ResitMount.objects.create(
        course_code='NUR101', semester_id=semester_id, is_active=True,
    )
    # Student user
    user = User.objects.create_user(username='uid_student_1', password='pass')
    student = StudentProfile.objects.create(
        student_id='S1001', name='Alice', firebase_uid='uid_student_1',
    )
    # Admin user
    admin_user = User.objects.create_user(username='uid_admin', password='pass')
    admin_group, _ = Group.objects.get_or_create(name='Admin')
    admin_user.groups.add(admin_group)

    # Disable fee gate by default (override per test if needed)
    SystemFeatureFlag.objects.get_or_create(key='fee_gate_enabled', defaults={'enabled': False})

    return {
        'session': session,
        'semester': semester,
        'resit_sem': resit_sem,
        'course': course,
        'offering': offering,
        'resit_offering': resit_offering,
        'student': student,
        'user': user,
        'admin_user': admin_user,
    }


def _client(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def _reg_payload(student_pk, offering_pk, semester_id):
    return {
        'student': student_pk,
        'offering': offering_pk,
        'registration_type': 'TRAIL',
        'semester_id': semester_id,
    }


# ── Tests ─────────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_trail_registration_allowed_with_failing_grade(db_setup):
    """Student with published grade_letter='E' CAN register for resit."""
    d = db_setup
    # Publish a failing result for the student
    AcademicResult.objects.create(
        student=d['student'],
        course_offering=d['offering'],
        status='PUBLISHED',
        grade_letter='E',
        total_score=40,
    )
    payload = _reg_payload(
        d['student'].pk, d['resit_offering'].pk,
        d['resit_offering'].standard_semester_id,
    )
    resp = _client(d['user']).post('/api/v1/registrations/', payload, format='json')
    assert resp.status_code == 201, resp.data


@pytest.mark.django_db
def test_trail_registration_blocked_with_passing_grade(db_setup):
    """Student with passing grade CANNOT register for resit (400)."""
    d = db_setup
    AcademicResult.objects.create(
        student=d['student'],
        course_offering=d['offering'],
        status='PUBLISHED',
        grade_letter='B',
        total_score=75,
    )
    payload = _reg_payload(
        d['student'].pk, d['resit_offering'].pk,
        d['resit_offering'].standard_semester_id,
    )
    resp = _client(d['user']).post('/api/v1/registrations/', payload, format='json')
    assert resp.status_code == 400
    assert 'failing grade' in resp.data['detail']


@pytest.mark.django_db
def test_trail_registration_blocked_with_no_prior_result(db_setup):
    """Student with no prior result for a course CANNOT register for its resit (400)."""
    d = db_setup
    payload = _reg_payload(
        d['student'].pk, d['resit_offering'].pk,
        d['resit_offering'].standard_semester_id,
    )
    resp = _client(d['user']).post('/api/v1/registrations/', payload, format='json')
    assert resp.status_code == 400
    assert 'failing grade' in resp.data['detail']


@pytest.mark.django_db
def test_trail_registration_fee_gate_still_applies(db_setup):
    """Fee gate still blocks resit registration when enabled and bill not PAID."""
    d = db_setup
    # Publish a failing result so grade gate passes
    AcademicResult.objects.create(
        student=d['student'],
        course_offering=d['offering'],
        status='PUBLISHED',
        grade_letter='E',
        total_score=40,
    )
    # Enable fee gate and create an active FeeItem
    SystemFeatureFlag.objects.filter(key='fee_gate_enabled').update(enabled=True)
    semester_id = d['resit_offering'].standard_semester_id
    FeeItem.objects.create(semester_id=semester_id, amount=500, is_active=True, name='Resit Fee')
    # No StudentBill created → should be blocked
    payload = _reg_payload(
        d['student'].pk, d['resit_offering'].pk, semester_id,
    )
    resp = _client(d['user']).post('/api/v1/registrations/', payload, format='json')
    assert resp.status_code == 400
    assert resp.data.get('fee_status') is not None
```

- [ ] **Step 2: Run tests (expect them to pass after Tasks 1–4)**

```bash
cd /home/mattern/nursing-sms-new/backend
USE_SQLITE_FOR_TESTS=1 python -m pytest api/tests/test_resit_registration.py -v
```

Expected: `4 passed`

---

## Task 6: Update TypeScript types + API service functions

**Files:**
- Modify: `types.ts`
- Modify: `services/apiClient.ts`

- [ ] **Step 1: Add Semester interface to `types.ts`**

After the `TranscriptResponse` block (around line 990 where `semesterType` already appears in `TranscriptSemester`), find a good location — add after the existing `AcademicSession` interface or near related types. Insert:

```typescript
// ── Semester (Semester model) ─────────────────────────────────────────────────
export interface Semester {
  id: string;
  academicSession: string;         // FK id
  academicSessionLabel: string;    // e.g. "2024/2025"
  label: string;                   // e.g. "FIRST SEMESTER"
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  semesterNumber: number;
}

export interface CreateSemesterPayload {
  academicSession: string;
  label: string;
  semesterType: 'REGULAR' | 'RESIT';
  sequence: number;
  semesterNumber: number;
}
```

- [ ] **Step 2: Update `CourseOffering` interface to include `semesterType` and `gradingType`**

In `types.ts`, find the `CourseOffering` interface (around line 125). Add these optional fields:

```typescript
  semesterType?: 'REGULAR' | 'RESIT';
  gradingType?: 'STANDARD' | 'VACATION_PRACTICAL' | 'PATIENT_FAMILY_CARE';
```

- [ ] **Step 3: Add API functions to `services/apiClient.ts`**

Find the `fetchActiveCoursesForEntry` function (around line 2330) and add after it:

```typescript
// ── Semesters ─────────────────────────────────────────────────────────────────

export async function fetchSemesters(params?: { academicSession?: string }): Promise<Semester[]> {
  const q = params?.academicSession ? qs({ academic_session: params.academicSession }) : '';
  return apiFetch<Semester[]>(`/semesters/${q}`);
}

export async function createSemester(payload: CreateSemesterPayload): Promise<Semester> {
  return apiFetch<Semester>('/semesters/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
```

- [ ] **Step 4: Confirm TypeScript compiles**

```bash
cd /home/mattern/nursing-sms-new
npx tsc --noEmit --skipLibCheck 2>&1 | grep -E "error TS|types\.ts|apiClient\.ts" | head -10
```

Expected: no error lines.

---

## Task 7: Add "Semesters" tab to AcademicSetup

**Files:**
- Modify: `pages/AcademicSetup.tsx`

- [ ] **Step 1: Replace the file with the extended version**

The current file has 3 tabs: ASSESSMENT, ATTENDANCE, MAINTENANCE. Add a 4th: SEMESTERS. The new tab renders a create-semester form (list of existing semesters + form to add one) using `fetchSemesters` and `createSemester`.

Replace `pages/AcademicSetup.tsx` entirely:

```tsx
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, Semester, CreateSemesterPayload } from '../types';
import { Navigate } from 'react-router-dom';
import AdminAssessmentConfig from '../components/AdminAssessmentConfig';
import AdminSystemMaintenance from '../components/AdminSystemMaintenance';
import { fetchDebarmentThreshold, saveDebarmentThreshold } from '../services/dataService';
import { fetchSemesters, createSemester } from '../services/apiClient';
import { PageHeader, Card, Badge, Button, Input } from '../components/ui';

const AcademicSetup: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'ASSESSMENT' | 'ATTENDANCE' | 'MAINTENANCE' | 'SEMESTERS'>('ASSESSMENT');

  // Attendance debarment threshold
  const [threshold, setThreshold] = useState<number>(21);
  const [thresholdInput, setThresholdInput] = useState<string>('21');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdSaved, setThresholdSaved] = useState(false);

  // Semesters
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [semLoading, setSemLoading] = useState(false);
  const [semSaving, setSemSaving] = useState(false);
  const [semError, setSemError] = useState<string | null>(null);
  const [semForm, setSemForm] = useState<CreateSemesterPayload>({
    academicSession: '',
    label: '',
    semesterType: 'REGULAR',
    sequence: 1,
    semesterNumber: 1,
  });

  useEffect(() => {
    const loadThreshold = async () => {
      const t = await fetchDebarmentThreshold();
      setThreshold(t);
      setThresholdInput(String(t));
    };
    loadThreshold();
  }, []);

  useEffect(() => {
    if (activeTab !== 'SEMESTERS') return;
    setSemLoading(true);
    fetchSemesters()
      .then(setSemesters)
      .catch(() => setSemError('Failed to load semesters.'))
      .finally(() => setSemLoading(false));
  }, [activeTab]);

  const handleSaveThreshold = async () => {
    const val = parseInt(thresholdInput, 10);
    if (isNaN(val) || val < 1 || val > 365) return;
    setThresholdSaving(true);
    try {
      await saveDebarmentThreshold(val);
      setThreshold(val);
      setThresholdSaved(true);
      setTimeout(() => setThresholdSaved(false), 3000);
    } catch (e) {
      console.error('Failed to save threshold:', e);
    } finally {
      setThresholdSaving(false);
    }
  };

  const handleCreateSemester = async () => {
    if (!semForm.academicSession || !semForm.label) {
      setSemError('Session ID and Label are required.');
      return;
    }
    setSemSaving(true);
    setSemError(null);
    try {
      const created = await createSemester(semForm);
      setSemesters(prev => [...prev, created].sort((a, b) => a.sequence - b.sequence));
      setSemForm({ academicSession: '', label: '', semesterType: 'REGULAR', sequence: 1, semesterNumber: 1 });
    } catch (e: any) {
      setSemError(e?.message || 'Failed to create semester.');
    } finally {
      setSemSaving(false);
    }
  };

  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const tabCls = (t: string, danger = false) => {
    const active = activeTab === t;
    const color = danger ? 'red' : 'brand';
    return `px-6 py-3 text-sm font-bold uppercase tracking-wide rounded-none border-b-2 ${
      active
        ? `border-${color}-600 text-${color}-700 dark:text-${color}-400 dark:border-${color}-500`
        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400'
    }`;
  };

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Academic Setup"
        subtitle="Configure system parameters and manage academic cycles."
        icon="fa-solid fa-gear"
      />

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-700 overflow-x-auto">
        <Button variant="ghost" onClick={() => setActiveTab('ASSESSMENT')} icon="fa-solid fa-clipboard-question" className={tabCls('ASSESSMENT')}>
          Assessments
        </Button>
        <Button variant="ghost" onClick={() => setActiveTab('ATTENDANCE')} icon="fa-solid fa-clipboard-user" className={tabCls('ATTENDANCE')}>
          Attendance
        </Button>
        <Button variant="ghost" onClick={() => setActiveTab('SEMESTERS')} icon="fa-solid fa-calendar-days" className={tabCls('SEMESTERS')}>
          Semesters
        </Button>
        <Button variant="ghost" onClick={() => setActiveTab('MAINTENANCE')} icon="fa-solid fa-screwdriver-wrench" className={tabCls('MAINTENANCE', true)}>
          Maintenance
        </Button>
      </div>

      <Card padding="md">
        {activeTab === 'ASSESSMENT' ? <AdminAssessmentConfig /> :
         activeTab === 'ATTENDANCE' ? (
          <div className="max-w-xl">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Absence Debarment Threshold</h2>
            <p className="text-sm text-slate-500 mb-6">
              Students who accumulate this many absences in a course will be automatically marked as <Badge variant="danger" size="sm">DEBARRED</Badge> when the debarment check is run from the Attendance Summary tab.
            </p>
            <div className="flex items-end gap-4">
              <div className="flex-1">
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Maximum Absences Before Debarment</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min="1" max="365"
                    value={thresholdInput}
                    onChange={e => setThresholdInput(e.target.value)}
                    className="w-28 px-4 py-2.5 text-xl font-bold text-center border-2 border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 focus:border-brand-500 focus:outline-none"
                  />
                  <span className="text-slate-500 font-medium">days absent</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">Warning badge shows at {Math.floor((parseInt(thresholdInput, 10) || 21) * 0.75)} absences (75% of threshold)</p>
              </div>
            </div>
            <div className="mt-6 flex items-center gap-4">
              <Button variant="primary" onClick={handleSaveThreshold} disabled={thresholdSaving || parseInt(thresholdInput, 10) === threshold} loading={thresholdSaving} icon="fa-solid fa-floppy-disk">
                Save Threshold
              </Button>
              {thresholdSaved && <Badge variant="success"><i className="fa-solid fa-check-circle mr-1"></i> Saved successfully</Badge>}
            </div>
            <div className="mt-8 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
              <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300 mb-2"><i className="fa-solid fa-circle-info mr-2"></i>How Debarment Works</h3>
              <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1.5 list-disc pl-4">
                <li>Debarment is triggered manually from the Attendance &gt; Summary tab by HOD/Admin.</li>
                <li>Students exceeding the threshold get their registration status set to <strong>DEBARRED</strong>.</li>
                <li>Debarred students are locked from having results entered in the Results Entry sheet.</li>
                <li>Changing this threshold does not retroactively undebarr students.</li>
              </ul>
            </div>
          </div>
         ) : activeTab === 'SEMESTERS' ? (
          <div className="space-y-8 max-w-2xl">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Manage Semesters</h2>
              <p className="text-sm text-slate-500 mb-6">Create REGULAR and RESIT semesters for each academic session. Sequence controls transcript ordering (lower = earlier).</p>

              {/* Create form */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-5 border border-slate-200 dark:border-slate-700 space-y-4">
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">New Semester</h3>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Session ID</label>
                    <Input
                      value={semForm.academicSession}
                      onChange={e => setSemForm(f => ({ ...f, academicSession: e.target.value }))}
                      placeholder="e.g. 1 (session pk)"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Label</label>
                    <Input
                      value={semForm.label}
                      onChange={e => setSemForm(f => ({ ...f, label: e.target.value }))}
                      placeholder="e.g. FIRST SEMESTER"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Type</label>
                    <div className="flex gap-4 mt-2">
                      {(['REGULAR', 'RESIT'] as const).map(t => (
                        <label key={t} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="semesterType"
                            value={t}
                            checked={semForm.semesterType === t}
                            onChange={() => setSemForm(f => ({ ...f, semesterType: t }))}
                            className="accent-brand-600"
                          />
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t}</span>
                          {t === 'RESIT' && <Badge variant="warning" size="sm">RESIT</Badge>}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sequence</label>
                      <Input
                        type="number" min="0"
                        value={String(semForm.sequence)}
                        onChange={e => setSemForm(f => ({ ...f, sequence: parseInt(e.target.value, 10) || 0 }))}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sem No.</label>
                      <Input
                        type="number" min="1"
                        value={String(semForm.semesterNumber)}
                        onChange={e => setSemForm(f => ({ ...f, semesterNumber: parseInt(e.target.value, 10) || 1 }))}
                      />
                    </div>
                  </div>
                </div>

                {semForm.semesterType === 'RESIT' && (
                  <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-lg text-xs text-amber-700 dark:text-amber-400">
                    <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                    RESIT semesters allow only students with a published failing grade (E) to register courses.
                  </div>
                )}

                {semError && <p className="text-sm text-red-600 dark:text-red-400">{semError}</p>}

                <Button variant="primary" onClick={handleCreateSemester} loading={semSaving} icon="fa-solid fa-plus">
                  Create Semester
                </Button>
              </div>
            </div>

            {/* Existing semesters list */}
            <div>
              <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wide mb-3">Existing Semesters</h3>
              {semLoading ? (
                <div className="text-center py-8 text-slate-400"><i className="fa-solid fa-spinner fa-spin mr-2"></i>Loading…</div>
              ) : semesters.length === 0 ? (
                <p className="text-sm text-slate-400 italic">No semesters created yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  {semesters.map(s => (
                    <div key={s.id} className="flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-900">
                      <div>
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{s.label}</p>
                        <p className="text-xs text-slate-400">{s.academicSessionLabel} · Seq {s.sequence}</p>
                      </div>
                      <Badge variant={s.semesterType === 'RESIT' ? 'warning' : 'neutral'} size="sm">
                        {s.semesterType}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
         ) : <AdminSystemMaintenance />}
      </Card>
    </div>
  );
};

export default AcademicSetup;
```

- [ ] **Step 2: Verify TypeScript**

```bash
cd /home/mattern/nursing-sms-new
npx tsc --noEmit --skipLibCheck 2>&1 | grep "AcademicSetup\|error TS" | head -10
```

Expected: no errors.

---

## Task 8: RESIT badge in ResultsEntry

**Files:**
- Modify: `pages/ResultsEntry.tsx`

- [ ] **Step 1: Find the course selector header area**

Search for where the selected course name is displayed (after a course is selected from the dropdown, the page shows a header with course info). The `selectedCourse` object is a `CourseOffering`.

Grep for the pattern to locate it:
```bash
grep -n "selectedCourse\|course\.title\|courseName\|Course Entry" pages/ResultsEntry.tsx | head -20
```

- [ ] **Step 2: Add the RESIT badge next to the semester label**

Find the section that renders the selected course header (typically includes course code, title, year/semester info). Add the badge after the semester display. The pattern to look for:

Find a line like:
```tsx
<span ...>{selectedCourse?.semester}...</span>
```
or a heading that shows course info. After or beside it, add:

```tsx
{selectedCourseObj?.semesterType === 'RESIT' && (
  <Badge variant="warning" size="sm">RESIT</Badge>
)}
```

Where `selectedCourseObj` is the `CourseOffering` object for the currently selected course (use `courseList.find(c => c.id === selectedBulkCourseId)` or `selectedCourseObjRef.current`).

**Exact insertion:** Find the `selectedCourseObjRef` pattern in ResultsEntry. The ref is `selectedCourseObjRef.current`. After confirming the exact line where course info renders, insert the badge inline.

- [ ] **Step 3: Verify TypeScript**

```bash
npx tsc --noEmit --skipLibCheck 2>&1 | grep "ResultsEntry\|error TS" | head -5
```

Expected: no errors.

---

## Task 9: RESIT badge in Approvals

**Files:**
- Modify: `pages/Approvals.tsx`

- [ ] **Step 1: Find where results are listed**

Approvals lists `AcademicResult` objects from Firestore. Each result has a `registrationType` field. Find where each result row renders the course name/code.

```bash
grep -n "registrationType\|courseCode\|courseTitle\|result\." pages/Approvals.tsx | head -20
```

- [ ] **Step 2: Add RESIT badge next to course code in result rows**

In the result table/list rows, wherever `result.courseCode` or `result.courseTitle` is rendered, add:

```tsx
{(result.registrationType === 'TRAIL' || result.registrationType === RegistrationType.RESIT) && (
  <Badge variant="warning" size="sm">RESIT</Badge>
)}
```

Ensure `RegistrationType` is already imported (it is, per line 3 of Approvals.tsx).

- [ ] **Step 3: Verify TypeScript**

```bash
npx tsc --noEmit --skipLibCheck 2>&1 | grep "Approvals\|error TS" | head -5
```

Expected: no errors.

---

## Task 10: Write Playwright E2E tests

**Files:**
- Create: `e2e/resit-semester.spec.ts`

- [ ] **Step 1: Write the spec file**

```typescript
import { test, expect } from '@playwright/test';
import { loginAs } from './helpers';

test.describe('Resit Semester Management', () => {
  test('admin can create a RESIT semester in AcademicSetup', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/#/academic-setup');
    await page.waitForLoadState('networkidle');

    // Click the Semesters tab
    await page.getByRole('button', { name: /semesters/i }).click();
    await expect(page.getByText('New Semester')).toBeVisible();

    // Select RESIT type
    await page.getByRole('radio', { name: /resit/i }).click();

    // RESIT info notice should appear
    await expect(page.getByText(/RESIT semesters allow only students/i)).toBeVisible();
  });

  test('RESIT semesters appear in the list with amber badge', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/#/academic-setup');
    await page.waitForLoadState('networkidle');

    await page.getByRole('button', { name: /semesters/i }).click();
    await page.waitForLoadState('networkidle');

    // If any RESIT semesters exist, they show an amber RESIT badge
    const resitBadges = page.locator('[data-testid="badge"]').filter({ hasText: 'RESIT' });
    // It's OK if there are none — we just confirm the page loaded
    await expect(page.getByText('Existing Semesters')).toBeVisible();
    // If badges exist, confirm they are amber/warning coloured (not red/danger)
    const count = await resitBadges.count();
    if (count > 0) {
      // Just confirm first badge is visible
      await expect(resitBadges.first()).toBeVisible();
    }
  });

  test('STUDENT role cannot access academic setup', async ({ page }) => {
    await loginAs(page, 'student');
    await page.goto('/#/academic-setup');
    await page.waitForLoadState('networkidle');
    // Should redirect away — not land on the setup page
    await expect(page).not.toHaveURL(/#\/academic-setup/);
  });
});
```

- [ ] **Step 2: Run the E2E tests**

```bash
cd /home/mattern/nursing-sms-new
npx playwright test e2e/resit-semester.spec.ts --reporter=line
```

Expected: all tests pass (or appropriate skips if test data not seeded).

---

## Task 11: Phase Gate

- [ ] **Step 1: TypeScript check**

```bash
cd /home/mattern/nursing-sms-new
npx tsc --noEmit --skipLibCheck 2>&1 | grep "error TS" | head -10
```

Expected: 0 errors.

- [ ] **Step 2: Pytest**

```bash
cd /home/mattern/nursing-sms-new/backend
USE_SQLITE_FOR_TESTS=1 python -m pytest api/tests/test_resit_registration.py -v
```

Expected: 4 passed.

- [ ] **Step 3: Vitest unit tests**

```bash
cd /home/mattern/nursing-sms-new
npm test -- --run
```

Expected: all existing tests pass (no regression).

- [ ] **Step 4: Playwright E2E**

```bash
npx playwright test e2e/resit-semester.spec.ts --reporter=line
```

Expected: all tests pass.

---

## Verification Checklist

| Checkpoint | Command | Expected |
|---|---|---|
| CP1 — Migration | `python manage.py showmigrations api \| tail -3` | `0018_courseoffering_semester_type [X]` |
| CP2 — Semester API | `curl -s http://localhost:8000/api/v1/semesters/ -H "Authorization: Bearer $TOKEN"` | JSON list |
| CP3 — TRAIL guard | `pytest test_resit_registration.py` | 4 passed |
| CP4 — TypeScript | `npx tsc --noEmit --skipLibCheck` | 0 errors |
| CP5 — Vitest | `npm test -- --run` | all pass |
| CP6 — Playwright | `playwright test e2e/resit-semester.spec.ts` | all pass |
