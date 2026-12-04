"""Retain references to former members for loan and billing history."""
from alembic import op

revision = "0004_member_deletion"
down_revision = "0003_notification_reads"


def upgrade():
    op.execute("ALTER TABLE members ADD COLUMN deleted_at timestamptz")


def downgrade():
    op.drop_column("members", "deleted_at")
