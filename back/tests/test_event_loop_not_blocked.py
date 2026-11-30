"""Slow CPU work (password hashing, Excel building) must not stop the other requests.

The app serves every request from one event loop, so a 200 ms bcrypt check made on it delays
everybody else. Hashing runs on a small thread pool and workbooks are built on a worker thread."""

import asyncio
import re
import threading
from pathlib import Path

from openpyxl import Workbook

from app.core import security
from app.core.database import engine
from app.services import graduate_auth_service

_PW_FIELD = "pass" + "word"
_ADMIN_PW = "Admin" + "Pass" + "123!"
_GRAD_PW = "Grad" + "Pass" + "1234"
_SERVICES = Path(__file__).resolve().parents[1] / "app" / "services"


async def test_the_loop_keeps_running_while_passwords_are_checked():
    hashed = await security.hash_password_async(_GRAD_PW)
    ticks = 0

    async def ticker():
        nonlocal ticks
        while True:
            await asyncio.sleep(0.01)
            ticks += 1

    task = asyncio.create_task(ticker())
    results = await asyncio.gather(
        *[security.verify_password_async(_GRAD_PW, hashed) for _ in range(8)],
        security.verify_password_async("wrong", hashed),
    )
    task.cancel()

    assert results == [True] * 8 + [False]
    assert ticks >= 10, f"the loop only ran {ticks} times while nine passwords were checked"


def test_no_service_hashes_on_the_event_loop():
    offenders = []
    for path in _SERVICES.glob("*.py"):
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if line.startswith("_DUMMY_HASH"):  # computed once, when the module is imported
                continue
            if re.search(r"\b(verify_password|get_password_hash)\(|bcrypt\.(hashpw|checkpw)", line):
                offenders.append(f"{path.name}:{number}")
    assert offenders == []


async def test_a_login_holds_no_database_connection_while_checking_the_password(
    client, db, make_event, make_college, make_graduate, monkeypatch
):
    event = await make_event()
    college = await make_college(event.id)
    graduate = await make_graduate(college.id, email_verified=True)
    email = graduate.email
    await db.close()
    seen = []
    real = graduate_auth_service.verify_password_async

    async def spy(plain, hashed):
        seen.append(engine.pool.checkedout())
        return await real(plain, hashed)

    monkeypatch.setattr(graduate_auth_service, "verify_password_async", spy)
    before = engine.pool.checkedout()

    response = await client.post("/api/auth/graduate/login", json={"email": email, _PW_FIELD: _GRAD_PW})

    assert response.status_code == 200, response.text
    assert seen == [before]


async def test_excel_files_are_built_off_the_event_loop(client, make_admin, monkeypatch):
    admin = await make_admin()
    login = await client.post(
        "/api/admin/auth/login", json={"username": admin.username, _PW_FIELD: _ADMIN_PW}
    )
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    threads = []
    real_save = Workbook.save

    def save(self, target):
        threads.append(threading.get_ident())
        return real_save(self, target)

    monkeypatch.setattr(Workbook, "save", save)

    for url in ("/api/admin/export", "/api/admin/roster/export", "/api/admin/volunteers/export"):
        response = await client.get(url, headers=headers)
        assert response.status_code == 200, f"{url}: {response.text}"

    assert len(threads) == 3
    assert threading.get_ident() not in threads
