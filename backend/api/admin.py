from django.contrib import admin
from django.db import router, transaction
from django.apps import apps
from django.utils.translation import gettext_lazy as _
from api.models import StudentProfile, CourseRegistration, AcademicResult, TutorAssessment
from api.services.result_service import ResultService

# 1. Custom Setup for Students
@admin.register(StudentProfile)
class StudentProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'nmc_index_number', 'admission_number', 'department')
    search_fields = ('user__username', 'user__first_name', 'user__last_name', 'nmc_index_number', 'admission_number')

    def delete_model(self, request, obj):
        ResultService.lock_students(pks=[obj.pk])
        super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        with transaction.atomic(using=router.db_for_write(self.model)):
            ResultService.lock_students(pks=queryset.values_list('pk', flat=True))
            super().delete_queryset(request, queryset)

# 2. Setup for Course Registrations
@admin.register(CourseRegistration)
class CourseRegistrationAdmin(admin.ModelAdmin):
    list_display = ('student', 'offering', 'registration_type', 'registered_at')
    list_filter = ('registration_type', 'student__department')
    search_fields = ('student__user__last_name', 'student__nmc_index_number')

# 3. Custom filter for Analytics
class ScoreRangeFilter(admin.SimpleListFilter):
    title = _('Score Range')
    parameter_name = 'score'

    def lookups(self, request, model_admin):
        return (
            ('distinction', _('80% and Above (Distinction)')),
            ('pass', _('50% to 79% (Pass)')),
            ('fail', _('Below 50% (Fail)')),
        )

    def queryset(self, request, queryset):
        if self.value() == 'distinction':
            return queryset.filter(score__gte=80)
        if self.value() == 'pass':
            return queryset.filter(score__gte=50, score__lt=80)
        if self.value() == 'fail':
            return queryset.filter(score__lt=50)
        return queryset

# 4. Setup for Academic Results (Applying the filter here)
@admin.register(AcademicResult)
class AcademicResultAdmin(admin.ModelAdmin):
    list_display = ('student', 'course_code', 'score', 'grade', 'status')
    list_filter = (ScoreRangeFilter, 'status', 'registration_type')
    search_fields = ('student__user__last_name', 'student__nmc_index_number', 'course_code')

    def delete_model(self, request, obj):
        ResultService.lock_students_for_results([obj.pk])
        super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        with transaction.atomic(using=router.db_for_write(self.model)):
            ResultService.lock_students_for_results(queryset.values_list('pk', flat=True))
            super().delete_queryset(request, queryset)

    def save_model(self, request, obj, form, change):
        owners = {obj.student_id} if obj.student_id is not None else set()
        if obj.pk is not None:
            owners.update(AcademicResult.objects.filter(pk=obj.pk).values_list('student_id', flat=True))
        ResultService.lock_students(pks=owners)
        super().save_model(request, obj, form, change)

@admin.register(TutorAssessment)
class TutorAssessmentAdmin(admin.ModelAdmin):
    """Identified evaluation oversight is restricted to administrators."""
    def _administrator(self, request):
        return request.user.is_superuser or request.user.groups.filter(name='Admin').exists()

    def has_module_permission(self, request):
        return self._administrator(request) and super().has_module_permission(request)

    def has_view_permission(self, request, obj=None):
        return self._administrator(request) and super().has_view_permission(request, obj)

    def has_change_permission(self, request, obj=None):
        return self._administrator(request) and super().has_change_permission(request, obj)

    def has_add_permission(self, request):
        return self._administrator(request) and super().has_add_permission(request)

    def has_delete_permission(self, request, obj=None):
        return self._administrator(request) and super().has_delete_permission(request, obj)


# 5. Auto-Register the rest of the tables
for model in apps.get_models():
    if model._meta.app_label not in ['admin', 'auth', 'contenttypes', 'sessions', 'messages', 'staticfiles']:
        try:
            admin.site.register(model)
        except admin.sites.AlreadyRegistered:
            pass
