import pytest
import uuid
from httpx import AsyncClient
from app.models.tenant import Tenant
from app.models.user import User
from sqlalchemy.ext.asyncio import AsyncSession
from app.main import app
from app.api.deps import get_current_user

@pytest.fixture
async def auth_client(client: AsyncClient, test_db: AsyncSession):
    tenant = Tenant(id=uuid.uuid4(), name="Test Tenant", slug="test-tenant", industry="Retail", timezone="UTC", currency="USD")
    test_db.add(tenant)
    user = User(id=uuid.uuid4(), email="admin@test.com", hashed_password="test", tenant_id=tenant.id, role="organization-admin", is_active=True)
    test_db.add(user)
    await test_db.commit()

    app.dependency_overrides[get_current_user] = lambda: user
    yield client
    app.dependency_overrides.clear()

@pytest.mark.asyncio
async def test_data_connection_snowflake_is_not_supported(auth_client: AsyncClient):
    res = await auth_client.post(
        '/api/v1/tenant-settings/data-connections/test',
        json={
            'provider': 'snowflake',
            'host': 'account_locator.snowflakecomputing.com',
            'username': 'admin',
            'password': 'secretpassword'
        }
    )
    assert res.status_code == 400

@pytest.mark.asyncio
async def test_data_connection_postgres_failure(auth_client: AsyncClient):
    res = await auth_client.post(
        '/api/v1/tenant-settings/data-connections/test',
        json={
            'provider': 'postgres',
            'host': 'db.example.com'
        }
    )
    assert res.status_code == 400

@pytest.mark.asyncio
async def test_verify_domain_success(auth_client: AsyncClient, monkeypatch):
    # The DNS record that proves ownership is in place
    from app.api.v1 import tenant_settings

    async def owns_domain(tenant_id, domain):
        return True

    monkeypatch.setattr(tenant_settings, "owns_domain", owns_domain)
    res = await auth_client.post(
        '/api/v1/tenant-settings/advanced/verify-domain',
        json={'domain': 'example.com'}
    )
    assert res.status_code == 200
    assert res.json()['status'] == 'verified'

@pytest.mark.asyncio
async def test_connect_integration(auth_client: AsyncClient):
    res = await auth_client.post(
        '/api/v1/tenant-settings/integrations/connect',
        json={
            'provider': 'slack',
            'api_key': 'xoxb-1234'
        }
    )
    assert res.status_code == 501  # no integration exists yet

@pytest.mark.asyncio
async def test_test_notification(auth_client: AsyncClient, monkeypatch):
    from app.services import email

    monkeypatch.setattr(email.settings, "SMTP_USER", "user")
    monkeypatch.setattr(email.settings, "SMTP_PASSWORD", "secret")
    monkeypatch.setattr(email, "_sync_send", lambda *args: None)
    res = await auth_client.post(
        '/api/v1/tenant-settings/notifications/test',
        json={'type': 'email'}
    )
    assert res.status_code == 200
    assert res.json()['status'] == 'success'
