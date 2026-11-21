
import os
from pathlib import Path
from dotenv import load_dotenv
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

# Load .env from backend/ directory (ignored in production where env vars are set by Cloud Run)
load_dotenv(BASE_DIR / '.env')

# SCHOOL DEFAULTS START
SCHOOL_DEFAULTS = {
    'NAME': 'NURSING TRAINING COLLEGE', 'SHORT_NAME': 'Bolga NTC',
    'DISPLAY_NAME': 'Nursing Training College, Bolgatanga', 'SIGNOFF_NAME': 'NTC Bolga',
    'FOOTER_NAME': 'NTC Bolgatanga', 'SUBTITLE': 'School of Nursing and Midwifery',
    'ADDRESS': 'Bolgatanga', 'CONTACT': '+233382097440', 'WEBSITE': 'ntcbolga.com',
    'EMAIL': 'info@ntcbolga.com', 'HEAD': 'MRS. WINIFRED PORSAA WONDONG',
    'ACCOUNT_EMAIL_DOMAIN': 'ntcbolga.edu', 'API_NAME': 'Bolga Nursing Training College',
}
# SCHOOL DEFAULTS END


def build_school_settings(environ):
    missing = ['UNIFLOW_SCHOOL_' + key for key in SCHOOL_DEFAULTS
               if not environ.get('UNIFLOW_SCHOOL_' + key, '').strip()]
    if environ.get('UNIFLOW_SCHOOL_STRICT') == '1' and missing:
        raise ImproperlyConfigured('Missing school settings: ' + ', '.join(missing))
    return {key: environ.get('UNIFLOW_SCHOOL_' + key) or value for key, value in SCHOOL_DEFAULTS.items()}


SCHOOL = build_school_settings(os.environ)

# ─── SMS (Hubtel) ────────────────────────────────────────────────────────────
SMS_ENABLED = os.environ.get('SMS_ENABLED', 'false').lower() == 'true'
HUBTEL_CLIENT_ID = os.environ.get('HUBTEL_CLIENT_ID', '')
HUBTEL_CLIENT_SECRET = os.environ.get('HUBTEL_CLIENT_SECRET', '')
HUBTEL_SENDER_ID = os.environ.get('HUBTEL_SENDER_ID', SCHOOL['SIGNOFF_NAME'])

SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY', 'INSECURE-DEV-KEY-CHANGE-IN-PRODUCTION')
DEBUG = os.environ.get('DJANGO_DEBUG', 'False').lower() == 'true'
ENVIRONMENT = os.environ.get('ENVIRONMENT', 'local')
_ENVIRONMENT_LOWER = ENVIRONMENT.lower()
LOCAL_PASSWORD_AUTH_ENABLED = (
    os.environ.get('LOCAL_PASSWORD_AUTH_ENABLED', '').lower() == 'true'
    and DEBUG
    and _ENVIRONMENT_LOWER in {'local', 'development', 'test'}
)
# Host-header validation: explicit allowlist. Production sets DJANGO_ALLOWED_HOSTS
# (comma-separated). Default covers local dev + Cloud Run internal healthchecks.
ALLOWED_HOSTS = [
    h.strip() for h in os.environ.get(
        'DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,0.0.0.0,testserver'
    ).split(',') if h.strip()
]

