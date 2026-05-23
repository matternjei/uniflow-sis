import importlib

from django.apps import apps
from django.test import TestCase

from api.models.academics import AcademicSession, Semester, canonical_semester_label
from api.serializers.academics import SemesterSerializer


class SemesterLabelStandardizationTests(TestCase):
    def setUp(self):
        self.session = AcademicSession.objects.create(start_year=2028, label='2028/2029')

    def test_canonical_semester_label_extends_by_number(self):
        self.assertEqual(canonical_semester_label(1, 'REGULAR'), 'FIRST SEMESTER (REGULAR)')
        self.assertEqual(canonical_semester_label(2, 'RESIT'), 'SECOND SEMESTER (RESIT)')
        self.assertEqual(canonical_semester_label(3, 'REGULAR'), 'THIRD SEMESTER (REGULAR)')

    def test_serializer_stores_canonical_label_instead_of_posted_variant(self):
        serializer = SemesterSerializer(data={
            'academic_session': self.session.id,
            'label': 'Sem 1 Resit',
            'semester_type': 'RESIT',
            'sequence': 1,
            'semester_number': 1,
            'parent_semester': None,
        })

        self.assertTrue(serializer.is_valid(), serializer.errors)
        semester = serializer.save()

        self.assertEqual(semester.label, 'FIRST SEMESTER (RESIT)')

    def test_standardize_semester_labels_migration_updates_legacy_variants(self):
        records = [
            Semester.objects.create(
                academic_session=self.session,
                sequence=1,
                semester_number=1,
                semester_type='REGULAR',
                label='Semester 1',
            ),
            Semester.objects.create(
                academic_session=self.session,
                sequence=2,
                semester_number=2,
                semester_type='REGULAR',
                label='FIRST SEMESTER',
            ),
            Semester.objects.create(
                academic_session=self.session,
                sequence=3,
                semester_number=1,
                semester_type='RESIT',
                label='Sem 1 Resit',
            ),
            Semester.objects.create(
                academic_session=self.session,
                sequence=4,
                semester_number=2,
                semester_type='RESIT',
                label='Second Semester Resit',
            ),
        ]
        legacy_labels = ['Semester 1', 'FIRST SEMESTER', 'Sem 1 Resit', 'Second Semester Resit']
        for record, label in zip(records, legacy_labels):
            Semester.objects.filter(pk=record.pk).update(label=label)

        migration = importlib.import_module('api.migrations.0054_standardize_semester_labels')
        migration.standardize_semester_labels(apps, None)

        self.assertEqual(
            list(Semester.objects.filter(id__in=[record.id for record in records]).order_by('sequence').values_list('label', flat=True)),
            [
                'FIRST SEMESTER (REGULAR)',
                'SECOND SEMESTER (REGULAR)',
                'FIRST SEMESTER (RESIT)',
                'SECOND SEMESTER (RESIT)',
            ],
        )
