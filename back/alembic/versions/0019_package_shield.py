"""packages with or without the shield, and 0..10 companions

Every package and every ticket gets ``has_shield``. All rows that exist today are WITH the shield
(that is what has been sold), so the column defaults to true and nothing else is rewritten: prices,
companion counts, payments and QR codes are not touched. A ceremony may now sell the same number of
companions twice, once with the shield and once without, and packages of 0 or 1 companion.

Revision ID: 0019_package_shield
Revises: 0018_mother_name_optional
Create Date: 2026-11-28 00:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0019_package_shield"
down_revision: Union[str, None] = "0018_mother_name_optional"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_PACKAGES = "event_ticket_packages"


def upgrade() -> None:
    for table in (_PACKAGES, "tickets"):
        op.add_column(
            table,
            sa.Column("has_shield", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
    op.drop_constraint("chk_event_ticket_packages_count", _PACKAGES, type_="check")
    op.create_check_constraint(
        "chk_event_ticket_packages_count", _PACKAGES,
        "companions_count >= 0 AND companions_count <= 10",
    )
    op.drop_constraint("uq_event_ticket_packages_event_count", _PACKAGES, type_="unique")
    op.create_unique_constraint(
        "uq_event_ticket_packages_event_count_shield", _PACKAGES,
        ["event_id", "companions_count", "has_shield"],
    )


def downgrade() -> None:
    # the old schema cannot hold these; refuse instead of deleting what was sold
    blocked = op.get_bind().execute(sa.text(
        "SELECT (SELECT count(*) FROM event_ticket_packages WHERE companions_count < 2 OR NOT has_shield)"
        " + (SELECT count(*) FROM tickets WHERE companions_count < 2 OR NOT has_shield)"
    )).scalar()
    if blocked:
        raise RuntimeError(
            "cannot downgrade: packages or tickets without the shield or with fewer than 2 companions exist"
        )
    op.drop_constraint("uq_event_ticket_packages_event_count_shield", _PACKAGES, type_="unique")
    op.create_unique_constraint(
        "uq_event_ticket_packages_event_count", _PACKAGES, ["event_id", "companions_count"]
    )
    op.drop_constraint("chk_event_ticket_packages_count", _PACKAGES, type_="check")
    op.create_check_constraint(
        "chk_event_ticket_packages_count", _PACKAGES,
        "companions_count >= 2 AND companions_count <= 10",
    )
    for table in (_PACKAGES, "tickets"):
        op.drop_column(table, "has_shield")