if _ENVIRONMENT_LOWER == 'production':
    _required_env = [
        'DJANGO_SECRET_KEY',
        'DJANGO_ALLOWED_HOSTS',
        'CORS_ALLOWED_ORIGINS',
        'CSRF_TRUSTED_ORIGINS',
        'DB_NAME',
        'DB_USER',
        'DB_PASS',
        'DB_HOST',
        'DB_PORT',
        'CELERY_BROKER_URL',
        'GOOGLE_APPLICATION_CREDENTIALS',
        'FIREBASE_PROJECT_ID',
        'EMAIL_BACKEND',
        'EMAIL_HOST',
        'EMAIL_PORT',
        'DEFAULT_FROM_EMAIL',
        'FRONTEND_BASE_URL',
    ]
    _missing = [name for name in _required_env if not os.environ.get(name)]
    if _missing:
        raise ImproperlyConfigured(f'Missing required production environment variable(s): {", ".join(_missing)}')
    if DEBUG:
        raise ImproperlyConfigured('DJANGO_DEBUG must be false when ENVIRONMENT=production.')
    if SECRET_KEY.startswith('INSECURE-DEV-KEY') or 'CHANGE-IN-PRODUCTION' in SECRET_KEY:
        raise ImproperlyConfigured('DJANGO_SECRET_KEY must be a real production secret.')
    if LOCAL_PASSWORD_AUTH_ENABLED or os.environ.get('LOCAL_PASSWORD_AUTH_ENABLED', '').lower() == 'true':
        raise ImproperlyConfigured('LOCAL_PASSWORD_AUTH_ENABLED cannot be true in production.')

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'corsheaders',
    'drf_spectacular',
    'django_celery_results',
    'django_celery_beat',
    'api.apps.ApiConfig',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware', # Must be at the top
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'api.middleware.audit_middleware.AuditMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

# Rule 5 — Paths whose views already write to AuditLog manually.
# AuditMiddleware matches exact / prefix / suffix (not substring), so an entry
# like '/promote/' only skips paths ENDING with '/promote/', not any path that
# merely contains the fragment.
AUDIT_EXEMPT_PATHS = [
    '/api/v1/audit-logs/',
    # StudentViewSet.promote / update_standing
    '/promote/',
    '/standing/',
    '/demote/',
    # AcademicResultViewSet manual writes
    '/dept-approve/',
    '/principal-approve/',
    '/publish/',
    '/historical-import/',
    '/save-snapshot/',
    # Governance — holds, graduation, clearance, anonymize
    '/api/v1/holds/',
    '/api/v1/graduation-records/',
    '/api/v1/clearance-records/',
    '/anonymize/',
    # System admin reset
    '/admin-system-reset/',
]

ROOT_URLCONF = 'uniflow.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'uniflow.wsgi.application'

if os.environ.get('USE_SQLITE_FOR_TESTS'):
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'test_db.sqlite3',
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'NAME': os.environ.get('DB_NAME', 'uniflow_db'),
            'USER': os.environ.get('DB_USER', 'uniflow'),
            'PASSWORD': os.environ.get('DB_PASS', ''),
            'HOST': os.environ.get('DB_HOST', 'localhost'),
            'PORT': os.environ.get('DB_PORT', '5432'),
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# --- CORS CONFIGURATION ---
# Explicit allowlist replaces the broad CORS_ALLOW_ALL_ORIGINS=True.
# Add production domain via CORS_ALLOWED_ORIGINS env var (comma-separated).
_LOCAL_CORS_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost:5173",
]
_ENV_CORS_ALLOWED_ORIGINS = [
    o.strip() for o in os.environ.get('CORS_ALLOWED_ORIGINS', '').split(',') if o.strip()
]
CORS_ALLOWED_ORIGINS = (
    _ENV_CORS_ALLOWED_ORIGINS
    if _ENVIRONMENT_LOWER == 'production'
    else _LOCAL_CORS_ALLOWED_ORIGINS + _ENV_CORS_ALLOWED_ORIGINS
)
CORS_ALLOW_CREDENTIALS = True
CSRF_TRUSTED_ORIGINS = [
    o.strip() for o in os.environ.get('CSRF_TRUSTED_ORIGINS', '').split(',') if o.strip()
]

SECURE_SSL_REDIRECT = False
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
SECURE_HSTS_SECONDS = 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SECURE_HSTS_PRELOAD = False
SECURE_PROXY_SSL_HEADER = None
SECURE_REFERRER_POLICY = 'same-origin'

if _ENVIRONMENT_LOWER == 'production':
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.environ.get('SECURE_HSTS_SECONDS', '31536000'))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = os.environ.get('SECURE_HSTS_INCLUDE_SUBDOMAINS', 'False').lower() == 'true'
    SECURE_HSTS_PRELOAD = os.environ.get('SECURE_HSTS_PRELOAD', 'False').lower() == 'true'
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_REFERRER_POLICY = 'same-origin'

