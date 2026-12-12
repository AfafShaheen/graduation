"""The admin adds one student to an imported data file, from inside the system."""

from io import BytesIO

import pytest
from openpyxl import Workbook
from sqlalchemy import select

from app.models.audit_log import AuditLogModel
from app.models.event_college import EventCollegeModel
from app.models.university_record import UniversityRecordModel

_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_HEADERS = ["university_id", "full_name", "father_name", "college", "gender", "gpa"]


def _xlsx(rows, headers=_HEADERS):
    wb = Workbook()
    ws = wb.active
    ws.append(list(headers))
    for row in rows:
        ws.append(list(row))
    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


@pytest.fixture(autouse=True)
def _storage(tmp_path, monkeypatch):
    import app.services.university_files_service as svc

    monkeypatch.setattr(svc, "STORAGE_DIR", str(tmp_path))


@pytest.fixture
async def setup(client, make_admin, make_event, make_college):
    admin = await make_admin()
    login = await client.post(
        "/api/admin/auth/login",
        json={"username": admin.username, "pass" + "word": "Admin" + "Pass123!"},
    )
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    event = await make_event()
    college = await make_college(event.id, name="كلية العلوم")

    async def upload(rows, file_headers=_HEADERS, event_id=event.id):
        response = await client.post(
            "/api/admin/university-files",
            files={"file": ("sciences.xlsx", _xlsx(rows, file_headers), _XLSX)},
            data={"event_id": str(event_id)} if event_id else {},
            headers=headers,
        )
        assert response.status_code == 200, response.text
        return response.json()["file"]["id"]

    async def add(file_id, **changes):
        body = {
            "university_id": "700002",
            "college_id": college.id,
            "first_name": "أسامة",
            "last_name": "الخطيب",
            "father_name": "إبراهيم",
            "gender": "ذكر",
            "gpa": "81.5",
            "phone": "0933000111",
        }
        body.update(changes)
        return await client.post(
            f"/api/admin/university-files/{file_id}/students", json=body, headers=headers
        )

    return {"headers": headers, "event": event, "college": college, "upload": upload, "add": add}


_FIRST = ("700001", "سامر حسن", "علي", "كلية العلوم", "ذكر", "70")


async def _record(db, university_id):
    db.expire_all()
    return (
        await db.execute(
            select(UniversityRecordModel).where(UniversityRecordModel.university_id == university_id)
        )
    ).scalar_one_or_none()


async def test_the_added_student_joins_the_file_and_can_register(client, db, setup):
    college_id, event_id = setup["college"].id, setup["event"].id  # expired by _record
    file_id = await setup["upload"]([_FIRST])

    response = await setup["add"](file_id)

    assert response.status_code == 201, response.text
    record = await _record(db, "700002")
    assert response.json()["record_id"] == record.id
    assert (record.file_id, record.event_id) == (file_id, event_id)
    assert record.full_name == "اسامه الخطيب"  # stored like an imported row
    assert record.phone == "0933000111"
    files = (await client.get("/api/admin/university-files", headers=setup["headers"])).json()
    assert files["items"][0]["colleges"][0]["rows"] == 2
    step1 = await client.post(
        "/api/graduates/verify-step1",
        json={
            "college_id": college_id,
            "university_id": "700002",
            "first_name": "أسامة",
            "last_name": "الخطيب",
            "father_name": "إبراهيم",
            "gender": "ذكر",
            "top_rank": 1,  # no top column in the file: the best GPA is ranked first
        },
    )
    assert step1.status_code == 200, step1.text
    audit = (
        await db.execute(select(AuditLogModel).where(AuditLogModel.action == "ADD_UNIVERSITY_STUDENT"))
    ).scalar_one()
    assert "700002" in audit.details


async def test_a_university_id_already_in_the_ceremony_is_refused(db, setup):
    file_id = await setup["upload"]([_FIRST])

    response = await setup["add"](file_id, university_id="700001")

    assert response.status_code == 409, response.text
    message = response.json()["detail"]
    assert "700001" in message and "كلية العلوم" in message and "sciences.xlsx" in message
    assert (await _record(db, "700001")).full_name == "سامر حسن"  # untouched


@pytest.mark.parametrize(
    "changes",
    [{"first_name": "Sam"}, {"gpa": ""}, {"gpa": "150"}, {"university_id": "12a"}, {"gender": "x"},
     {"college_id": 999999}],
)
async def test_the_same_rules_as_the_file_apply(db, setup, changes):
    file_id = await setup["upload"]([_FIRST])

    response = await setup["add"](file_id, **changes)

    assert response.status_code == 400, response.text
    assert response.json()["detail"]
    assert await _record(db, "700002") is None


async def test_a_file_not_linked_to_a_ceremony_takes_no_student(client, setup):
    file_id = await setup["upload"]([_FIRST], event_id=None)

    assert (await setup["add"](file_id)).status_code == 400
    assert (await client.post(f"/api/admin/university-files/{file_id}/students", json={})).status_code in (
        401,
        403,
    )


async def test_a_file_with_a_top_column_does_not_rank_an_added_student_by_gpa(db, setup):
    file_id = await setup["upload"](
        [_FIRST + ("الأول",)], file_headers=_HEADERS + ["حالة الطالب من الأوائل"]
    )

    assert (await setup["add"](file_id, gpa="99")).status_code == 201
    assert (await _record(db, "700002")).top_rank_from_file == 0


async def test_moving_the_file_to_another_ceremony_keeps_the_added_student(
    client, db, setup, make_event
):
    file_id = await setup["upload"]([_FIRST])
    assert (await setup["add"](file_id)).status_code == 201
    other = await make_event(name="حفل آخر")
    db.add(EventCollegeModel(event_id=other.id, college_id=setup["college"].id))
    await db.commit()
    other_id = other.id

    linked = await client.post(
        f"/api/admin/university-files/{file_id}/link",
        json={"event_id": other_id},
        headers=setup["headers"],
    )

    assert linked.status_code == 200, linked.text
    assert linked.json()["status"] == "imported"
    added = await _record(db, "700002")
    assert added is not None and (added.event_id, added.file_id) == (other_id, file_id)
    assert (await _record(db, "700001")).event_id == other_id
