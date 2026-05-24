import pytest


@pytest.mark.django_db
def test_legacy_mocked_staff_profile_endpoint_is_removed(client):
    response = client.get('/api/v1/staff/some-id/')

    assert response.status_code == 404
    assert b'Prof. Mocked Backend' not in response.content
    assert b'Engineering' not in response.content
