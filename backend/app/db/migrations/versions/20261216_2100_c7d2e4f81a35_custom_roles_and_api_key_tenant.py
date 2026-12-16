"""custom roles for members and invitations, organization of API keys

Revision ID: c7d2e4f81a35
Revises: b3f1a9d20e74
Create Date: 2026-12-16 21:00:00.000000+00:00

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "c7d2e4f81a35"
down_revision = "b3f1a9d20e74"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("custom_role_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        "fk_users_custom_role_id", "users", "tenant_roles", ["custom_role_id"], ["id"],
        ondelete="SET NULL",
    )
    op.create_index(op.f("ix_users_custom_role_id"), "users", ["custom_role_id"])

    op.add_column("invitations", sa.Column("custom_role_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        "fk_invitations_custom_role_id", "invitations", "tenant_roles",
        ["custom_role_id"], ["id"], ondelete="SET NULL",
    )

    op.add_column("api_keys", sa.Column("tenant_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        "fk_api_keys_tenant_id", "api_keys", "tenants", ["tenant_id"], ["id"],
        ondelete="CASCADE",
    )
    op.create_index(op.f("ix_api_keys_tenant_id"), "api_keys", ["tenant_id"])
    op.execute(
        "UPDATE api_keys SET tenant_id = users.tenant_id "
        "FROM users WHERE users.id = api_keys.user_id",
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_api_keys_tenant_id"), table_name="api_keys")
    op.drop_constraint("fk_api_keys_tenant_id", "api_keys", type_="foreignkey")
    op.drop_column("api_keys", "tenant_id")
    op.drop_constraint("fk_invitations_custom_role_id", "invitations", type_="foreignkey")
    op.drop_column("invitations", "custom_role_id")
    op.drop_index(op.f("ix_users_custom_role_id"), table_name="users")
    op.drop_constraint("fk_users_custom_role_id", "users", type_="foreignkey")
    op.drop_column("users", "custom_role_id")
