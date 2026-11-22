"""Opt-in Firebase isolation for WP7a's targeted regression invocation."""
from contextlib import ExitStack
from unittest.mock import patch
import pytest

@pytest.fixture(autouse=True)
def isolate_firebase_auth():
    # Individual tests can replace these mocks to inspect calls/token contents.
    with ExitStack() as stack:
        for name in ('verify_id_token', 'update_user', 'delete_user', 'get_user',
                     'get_user_by_email', 'create_user', 'set_custom_user_claims',
                     'revoke_refresh_tokens', 'generate_password_reset_link'):
            stack.enter_context(patch('firebase_admin.auth.' + name))
        yield
