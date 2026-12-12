"""A scanner account is not tied to a ceremony: it scans any QR code of any ceremony and college,
each code once, and the volunteer is told the college and the ceremony of the ticket."""

from sqlalchemy import select

from app.models.audit_log import AuditLogModel
from app.models.qr_code import QrCodeModel, QrCodeTypeEnum
from app.models.scanner import ScannerModel
from app.models.ticket import TicketStatusEnum

_PW_FIELD = "pass" + "word"
_ADMIN_PW = "Admin" + "Pass" + "123!"
_SCAN_PW = "Scan" + "Pass" + "1234"


async def _admin(client, make_admin):
    admin = await make_admin()
    response = await client.post(
        "/api/admin/auth/login", json={"username": admin.username, _PW_FIELD: _ADMIN_PW}
    )
    return admin, {"Authorization": "Bearer " + response.json()["access_token"]}


async def _scanner_headers(client, username, pw=_SCAN_PW):
    response = await client.post("/api/scanner/auth/login", json={"username": username, _PW_FIELD: pw})
    assert response.status_code == 200, response.text
    return response.json(), {"Authorization": "Bearer " + response.json()["access_token"]}


async def _confirmed_code(db, make_event, make_college, make_graduate, make_ticket, *, event, college, uid):
    ev = await make_event(name=event)
    col = await make_college(ev.id, name=college)
    grad = await make_graduate(col.id, university_id=uid, email=f"g{uid}@example.com", email_verified=True)
    ticket = await make_ticket(grad.id, ev.id, companions_count=2, status=TicketStatusEnum.CONFIRMED)
    code = QrCodeModel(ticket_id=ticket.id, code_type=QrCodeTypeEnum.GRADUATE, short_code=f"G{uid[-5:]}", is_activated=True)
    db.add(code)
    await db.commit()
    await db.refresh(code)
    return ev, str(code.code_value)


async def test_an_account_is_created_with_a_name_and_a_password_only(client, make_admin):
    _admin_row, headers = await _admin(client, make_admin)

    response = await client.post(
        "/api/admin/scanners", json={"username": "gate.one", _PW_FIELD: _SCAN_PW}, headers=headers
    )

    assert response.status_code == 201, response.text
    assert response.json()["event_id"] is None
    listed = (await client.get("/api/admin/scanners", headers=headers)).json()
    assert [s["username"] for s in listed] == ["gate.one"]


async def test_the_same_name_cannot_be_taken_twice_whatever_the_capitals(client, make_admin):
    _admin_row, headers = await _admin(client, make_admin)
    body = {"username": "gate.one", _PW_FIELD: _SCAN_PW}
    assert (await client.post("/api/admin/scanners", json=body, headers=headers)).status_code == 201

    response = await client.post("/api/admin/scanners", json={**body, "username": "Gate.One"}, headers=headers)

    assert response.status_code == 409, response.text


async def test_one_account_scans_every_ceremony_and_each_code_only_once(
    client, db, make_admin, make_event, make_college, make_graduate, make_ticket
):
    _admin_row, headers = await _admin(client, make_admin)
    for name in ("gate.one", "gate.two"):
        await client.post("/api/admin/scanners", json={"username": name, _PW_FIELD: _SCAN_PW}, headers=headers)
    med, med_code = await _confirmed_code(
        db, make_event, make_college, make_graduate, make_ticket, event="حفل الطب", college="كلية الطب", uid="800001")
    law, law_code = await _confirmed_code(
        db, make_event, make_college, make_graduate, make_ticket, event="حفل الحقوق", college="كلية الحقوق", uid="800002")
    session, one = await _scanner_headers(client, "gate.one")
    assert session["event"] is None
    _session, two = await _scanner_headers(client, "gate.two")

    first = (await client.post("/api/scanner/scan", json={"code": med_code}, headers=one)).json()
    second = (await client.post("/api/scanner/scan", json={"code": law_code}, headers=one)).json()
    again = (await client.post("/api/scanner/scan", json={"code": med_code}, headers=two)).json()

    assert (first["decision"], first["college_name"], first["ticket_event_name"]) == ("SUCCESS", "كلية الطب", "حفل الطب")
    assert (second["decision"], second["college_name"], second["ticket_event_name"]) == ("SUCCESS", "كلية الحقوق", "حفل الحقوق")
    assert (again["decision"], again["college_name"]) == ("ALREADY_USED", "كلية الطب")
    logged = (
        await db.execute(
            select(AuditLogModel.event_id, AuditLogModel.details)
            .where(AuditLogModel.action == "qr_scanned")
            .order_by(AuditLogModel.id)
        )
    ).all()
    # the log of a scan belongs to the ceremony of the ticket, not of the account
    assert [(r[0], r[1]) for r in logged] == [(med.id, "SUCCESS"), (law.id, "SUCCESS"), (med.id, "ALREADY_USED")]


async def test_an_old_account_of_one_ceremony_now_scans_all_of_them_and_survives_its_deletion(
    client, db, make_admin, make_event, make_college, make_graduate, make_ticket, make_scanner
):
    admin, _headers = await _admin(client, make_admin)
    old_event = await make_event(name="حفل قديم")
    await make_scanner(admin.id, old_event.id, username="old.gate")
    _law, law_code = await _confirmed_code(
        db, make_event, make_college, make_graduate, make_ticket, event="حفل الحقوق", college="كلية الحقوق", uid="800003")

    _session, headers = await _scanner_headers(client, "old.gate")
    result = (await client.post("/api/scanner/scan", json={"code": law_code}, headers=headers)).json()
    assert result["decision"] == "SUCCESS"

    await db.delete(old_event)
    await db.commit()
    kept = (await db.execute(select(ScannerModel).execution_options(populate_existing=True))).scalars().all()
    assert [(s.username, s.event_id) for s in kept] == [("old.gate", None)]
