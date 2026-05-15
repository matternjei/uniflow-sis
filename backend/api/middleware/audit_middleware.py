"""AuditMiddleware — write-path audit trail without duplicating view-level writes.

Rule 5: paths that already call AuditLog.objects.create manually are listed in
settings.AUDIT_EXEMPT_PATHS and skipped here.

Rule 10: request.body is only decoded when content_type is application/json.
Other content types (multipart, form-data, binary uploads) are logged as a
descriptor string without touching the stream.

Codex round-5 F25:
- Redact any JSON value whose key matches SENSITIVE_KEY_PATTERN so that
  passwords/tokens/PII never land in the audit table.
- Drop request bodies entirely for auth/webhook paths — even a redacted
  snapshot of an auth payload is more attack surface than it is worth.
- Cap the stored body to 1500 chars (was 4000) with an explicit truncation
  marker so operators can tell at a glance that content was clipped.
"""

import json
import logging
import re

from django.conf import settings

from api.models.system import AuditLog

logger = logging.getLogger(__name__)

AUDITED_METHODS = {'POST', 'PATCH', 'PUT', 'DELETE'}

# Keys whose values must be scrubbed before persisting the body.
SENSITIVE_KEY_PATTERN = re.compile(
    r'(password|passwd|token|secret|otp|pin|ghana_card|id_number|'
    r'guardian_phone|authorization|api_key|apikey)',
    re.IGNORECASE,
)

# Paths whose request body must never be persisted at all.
DROP_BODY_PATH_FRAGMENTS = (
    '/auth/',
    '/auth-',
    '/webhooks/',
    '/paystack/',
    '/hubtel/',
    '/login',
    '/password',
)

MAX_BODY_CHARS = 1500


def _redact(value):
    """Recursively replace sensitive values with '[REDACTED]'."""
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if isinstance(k, str) and SENSITIVE_KEY_PATTERN.search(k):
                out[k] = '[REDACTED]'
            else:
                out[k] = _redact(v)
        return out
    if isinstance(value, list):
        return [_redact(v) for v in value]
    return value


def _sanitize_body(raw_bytes: bytes) -> str:
    """
    Decode + redact + cap a request body. On any parse error, return a short
    descriptor so operators can still tell a write happened.
    """
    try:
        text = raw_bytes.decode('utf-8')
    except Exception:
        return '<decode error>'
    try:
        parsed = json.loads(text)
    except Exception:
        # Not JSON — store the capped raw text without redaction hooks
        # (non-JSON payloads in this codebase are edge cases only).
        if len(text) > MAX_BODY_CHARS:
            return text[:MAX_BODY_CHARS] + '...[truncated]'
        return text
    redacted = _redact(parsed)
    serialized = json.dumps(redacted, ensure_ascii=False, default=str)
    if len(serialized) > MAX_BODY_CHARS:
        return serialized[:MAX_BODY_CHARS] + '...[truncated]'
    return serialized


class AuditMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response
        self.exempt_paths = getattr(settings, 'AUDIT_EXEMPT_PATHS', [])

    def __call__(self, request):
        response = self.get_response(request)

        if request.method not in AUDITED_METHODS:
            return response

        if getattr(request, '_skip_audit_log', False):
            return response

        # Exact / prefix / suffix match only. Prior substring match meant that
        # any future URL containing '/promote/' or '/standing/' as a substring
        # would silently bypass audit — too permissive. Each entry in
        # AUDIT_EXEMPT_PATHS is either a full path, a prefix (ends with '/'),
        # or an action-suffix (also ends with '/'); checking all three is safe.
        path = request.path
        if any(
            path == p or path.startswith(p) or path.endswith(p)
            for p in self.exempt_paths
        ):
            return response

        user = getattr(request, 'user', None)
        if user is None or not getattr(user, 'is_authenticated', False):
            return response

        # F25: drop the request body for auth / webhook paths — redacted or
        # not, those payloads carry credentials and gateway signatures that
        # have no business living in the audit table.
        body = ''
        if any(frag in request.path for frag in DROP_BODY_PATH_FRAGMENTS):
            body = '<body suppressed: sensitive endpoint>'
        else:
            content_type = request.content_type or ''
            if 'application/json' in content_type:
                try:
                    body = _sanitize_body(request.body)
                except Exception:
                    body = '<sanitize error>'
            else:
                body = f'<{content_type} payload>'

        try:
            AuditLog.objects.create(
                user_id=user.username,
                action=request.method,
                entity_name='http',
                entity_id=request.path[:200],
                details=body,
                new_value={'http_status': response.status_code},
            )
        except Exception as e:
            logger.error('[AuditMiddleware] Failed to write AuditLog: %s', e)

        return response
