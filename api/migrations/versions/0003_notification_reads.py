"""Track opened notifications separately for each member."""
from alembic import op

revision = "0003_notification_reads"
down_revision = "0002_loan_billing"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE notification_reads (
            uid text NOT NULL REFERENCES members(uid) ON DELETE CASCADE,
            kind text NOT NULL,
            source bigint NOT NULL,
            opened_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (uid, kind, source)
        )
    """)


def downgrade():
    op.drop_table("notification_reads")
