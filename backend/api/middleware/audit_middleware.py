"""AuditMiddleware — write-path audit trail without duplicating view-level writes.

Rule 5: paths that already call AuditLog.objects.create manually are listed in
settings.AUDIT_EXEMPT_PATHS and skipped here.

Rule 10: request.body is only decoded when content_type is application/json.
Other content types (multipart, form-data, binary uploads) are logged as a
descriptor string without touching the stream.
"""

import logging

from django.conf import settings

from api.models.system import AuditLog

logger = logging.getLogger(__name__)

AUDITED_METHODS = {'POST', 'PATCH', 'PUT', 'DELETE'}


class AuditMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response
        self.exempt_paths = getattr(settings, 'AUDIT_EXEMPT_PATHS', [])

    def __call__(self, request):
        response = self.get_response(request)

        if request.method not in AUDITED_METHODS:
            return response

        if any(p in request.path for p in self.exempt_paths):
            return response

        user = getattr(request, 'user', None)
        if user is None or not getattr(user, 'is_authenticated', False):
            return response

        content_type = request.content_type or ''
        if 'application/json' in content_type:
            try:
                body = request.body.decode('utf-8')[:4000]
            except Exception:
                body = '<decode error>'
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
