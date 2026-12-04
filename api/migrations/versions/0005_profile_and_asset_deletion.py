"""Add profile avatars and soft deletion for equipment."""
from alembic import op

revision = "0005_profile_and_asset_deletion"
down_revision = "0004_member_deletion"


def upgrade():
    op.execute("ALTER TABLE members ADD COLUMN avatar_public_id text")
    op.execute("ALTER TABLE members ADD COLUMN avatar_url text")
    op.execute("ALTER TABLE assets ADD COLUMN deleted_at timestamptz")


def downgrade():
    op.drop_column("assets", "deleted_at")
    op.drop_column("members", "avatar_url")
    op.drop_column("members", "avatar_public_id")
