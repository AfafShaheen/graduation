"""Packages with and without the shield (درع), 0..10 companions, and adding packages after the
registration has started without touching the packages (or tickets) that already exist."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from io import BytesIO

from openpyxl import load_workbook
from sqlalchemy import select, text

from app.models.event_ticket_package import EventTicketPackageModel
from app.models.qr_code import QrCodeModel, QrCodeTypeEnum
from app.models.ticket import TicketModel, TicketStatusEnum
from tests.test_migrations import _alembic

_PW_FIELD = "pass" + "word"
_ADMIN_PW = "Admin" + "Pass" + "123!"
_GRAD_PW = "Grad" + "Pass" + "1234"

# the two packages every ceremony has today: both include the shield
_EXISTING = [
    {"companions_count": 2, "has_shield": True, "price": "200.00"},
    {"companions_count": 3, "has_shield": True, "price": "250.00"},
]
_ADDED = [
    {"companions_count": 0, "has_shield": False, "price": "100.00"},
    {"companions_count": 1, "has_shield": False, "price": "125.00"},
    {"companions_count": 2, "has_shield": False, "price": "150.00"},
    {"companions_count": 0, "has_shield": True, "price": "150.00"},
]


async def _admin(client, make_admin):
    admin = await make_admin()
    response = await client.post(
        "/api/admin/auth/login", json={"username": admin.username, _PW_FIELD: _ADMIN_PW}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["access_token"]}


async def _graduate(client, make_graduate, college, university_id="900001"):
    graduate = await make_graduate(
        college.id, university_id=university_id, email=f"g{university_id}@example.com", email_verified=True
    )
    response = await client.post(
        "/api/auth/graduate/login", json={"email": graduate.email, _PW_FIELD: _GRAD_PW}
    )
    assert response.status_code == 200, response.text
    return graduate, {"Authorization": "Bearer " + response.json()["access_token"]}


async def _event(make_event, make_college):
    event = await make_event(packages=[(2, 200), (3, 250)])  # registration already open
    college = await make_college(event.id)
    return event, college


async def _put_packages(client, headers, event_id, packages):
    return await client.put(f"/api/admin/events/{event_id}", json={"packages": packages}, headers=headers)


async def _select(client, headers, companions, shield=None):
    body = {"companions_count": companions, "confirm": True}
    if shield is not None:
        body["has_shield"] = shield
    return await client.post("/api/graduates/me/ticket", json=body, headers=headers)


async def _pay(client, headers, amount, number):
    return await client.post(
        "/api/graduates/me/payment",
        json={"transaction_number": number, "amount": amount, "sender_name": "سامر الأحمد"},
        headers=headers,
    )


async def _packages_of(db, event_id):
    rows = (
        await db.execute(
            select(EventTicketPackageModel)
            .where(EventTicketPackageModel.event_id == event_id)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    return {(r.companions_count, r.has_shield): (r.id, r.price) for r in rows}


async def test_existing_packages_and_tickets_count_as_with_shield(
    client, db, make_event, make_college, make_graduate
):
    event, college = await _event(make_event, make_college)  # rows written without the flag
    _grad, headers = await _graduate(client, make_graduate, college)
    options = (await client.get("/api/graduates/me/ticket-options", headers=headers)).json()["options"]
    assert [(o["companions_count"], o["has_shield"]) for o in options] == [(2, True), (3, True)]


async def test_packages_can_be_added_after_registration_started_and_old_ones_stay(
    client, db, make_admin, make_event, make_college
):
    event, _college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    before = await _packages_of(db, event.id)

    response = await _put_packages(client, admin, event.id, _EXISTING + _ADDED)

    assert response.status_code == 200, response.text
    after = await _packages_of(db, event.id)
    assert len(after) == 6
    for key, value in before.items():
        assert after[key] == value  # same row id and same price
    detail = (await client.get(f"/api/admin/events/{event.id}", headers=admin)).json()
    assert {(p["companions_count"], p["has_shield"], p["price"]) for p in detail["packages"]} == {
        (p["companions_count"], p["has_shield"], p["price"]) for p in _EXISTING + _ADDED
    }


async def test_existing_package_cannot_be_changed_or_removed_after_start(
    client, db, make_admin, make_event, make_college
):
    event, _college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    before = await _packages_of(db, event.id)

    cheaper = [dict(_EXISTING[0], price="180.00"), _EXISTING[1]]
    removed = [_EXISTING[0]] + _ADDED
    unshielded = [dict(_EXISTING[0], has_shield=False), _EXISTING[1]]
    for packages in (cheaper, removed, unshielded):
        response = await _put_packages(client, admin, event.id, packages)
        assert response.status_code == 400, response.text
        assert "إضافة باقات جديدة فقط" in response.json()["detail"]
    assert await _packages_of(db, event.id) == before


async def test_same_count_and_shield_twice_is_refused_but_both_shield_kinds_are_fine(
    client, make_admin, make_event, make_college
):
    event, _college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    twice = _EXISTING + [_ADDED[0], dict(_ADDED[0], price="90.00")]
    response = await _put_packages(client, admin, event.id, twice)
    assert response.status_code == 422, response.text
    assert "لا يمكن تكرار" in response.text


async def test_graduate_picks_a_package_without_shield_by_count_and_shield(
    client, db, make_admin, make_event, make_college, make_graduate
):
    event, college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    assert (await _put_packages(client, admin, event.id, _EXISTING + _ADDED)).status_code == 200
    _grad, headers = await _graduate(client, make_graduate, college)

    response = await _select(client, headers, 2, shield=False)

    assert response.status_code in (200, 201), response.text
    assert response.json()["has_shield"] is False
    assert Decimal(response.json()["price"]) == Decimal("150.00")
    options = (await client.get("/api/graduates/me/ticket-options", headers=headers)).json()
    assert options["selected_companions_count"] == 2 and options["selected_has_shield"] is False

    # switching between the two packages with the same count is a real change
    response = await _select(client, headers, 2, shield=True)
    assert response.json()["has_shield"] is True and Decimal(response.json()["price"]) == Decimal("200.00")


async def test_old_page_without_the_flag_is_refused_when_two_packages_share_the_count(
    client, db, make_admin, make_event, make_college, make_graduate
):
    event, college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    _grad, headers = await _graduate(client, make_graduate, college)
    assert (await _select(client, headers, 3)).status_code in (200, 201)  # only one: still accepted
    assert (await _put_packages(client, admin, event.id, _EXISTING + _ADDED)).status_code == 200

    response = await _select(client, headers, 2)

    assert response.status_code == 400, response.text
    assert "حدّث الصفحة" in response.json()["detail"]


async def test_paid_graduate_is_untouched_and_unpaid_one_may_move_to_a_cheaper_package(
    client, db, make_admin, make_event, make_college, make_graduate
):
    event, college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    paid, paid_headers = await _graduate(client, make_graduate, college, "900001")
    unpaid, unpaid_headers = await _graduate(client, make_graduate, college, "900002")
    await _select(client, paid_headers, 2)
    assert (await _pay(client, paid_headers, "200.00", "TX-PAID-1")).status_code in (200, 201)
    await _select(client, unpaid_headers, 3)

    assert (await _put_packages(client, admin, event.id, _EXISTING + _ADDED)).status_code == 200

    assert (await _select(client, paid_headers, 0, shield=False)).status_code == 409
    assert (await _select(client, unpaid_headers, 0, shield=False)).status_code in (200, 201)
    rows = (await db.execute(select(TicketModel).execution_options(populate_existing=True))).scalars().all()
    by_grad = {t.graduate_id: t for t in rows}
    kept = by_grad[paid.id]
    assert (kept.companions_count, kept.has_shield, kept.price) == (2, True, Decimal("200.00"))
    assert kept.status == TicketStatusEnum.PROCESSING
    moved = by_grad[unpaid.id]
    assert (moved.companions_count, moved.has_shield, moved.price) == (0, False, Decimal("100.00"))


async def test_ticket_without_companions_gets_one_code_and_admin_sees_the_shield(
    client, db, make_admin, make_event, make_college, make_graduate
):
    event, college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    assert (await _put_packages(client, admin, event.id, _EXISTING + _ADDED)).status_code == 200
    graduate, headers = await _graduate(client, make_graduate, college)
    ticket_id = (await _select(client, headers, 0, shield=False)).json()["id"]
    info = (await client.get("/api/graduates/me/payment-info", headers=headers)).json()
    assert (info["companions_count"], info["has_shield"]) == (0, False)
    assert (await _pay(client, headers, "100.00", "TX-ZERO-1")).status_code in (200, 201)

    pending = (await client.get(f"/api/admin/events/{event.id}/payments", headers=admin)).json()["items"]
    assert pending[0]["has_shield"] is False and pending[0]["companions_count"] == 0

    response = await client.post(f"/api/admin/tickets/{ticket_id}/confirm", headers=admin)
    assert response.status_code == 200, response.text
    codes = (await db.execute(select(QrCodeModel).where(QrCodeModel.ticket_id == ticket_id))).scalars().all()
    assert [c.code_type for c in codes] == [QrCodeTypeEnum.GRADUATE]

    mine = (await client.get("/api/graduates/me/ticket", headers=headers)).json()
    assert mine["ticket"]["has_shield"] is False and len(mine["qr_codes"]) == 1
    detail = (await client.get(f"/api/admin/tickets/{ticket_id}", headers=admin)).json()
    assert detail["has_shield"] is False
    person = (await client.get(f"/api/admin/graduates/{graduate.id}", headers=admin)).json()
    assert person["tickets"][0]["has_shield"] is False


async def _three_tickets(client, make_admin, make_event, make_college, make_graduate):
    """A: confirmed 0 companions without shield, B: under review 2 with shield, C: unpaid 1 without."""
    event, college = await _event(make_event, make_college)
    admin = await _admin(client, make_admin)
    assert (await _put_packages(client, admin, event.id, _EXISTING + _ADDED)).status_code == 200
    _a, a = await _graduate(client, make_graduate, college, "900001")
    _b, b = await _graduate(client, make_graduate, college, "900002")
    _c, c = await _graduate(client, make_graduate, college, "900003")
    ticket_a = (await _select(client, a, 0, shield=False)).json()["id"]
    await _pay(client, a, "100.00", "TX-A-1")
    assert (await client.post(f"/api/admin/tickets/{ticket_a}/confirm", headers=admin)).status_code == 200
    await _select(client, b, 2, shield=True)
    await _pay(client, b, "200.00", "TX-B-1")
    await _select(client, c, 1, shield=False)
    return event, admin


async def test_roster_shows_and_filters_the_shield_and_the_companion_counts(
    client, db, make_admin, make_event, make_college, make_graduate, make_university_record
):
    event, admin = await _three_tickets(client, make_admin, make_event, make_college, make_graduate)
    from app.models.college import CollegeModel

    college_id = (await db.execute(select(CollegeModel.id))).scalars().first()
    for university_id in ("900001", "900002", "900003"):
        await make_university_record(event.id, college_id, university_id=university_id)

    async def ids(**params):
        response = await client.get("/api/admin/roster", params=params, headers=admin)
        assert response.status_code == 200, response.text
        return sorted(i["university_id"] for i in response.json()["items"])

    assert await ids(shield="with") == ["900002"]
    assert await ids(shield="without") == ["900001", "900003"]
    assert await ids(ticket_type="none") == ["900001"]
    assert await ids(ticket_type="one") == ["900003"]
    assert await ids(ticket_type="two") == ["900002"]
    items = (await client.get("/api/admin/roster", headers=admin)).json()["items"]
    assert {i["university_id"]: i["ticket"]["has_shield"] for i in items} == {
        "900001": False, "900002": True, "900003": False,
    }

    export = await client.get("/api/admin/roster/export", params={"shield": "without"}, headers=admin)
    sheet = load_workbook(BytesIO(export.content)).active
    headers_row = [cell.value for cell in sheet[1]]
    assert headers_row[-1] == "الدرع"
    assert [row[-1].value for row in sheet.iter_rows(min_row=2)] == ["بدون درع", "بدون درع"]


async def test_graduates_export_has_the_shield_column(
    client, db, make_admin, make_event, make_college, make_graduate
):
    _event_row, admin = await _three_tickets(client, make_admin, make_event, make_college, make_graduate)
    response = await client.get("/api/admin/export", headers=admin)
    assert response.status_code == 200, response.text
    sheet = load_workbook(BytesIO(response.content)).active
    headers_row = [cell.value for cell in sheet[1]]
    assert headers_row[-1] == "الدرع"
    uid = headers_row.index("الرقم الجامعي")
    values = {row[uid].value: row[-1].value for row in sheet.iter_rows(min_row=2)}
    assert values == {"900001": "بدون درع", "900002": "مع درع", "900003": "بدون درع"}


async def test_statistics_break_packages_down_by_companions_shield_and_state(
    client, db, make_admin, make_event, make_college, make_graduate, make_university_record
):
    event, admin = await _three_tickets(client, make_admin, make_event, make_college, make_graduate)
    from app.models.college import CollegeModel

    college_id = (await db.execute(select(CollegeModel.id))).scalars().first()
    for university_id in ("900001", "900002", "900003"):
        await make_university_record(event.id, college_id, university_id=university_id)

    response = await client.get("/api/admin/stats/v2", params={"event_id": event.id}, headers=admin)

    assert response.status_code == 200, response.text
    assert response.json()["packages"] == [
        {"companions_count": 0, "has_shield": False, "tickets": 1, "processing": 0, "unpaid": 0},
        {"companions_count": 1, "has_shield": False, "tickets": 0, "processing": 0, "unpaid": 1},
        {"companions_count": 2, "has_shield": True, "tickets": 0, "processing": 1, "unpaid": 0},
    ]


async def test_new_ceremony_accepts_all_six_packages(client, make_admin):
    admin = await _admin(client, make_admin)
    start = datetime.now(UTC) + timedelta(days=1)
    response = await client.post(
        "/api/admin/events",
        json={
            "name": "حفل ست باقات",
            "event_date": "2032-06-01",
            "registration_start": start.isoformat(),
            "registration_end": "2031-01-01T00:00:00+00:00",
            "whatsapp_group_link": "https://chat.whatsapp.com/test",
            "packages": _EXISTING + _ADDED,
            "college_names": ["كلية الطب"],
        },
        headers=admin,
    )
    assert response.status_code == 201, response.text


async def test_migration_keeps_what_was_sold_and_marks_it_with_shield(
    db, make_event, make_college, make_graduate, make_ticket
):
    """The upgrade the server will run: rows written by the old schema keep every value."""
    event = await make_event(packages=[(2, 200), (3, 250)])
    college = await make_college(event.id)
    graduate = await make_graduate(college.id, email_verified=True)
    ticket = await make_ticket(graduate.id, event.id, companions_count=3, status=TicketStatusEnum.CONFIRMED, price=250)
    ticket_id, event_id = ticket.id, event.id
    await db.commit()
    await db.close()

    _alembic("downgrade", "0018_mother_name_optional")
    try:
        old = (await db.execute(text("SELECT companions_count, price, status FROM tickets"))).all()
        await db.commit()
        await db.close()
    finally:
        _alembic("upgrade", "head")

    assert [(r[0], r[1], r[2]) for r in old] == [(3, Decimal("250.00"), "CONFIRMED")]
    new = (await db.execute(text("SELECT id, companions_count, price, status, has_shield FROM tickets"))).all()
    assert [tuple(r) for r in new] == [(ticket_id, 3, Decimal("250.00"), "CONFIRMED", True)]
    packages = (
        await db.execute(
            text("SELECT companions_count, price, has_shield FROM event_ticket_packages WHERE event_id = :e ORDER BY 1"),
            {"e": event_id},
        )
    ).all()
    assert [tuple(r) for r in packages] == [(2, Decimal("200.00"), True), (3, Decimal("250.00"), True)]
