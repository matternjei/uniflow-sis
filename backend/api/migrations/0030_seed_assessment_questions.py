"""
Seed the NMC-aligned tutor-evaluation questionnaire.

Previous Firestore-era data had 21 questions (20 rating items + 1 overall
free-text) across 5 domains. PostgreSQL started empty, so the student page
rendered "Evaluations Not Open" and the admin toggle on an absent row 400'd.
This migration creates a single AssessmentConfig row idempotently; it is a
no-op if any config already exists.
"""
from django.db import migrations


DEFAULT_QUESTIONS = [
    # Domain 1: Knowledge & Content Delivery
    {'id': 'kd1', 'order': 1, 'category': 'Knowledge & Content Delivery',
     'text': 'Demonstrates thorough knowledge and command of the subject matter',
     'type': 'RATING_5_STAR'},
    {'id': 'kd2', 'order': 2, 'category': 'Knowledge & Content Delivery',
     'text': 'Presents content in a clear, logical, and well-structured manner',
     'type': 'RATING_5_STAR'},
    {'id': 'kd3', 'order': 3, 'category': 'Knowledge & Content Delivery',
     'text': 'Relates theoretical concepts to real-world nursing and clinical practice',
     'type': 'RATING_5_STAR'},
    {'id': 'kd4', 'order': 4, 'category': 'Knowledge & Content Delivery',
     'text': 'Uses current evidence-based resources and references',
     'type': 'RATING_5_STAR'},
    # Domain 2: Teaching Methods & Engagement
    {'id': 'te1', 'order': 5, 'category': 'Teaching Methods & Engagement',
     'text': 'Uses varied and interactive teaching methods (discussions, case studies, demos)',
     'type': 'RATING_5_STAR'},
    {'id': 'te2', 'order': 6, 'category': 'Teaching Methods & Engagement',
     'text': 'Encourages active student participation and critical thinking',
     'type': 'RATING_5_STAR'},
    {'id': 'te3', 'order': 7, 'category': 'Teaching Methods & Engagement',
     'text': 'Effectively uses teaching aids, technology, and visual materials',
     'type': 'RATING_5_STAR'},
    {'id': 'te4', 'order': 8, 'category': 'Teaching Methods & Engagement',
     'text': 'Maintains a respectful, inclusive, and conducive learning environment',
     'type': 'RATING_5_STAR'},
    # Domain 3: Assessment & Feedback
    {'id': 'af1', 'order': 9, 'category': 'Assessment & Feedback',
     'text': 'Communicates assessment criteria and expectations clearly',
     'type': 'RATING_5_STAR'},
    {'id': 'af2', 'order': 10, 'category': 'Assessment & Feedback',
     'text': 'Provides fair, balanced, and constructive feedback on assignments',
     'type': 'RATING_5_STAR'},
    {'id': 'af3', 'order': 11, 'category': 'Assessment & Feedback',
     'text': 'Returns graded work within a reasonable timeframe',
     'type': 'RATING_5_STAR'},
    {'id': 'af4', 'order': 12, 'category': 'Assessment & Feedback',
     'text': 'Uses assessment as a tool to reinforce learning, not only to grade',
     'type': 'RATING_5_STAR'},
    # Domain 4: Professionalism & Classroom Management
    {'id': 'pm1', 'order': 13, 'category': 'Professionalism & Classroom Management',
     'text': 'Is punctual to class and uses the allotted time effectively',
     'type': 'RATING_5_STAR'},
    {'id': 'pm2', 'order': 14, 'category': 'Professionalism & Classroom Management',
     'text': 'Maintains professional conduct and models the nursing code of ethics',
     'type': 'RATING_5_STAR'},
    {'id': 'pm3', 'order': 15, 'category': 'Professionalism & Classroom Management',
     'text': 'Manages classroom disruptions calmly and fairly',
     'type': 'RATING_5_STAR'},
    {'id': 'pm4', 'order': 16, 'category': 'Professionalism & Classroom Management',
     'text': 'Is accessible to students during office hours and through official channels',
     'type': 'RATING_5_STAR'},
    # Domain 5: Support, Mentorship & Impact
    {'id': 'sm1', 'order': 17, 'category': 'Support, Mentorship & Impact',
     'text': 'Shows genuine interest in students\u2019 academic progress and well-being',
     'type': 'RATING_5_STAR'},
    {'id': 'sm2', 'order': 18, 'category': 'Support, Mentorship & Impact',
     'text': 'Offers guidance, mentorship, and encouragement beyond lectures',
     'type': 'RATING_5_STAR'},
    {'id': 'sm3', 'order': 19, 'category': 'Support, Mentorship & Impact',
     'text': 'Inspires confidence and passion for the nursing profession',
     'type': 'RATING_5_STAR'},
    {'id': 'sm4', 'order': 20, 'category': 'Support, Mentorship & Impact',
     'text': 'Overall, I would recommend this tutor to other students',
     'type': 'RATING_5_STAR'},
    # Overall free-text. Type must match the frontend contract ('TEXT' in
    # types.ts / AssessmentModal / TutorAnalytics / AdminAssessmentConfig).
    # See migration 0031 which normalises any legacy 'FREE_TEXT' → 'TEXT'.
    {'id': 'overall', 'order': 21, 'category': 'Overall Feedback',
     'text': 'Share any additional comments, strengths, or suggestions for improvement',
     'type': 'TEXT'},
]


def seed_questions(apps, schema_editor):
    AssessmentConfig = apps.get_model('api', 'AssessmentConfig')
    if AssessmentConfig.objects.exists():
        return
    AssessmentConfig.objects.create(
        semester='1',
        is_active=False,
        questions=DEFAULT_QUESTIONS,
        updated_by='system-migration',
    )


def unseed_questions(apps, schema_editor):
    AssessmentConfig = apps.get_model('api', 'AssessmentConfig')
    AssessmentConfig.objects.filter(
        semester='1', updated_by='system-migration'
    ).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('api', '0029_tutor_assessment_course_id_normalize'),
    ]
    operations = [
        migrations.RunPython(seed_questions, unseed_questions),
    ]
