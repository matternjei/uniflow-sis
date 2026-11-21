"""School configuration through existing model, API and transactional paths."""
import os
from pathlib import Path
import re
import subprocess
import sys
from unittest.mock import patch

import pytest
from django.conf import settings
from django.contrib.auth.models import User, Group
from django.test import override_settings
from rest_framework.test import APIClient

from api.models import InstitutionSettings
from api.services.email_service import EmailService

ROOT = Path(__file__).resolve().parents[3]
PATTERN = re.compile(r'ntcbolga|bolga|winifred|233382097440|nursing training college|school of nursing and midwifery', re.I)
DEFAULTS = dict(NAME='NURSING TRAINING COLLEGE', SHORT_NAME='Bolga NTC', DISPLAY_NAME='Nursing Training College, Bolgatanga',
                SIGNOFF_NAME='NTC Bolga', FOOTER_NAME='NTC Bolgatanga', SUBTITLE='School of Nursing and Midwifery',
                ADDRESS='Bolgatanga', CONTACT='+233382097440', WEBSITE='ntcbolga.com', EMAIL='info@ntcbolga.com',
                HEAD='MRS. WINIFRED PORSAA WONDONG', ACCOUNT_EMAIL_DOMAIN='ntcbolga.edu', API_NAME='Bolga Nursing Training College')
FAKE = {key: 'Test School' for key in DEFAULTS}
FAKE.update(EMAIL='office@test.example', ACCOUNT_EMAIL_DOMAIN='test.example', WEBSITE='test.example', CONTACT='+123456789')
FIELDS = {'name':'NAME', 'address':'ADDRESS', 'contact':'CONTACT', 'website':'WEBSITE', 'email':'EMAIL', 'head_of_institution':'HEAD'}


def scan():
    files = []
    excluded = {'.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'coverage', '.vite', 'test-results',
                'tests', '__tests__', 'e2e', 'fixtures', 'docs', 'migrations'}
    # Exact generated/report paths, not exclusions of maintained source folders.
    generated = {'schema.yml', 'e2e-results.txt', 'e2e-final-results.txt'}
    seed_scripts = {'backend/seed_trace.py', 'backend/api/management/commands/seed_test_identifiers.py',
                    'backend/api/management/commands/seed_e2e_release_gate.py'}
    for parent, dirs, names in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in excluded and not d.endswith('venv')
                   and (Path(parent)/d).relative_to(ROOT).as_posix() != 'functions/lib']
        files.extend(Path(parent)/n for n in names
                     if (Path(n).suffix in {'.ts','.tsx','.py','.html','.json','.svg','.js','.txt','.css','.yml','.yaml','.conf','.template'} or n == 'Dockerfile')
                     and (Path(parent)/n).relative_to(ROOT).as_posix() not in generated | seed_scripts)
    return files


def test_production_branding_guard():
    files = scan()
    paths = {f.relative_to(ROOT).as_posix() for f in files}
    assert len(files) >= 100
    assert {'pages/Login.tsx','components/pdf/OfficialTranscriptPDF.tsx','backend/api/services/email_service.py',
            'backend/uniflow/settings.py','index.html'} <= paths
    exceptions = {'metadata.json', 'functions/src/resolveUserEmail.ts', 'public/logo.svg'}
    assert all((ROOT/f).is_file() for f in exceptions)
    violations = []
    for file in files:
        path = file.relative_to(ROOT).as_posix()
        in_defaults = False
        raw = file.read_bytes()
        encoding = 'utf-32' if raw.startswith((b'\xff\xfe\x00\x00', b'\x00\x00\xfe\xff')) else 'utf-16' if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf-8-sig'
        for number, line in enumerate(raw.decode(encoding).splitlines(), 1):
            if 'SCHOOL DEFAULTS START' in line:
                in_defaults = True
            if PATTERN.search(line):
                permitted = in_defaults and path in {'backend/uniflow/settings.py','services/schoolBranding.ts'}
                permitted |= path == 'metadata.json' and line.strip() == '"name": "Bolga NTC SIS",'
                permitted |= path == 'functions/src/resolveUserEmail.ts' and line.strip() == '"student@ntcbolga.edu",'
                permitted |= path == 'public/logo.svg' and ('>BOLGATANGA</text>' in line)
                if not permitted:
                    violations.append(f'{path}:{number}: {line.strip()}')
            if 'SCHOOL DEFAULTS END' in line:
                in_defaults = False
    assert not violations, '\n'.join(violations)


