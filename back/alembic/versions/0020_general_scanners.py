"""a scanner account is no longer tied to a ceremony

Every account scans the codes of every ceremony. ``scanners.event_id`` becomes optional and new
accounts leave it empty; the value of an old account is kept but not used. Deleting a ceremony now
empties it instead of deleting the account. No account, password or scan is changed.

Revision ID: 0020_general_scanners
Revises: 0019_package_shield
Create Date: 2026-12-12 00:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0020_general_scanners"
down_revision: Union[str, None] = "0019_package_shield"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _event_foreign_key() -> str:
    for key in sa.inspect(op.get_bind()).get_foreign_keys("scanners"):
        if key["constrained_columns"] == ["event_id"]:
            return key["name"]
    raise RuntimeError("scanners.event_id has no foreign key")


def upgrade() -> None:
    op.alter_column("scanners", "event_id", existing_type=sa.Integer(), nullable=True)
    op.drop_constraint(_event_foreign_key(), "scanners", type_="foreignkey")
    op.create_foreign_key(
        "scanners_event_id_fkey", "scanners", "events", ["event_id"], ["id"], ondelete="SET NULL"
    )


def downgrade() -> None:
    if op.get_bind().execute(sa.text("SELECT count(*) FROM scanners WHERE event_id IS NULL")).scalar():
        raise RuntimeError("cannot downgrade: accounts without a ceremony exist")
    op.drop_constraint("scanners_event_id_fkey", "scanners", type_="foreignkey")
    op.create_foreign_key(
        "scanners_event_id_fkey", "scanners", "events", ["event_id"], ["id"], ondelete="CASCADE"
    )
    op.alter_column("scanners", "event_id", existing_type=sa.Integer(), nullable=False)
