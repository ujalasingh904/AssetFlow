"""Loan fines, Razorpay test payments and waivers."""
from alembic import op

revision = "0002_loan_billing"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE fine_payments (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            loan_id bigint NOT NULL REFERENCES loans(id),
            amount_rupees integer NOT NULL CHECK (amount_rupees > 0),
            link_id text NOT NULL UNIQUE,
            state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','paid','cancelled','expired')),
            created_at timestamptz NOT NULL DEFAULT now(),
            completed_at timestamptz
        )
    """)
    op.execute("CREATE UNIQUE INDEX one_pending_fine_payment ON fine_payments (loan_id) WHERE state='pending'")
    op.execute("CREATE INDEX fine_payments_by_loan ON fine_payments (loan_id, id DESC)")
    op.execute("""
        CREATE TABLE fine_waivers (
            loan_id bigint PRIMARY KEY REFERENCES loans(id),
            amount_rupees integer NOT NULL CHECK (amount_rupees > 0),
            reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 1000),
            state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
            requested_at timestamptz NOT NULL DEFAULT now(),
            reviewed_at timestamptz,
            reviewed_by text REFERENCES members(uid)
        )
    """)


def downgrade():
    op.drop_table("fine_waivers")
    op.drop_table("fine_payments")