def test_guard_uses_real_pattern():
    assert PATTERN.search('NTC Bolga')
    assert PATTERN.search('School of Nursing and Midwifery')
    assert not PATTERN.search('A different school')


def test_guard_checks_root_css():
    probe = ROOT/'school-branding-guard-probe.css'
    assert not probe.exists()
    try:
        probe.write_text('/* Bolga */', encoding='utf-8')
        with pytest.raises(AssertionError, match='school-branding-guard-probe.css'):
            test_production_branding_guard()
    finally:
        probe.unlink(missing_ok=True)


@pytest.mark.django_db
def test_fresh_defaults_follow_settings_at_call_time():
    InstitutionSettings.objects.all().delete()
    with override_settings(SCHOOL=FAKE):
        row, _ = InstitutionSettings.objects.get_or_create(pk=1)
        assert {field: getattr(row, field) for field in FIELDS} == {field: FAKE[key] for field,key in FIELDS.items()}


@pytest.mark.django_db
def test_default_ntc_model_values_are_literal():
    row = InstitutionSettings()
    assert row.name == 'NURSING TRAINING COLLEGE'
    assert row.email == 'info@ntcbolga.com'
    assert row.head_of_institution == 'MRS. WINIFRED PORSAA WONDONG'


def test_real_ntc_defaults_are_literal():
    from uniflow.settings import build_school_settings
    assert build_school_settings({}) == {
        'NAME':'NURSING TRAINING COLLEGE','SHORT_NAME':'Bolga NTC','DISPLAY_NAME':'Nursing Training College, Bolgatanga',
        'SIGNOFF_NAME':'NTC Bolga','FOOTER_NAME':'NTC Bolgatanga','SUBTITLE':'School of Nursing and Midwifery',
        'ADDRESS':'Bolgatanga','CONTACT':'+233382097440','WEBSITE':'ntcbolga.com','EMAIL':'info@ntcbolga.com',
        'HEAD':'MRS. WINIFRED PORSAA WONDONG','ACCOUNT_EMAIL_DOMAIN':'ntcbolga.edu','API_NAME':'Bolga Nursing Training College',
    }


def test_real_ntc_loaded_description_and_senders():
    result = load_settings({})
    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines() == ['Student Information System API for Bolga Nursing Training College',
                                          'noreply@ntcbolga.edu','NTC Bolga']


@pytest.mark.django_db
def test_authenticated_payload_row_wins_and_extras_are_read_only():
    row_values = dict(name='Edited school', address='Edited address', contact='123', website='row.example', email='row@row.example', head_of_institution='Edited head')
    InstitutionSettings.objects.update_or_create(pk=1, defaults=row_values)
    client = APIClient()
    assert client.get('/api/v1/institution-settings/').status_code in (401,403)
    user = User.objects.create_user(username='school-reader')
    client.force_authenticate(user)
    with override_settings(SCHOOL=FAKE):
        response = client.get('/api/v1/institution-settings/')
        assert response.status_code == 200
        data = response.data['results'][0] if isinstance(response.data, dict) and 'results' in response.data else response.data[0]
        assert {f:data[f] for f in FIELDS} == row_values
        assert data['short_name'] == 'Test School'
        assert data['account_email_domain'] == 'test.example'
        assert not {'hubtel_sender_id','default_from_email','api_name','strict'} & data.keys()
        assert client.patch('/api/v1/institution-settings/1/', {'short_name':'hijack'}, format='json').status_code == 403
        user.groups.add(Group.objects.get_or_create(name='Admin')[0])
        response = client.patch('/api/v1/institution-settings/1/', {'short_name':'hijack','name':'Admin edit'}, format='json')
        assert response.status_code == 200
        assert response.data['short_name'] == 'Test School'
        assert response.data['name'] == 'Admin edit'