# --- DRF CONFIGURATION ---
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'authentication.LocalDevTokenAuthentication',
        'authentication.FirebaseAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_PAGINATION_CLASS': 'api.pagination.FlexiblePageNumberPagination',
    'PAGE_SIZE': 50,
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.AnonRateThrottle',
        'rest_framework.throttling.UserRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'anon': '100/minute',
        'user': '600/minute',
        # Unauthenticated email lookup during login — tight enough that
        # enumerating the student_id namespace is impractical, generous
        # enough for a human typing their index number.
        'resolve-email': '5/minute',
        'local-login': '5/minute',
    },
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
}

# --- DRF SPECTACULAR (OpenAPI / Swagger) ---
SPECTACULAR_SETTINGS = {
    'TITLE': 'UniFlow SIS API',
    'DESCRIPTION': f"Student Information System API for {SCHOOL['API_NAME']}",
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
}

# --- FIREBASE ADMIN SDK ---
# Set GOOGLE_APPLICATION_CREDENTIALS to the path of your service account JSON file.
# The Firebase Admin SDK is used to verify Firebase ID tokens in requests.
import firebase_admin
from firebase_admin import credentials as fb_credentials

if not firebase_admin._apps:
    _cred_path = os.environ.get('GOOGLE_APPLICATION_CREDENTIALS')
    if _cred_path:
        firebase_admin.initialize_app(fb_credentials.Certificate(_cred_path))
    else:
        # On Cloud Run: ADC provides project ID automatically.
        # Locally: FIREBASE_PROJECT_ID env var supplies it via .env file.
        _project_id = os.environ.get('FIREBASE_PROJECT_ID')
        _options = {'projectId': _project_id} if _project_id else {}
        firebase_admin.initialize_app(options=_options)


# --- CELERY (Task Queue) ---
# Worker: `celery -A uniflow worker --loglevel=info` (separate terminal).
# Tests run with EAGER=True so no broker is needed for `manage.py test`.
import sys as _sys

CELERY_BROKER_URL = os.environ.get('CELERY_BROKER_URL', 'redis://localhost:6379/0')
CELERY_RESULT_BACKEND = 'django-db'
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = 'Africa/Accra'
# Periodic tasks are stored in the django_celery_beat tables so they can be
# managed from the Django admin without a code deploy. Run the scheduler with:
#     celery -A uniflow beat -l info
CELERY_BEAT_SCHEDULER = 'django_celery_beat.schedulers:DatabaseScheduler'

# Run tasks synchronously when running the test suite, so the suite does not
# require a Redis broker. Production and dev `runserver` are unaffected.
_RUNNING_TESTS = (
    'test' in _sys.argv
    or 'pytest' in _sys.argv[0]
    or os.environ.get('CELERY_TASK_ALWAYS_EAGER', '').lower() == 'true'
)
if _RUNNING_TESTS:
    CELERY_TASK_ALWAYS_EAGER = True
    CELERY_TASK_EAGER_PROPAGATES = True


# --- EMAIL ---
# Default backend is console (writes emails to stdout) so dev does not require
# Mailhog or SMTP. Override via .env for SMTP (Mailhog locally, Gmail in prod).
EMAIL_BACKEND = os.environ.get(
    'EMAIL_BACKEND',
    'django.core.mail.backends.console.EmailBackend',
)
EMAIL_HOST = os.environ.get('EMAIL_HOST', 'localhost')
EMAIL_PORT = int(os.environ.get('EMAIL_PORT', 1025))
EMAIL_USE_TLS = os.environ.get('EMAIL_USE_TLS', 'False').lower() == 'true'
EMAIL_HOST_USER = os.environ.get('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_HOST_PASSWORD', '')
DEFAULT_FROM_EMAIL = os.environ.get('DEFAULT_FROM_EMAIL', 'noreply@' + SCHOOL['ACCOUNT_EMAIL_DOMAIN'])
FRONTEND_BASE_URL = os.environ.get('FRONTEND_BASE_URL', 'http://localhost:3000')

if _ENVIRONMENT_LOWER == 'production':
    if EMAIL_BACKEND == 'django.core.mail.backends.console.EmailBackend':
        raise ImproperlyConfigured('EMAIL_BACKEND cannot be the console backend when ENVIRONMENT=production.')
