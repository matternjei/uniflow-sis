"""
Seed minimal prerequisites for the live workflow trace.

Creates/updates:
  - AcademicConfig(academic_year='2025/2026', semester='1', is_open=True, fee_gate_open=True)
  - SystemFeatureFlag('fee_gate_enabled', enabled=True)
  - StudentBill(maria, semester_id='2025_2026_1', status='PAID', balance=0)

Also cleans prior trace remnants (CourseOffering/CourseRegistration/
AcademicResult/GpaSnapshot) so the trace runs deterministically.

Run:
  cd backend && source venv/bin/activate && python3 seed_trace.py
"""
import os, django
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "uniflow.settings")
django.setup()

from decimal import Decimal
from api.models.academics import AcademicConfig, AcademicSession, Semester, CourseOffering, CourseRegistration, Course
from api.models.students import StudentProfile
from api.models.results import AcademicResult, GpaSnapshot, TutorAssessment
from api.models.finance import StudentBill
from api.models.system import SystemFeatureFlag

SEMESTER_ID = "2025_2026_1"
ACADEMIC_YEAR = "2025/2026"
SEMESTER_NUM = "1"

cfg, created = AcademicConfig.objects.update_or_create(
    academic_year=ACADEMIC_YEAR,
    semester=SEMESTER_NUM,
    defaults={"is_open": True, "fee_gate_open": True},
)
print(f"AcademicConfig {ACADEMIC_YEAR} sem {SEMESTER_NUM}: {'created' if created else 'updated'} is_open={cfg.is_open} fee_gate_open={cfg.fee_gate_open}")

flag, _ = SystemFeatureFlag.objects.update_or_create(
    key="fee_gate_enabled", defaults={"enabled": True}
)
print(f"Flag fee_gate_enabled: {flag.enabled}")

maria = StudentProfile.objects.filter(user__email="maria@ntcbolga.edu").first()
if not maria:
    raise SystemExit("Maria StudentProfile not found")
print(f"Maria: id={maria.id} student_id={maria.student_id} pr_year={maria.current_programme_year}")

bill, bcreated = StudentBill.objects.update_or_create(
    student=maria,
    semester_id=SEMESTER_ID,
    defaults={
        "status": "PAID",
        "total_amount": Decimal("0"),
        "paid_amount": Decimal("0"),
        "outstanding_amount": Decimal("0"),
    },
)
print(f"StudentBill maria @ {SEMESTER_ID}: {'created' if bcreated else 'updated'} status={bill.status}")

# Clean prior trace remnants (course id=6, maria) so runs are deterministic
course6 = Course.objects.filter(id=6).first()
if course6:
    n_results = AcademicResult.objects.filter(course_code=course6.code, student=maria).delete()
    n_snaps = GpaSnapshot.objects.filter(student=maria).delete()
    n_regs = CourseRegistration.objects.filter(student=maria, offering__course_id=6).delete()
    n_offerings = CourseOffering.objects.filter(course_id=6).delete()
    n_evals = TutorAssessment.objects.filter(student=maria, course_id=course6.code).delete()
    print(f"Cleanup — results:{n_results[0]} snaps:{n_snaps[0]} regs:{n_regs[0]} offerings:{n_offerings[0]} evals:{n_evals[0]}")

# Also ensure active session exists for 2025/2026
session_2526 = AcademicSession.objects.filter(label="2025/2026").first()
sem_2526_1 = None
if session_2526:
    sem_2526_1 = Semester.objects.filter(
        academic_session=session_2526, semester_number=1, semester_type="REGULAR"
    ).first()
print(f"Session 2025/2026 id={session_2526.id if session_2526 else None}")
print(f"Semester 2025/2026 sem 1 id={sem_2526_1.id if sem_2526_1 else None} label={sem_2526_1.label if sem_2526_1 else None}")
print("SEED OK")