@pytest.mark.parametrize('fake', [False, True])
def test_actual_email_subject_signoff_and_sender(fake):
    school = FAKE if fake else DEFAULTS
    sender = 'noreply@test.example' if fake else 'noreply@ntcbolga.edu'
    with override_settings(SCHOOL=school, DEFAULT_FROM_EMAIL=sender), patch('api.services.email_service.send_mail') as send:
        EmailService().send_result_notification('student@test.example','Student','Course','A')
    call = send.call_args.kwargs
    assert call['subject'] == ('Your Result Has Been Published — Test School' if fake else 'Your Result Has Been Published — NTC Bolga')
    assert call['message'].endswith('Test School Academic Office' if fake else 'NTC Bolga Academic Office')
    assert call['from_email'] == sender


def load_settings(env):
    isolated = {k:v for k,v in os.environ.items() if not k.startswith('UNIFLOW_SCHOOL_')}
    isolated.update(PYTHON_DOTENV_DISABLED='1', USE_SQLITE_FOR_TESTS='1', **env)
    return subprocess.run([sys.executable,'-B','-c', 'import uniflow.settings as s; print(s.SPECTACULAR_SETTINGS["DESCRIPTION"]); print(s.DEFAULT_FROM_EMAIL); print(s.HUBTEL_SENDER_ID)'],
                          cwd=ROOT/'backend',env=isolated,text=True,capture_output=True)


def test_settings_custom_schema_and_sender():
    result = load_settings({'UNIFLOW_SCHOOL_API_NAME':'Test School','UNIFLOW_SCHOOL_ACCOUNT_EMAIL_DOMAIN':'test.example'})
    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines()[:2] == ['Student Information System API for Test School','noreply@test.example']


def test_settings_strict_names_missing_keys():
    result = load_settings({'UNIFLOW_SCHOOL_STRICT':'1'})
    assert result.returncode != 0
    assert 'UNIFLOW_SCHOOL_NAME' in result.stderr


def test_settings_strict_complete_and_explicit_sender():
    result = load_settings({**{'UNIFLOW_SCHOOL_'+k:v for k,v in FAKE.items()},'UNIFLOW_SCHOOL_STRICT':'1','DEFAULT_FROM_EMAIL':'custom@test.example'})
    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines()[-2] == 'custom@test.example'


@pytest.mark.django_db
@pytest.mark.parametrize('kind', ['students','staff-profiles'])
def test_real_bulk_creation_uses_custom_domain_and_preserves_explicit_email(kind):
    admin = User.objects.create_user(username='brand-admin')
    admin.groups.add(Group.objects.get_or_create(name='Admin')[0])
    client = APIClient()
    client.force_authenticate(admin)
    rows = [{'id':'BRAND1','firebase_uid':'brand-uid1','name':'Brand One','role':'TUTOR'},
            {'id':'BRAND2','firebase_uid':'brand-uid2','name':'Brand Two','role':'TUTOR','email':'supplied@other.example'}]
    with override_settings(SCHOOL=FAKE):
        result = client.post('/api/v1/'+kind+'/bulk-create/', {'users':rows}, format='json')
    assert result.status_code == 200, result.data
    assert result.data['created'] == 2, result.data
    assert User.objects.get(username='brand-uid1').email == 'BRAND1@test.example'
    assert User.objects.get(username='brand-uid2').email == 'supplied@other.example'
