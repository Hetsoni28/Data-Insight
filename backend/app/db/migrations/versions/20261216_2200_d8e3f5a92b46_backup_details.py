"""backups keep their file, error and details

Revision ID: d8e3f5a92b46
Revises: c7d2e4f81a35
Create Date: 2026-12-16 22:00:00.000000+00:00

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "d8e3f5a92b46"
down_revision = "c7d2e4f81a35"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("storage_backups", sa.Column("file_path", sa.Text(), nullable=True))
    op.add_column("storage_backups", sa.Column("error_message", sa.Text(), nullable=True))
    op.add_column("storage_backups", sa.Column("details", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("storage_backups", "details")
    op.drop_column("storage_backups", "error_message")
    op.drop_column("storage_backups", "file_path")
