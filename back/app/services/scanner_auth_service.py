"""Scanner authentication (FR-23, D11).

Scanner sessions mirror the admin/graduate login patterns: a Redis
failed-attempt counter (fail-open), a dummy bcrypt check for unknown
usernames so timing does not reveal which accounts exist, and a single
generic error message. The issued token carries ``role="scanner"`` and lives
for 12 hours (D11) instead of the regular 2-hour access-token lifetime.
"""

import logging
from app.services import login_throttle
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from jose import jwt
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import messages
from app.core.redis import redis_client
from app.core.security import (
    ALGORITHM,
    SCANNER_REFRESH_TOKEN_EXPIRE_DAYS,
    REFRESH_TOKEN_TYPE,
    create_access_token,
    create_refresh_token,
    refresh_expires_in,
    get_password_hash,
    secret_key,
    verify_password_async,
)
from app.models.event import EventModel
from app.models.scanner import ScannerModel
from app.schemas.scanner_auth import ScannerLoginRequest
from app.services import refresh_token_service as refresh_store

logger = logging.getLogger(__name__)

SCANNER_TOKEN_EXPIRE_HOURS = 12
_DUMMY_HASH = get_password_hash(uuid.uuid4().hex)


async def check_scanner_login_rate_limit(value: str, ip: str | None = None) -> None:
    identifier = value
    await login_throttle.check("scanner", identifier, ip)


async def increment_scanner_login_failure(value: str, ip: str | None = None) -> None:
    identifier = value
    await login_throttle.record_failure("scanner", identifier, ip)


async def reset_scanner_login_failure(value: str, ip: str | None = None) -> None:
    identifier = value
    await login_throttle.reset("scanner", identifier, ip)


def create_scanner_access_token(scanner: ScannerModel, family: str | None = None) -> str:
    """Build a scanner token (D11).

    The event is carried for convenience only; every protected route must read
    the scanner row from the database rather than trust this claim.
    """
    claims = {
        "sub": str(scanner.id),
        "scanner_id": scanner.id,
        "role": "scanner",
        "event_id": scanner.event_id,
    }
    if family:
        claims["family"] = family
    return create_access_token(
        claims,
        expires_delta=timedelta(hours=SCANNER_TOKEN_EXPIRE_HOURS),
    )


async def login_scanner(data: ScannerLoginRequest, db: AsyncSession, client_ip: str | None = None) -> dict:
    # the user name is not case sensitive (a volunteer reads it aloud or types it on a phone), and the
    # failure counter is kept per lower-case name so a changed capital letter is not a fresh set of tries
    username = data.username.strip().lower()
    await check_scanner_login_rate_limit(username, client_ip)

    result = await db.execute(
        select(ScannerModel).where(func.lower(ScannerModel.username) == username)
    )
    candidates = list(result.scalars().all())
    # nothing is written yet: give the database connection back while the password is checked
    await db.commit()

    if not candidates:
        await verify_password_async(data.password, _DUMMY_HASH)
        await increment_scanner_login_failure(username, client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=messages.SCANNER_LOGIN_FAILED,
        )

    matches = [
        scanner
        for scanner in candidates
        if await verify_password_async(data.password, scanner.password_hash)
    ]

    if data.event_id is not None:
        matches = [scanner for scanner in matches if scanner.event_id == data.event_id]

    if not matches:
        await increment_scanner_login_failure(username, client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=messages.SCANNER_LOGIN_FAILED,
        )

    # two old accounts of one ceremony that differ only by capitals ("Gate1" and "gate1", allowed
    # before the name stopped being case sensitive): the exact spelling wins, the event is not asked
    if len(matches) > 1 and len({scanner.event_id for scanner in matches}) == 1:
        exact = [scanner for scanner in matches if scanner.username == data.username.strip()]
        matches = exact[:1] or sorted(matches, key=lambda scanner: scanner.id)[:1]

    if len(matches) > 1:
        matching_event_ids = [scanner.event_id for scanner in matches]
        events = (
            await db.execute(
                select(EventModel)
                .where(EventModel.id.in_(matching_event_ids))
                .order_by(EventModel.event_date, EventModel.id)
            )
        ).scalars().all()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": messages.SCANNER_EVENT_REQUIRED,
                "code": "SCANNER_EVENT_REQUIRED",
                "events": [
                    {
                        "id": event.id,
                        "name": event.name,
                        "event_date": event.event_date.isoformat(),
                    }
                    for event in events
                ],
            },
        )

    scanner = matches[0]

    await reset_scanner_login_failure(username, client_ip)

    family = uuid.uuid4().hex
    access_value = create_scanner_access_token(scanner, family)

    event = await db.get(EventModel, scanner.event_id)

    refresh_value, refresh_expires_in = await _issue_refresh(scanner, family)

    return {
        "access_token": access_value,
        "token_type": "bearer",
        "expires_in": SCANNER_TOKEN_EXPIRE_HOURS * 3600,
        "refresh_token": refresh_value,
        "refresh_expires_in": refresh_expires_in,
        "event": event,
    }


async def logout_scanner(credentials, scanner: ScannerModel) -> dict:
    raw = credentials.credentials
    try:
        payload = jwt.decode(raw, secret_key, algorithms=[ALGORITHM])
        jti = payload.get("jti")
        exp = payload.get("exp")

        if jti and exp:
            now = datetime.now(UTC).timestamp()
            ttl = int(exp - now)
            if ttl > 0:
                await redis_client.set(f"token_blacklist:{jti}", "1", ex=ttl)
        # End the whole session: the refresh token must not outlive the logout.
        family = payload.get("family")
        if family:
            await refresh_store.revoke_family(family)
        else:
            await refresh_store.revoke_subject(str(scanner.id), "scanner")
    except Exception:
        logger.warning("Scanner logout token revocation failed", exc_info=True)

    return {"status": "success", "message": "تم تسجيل الخروج بنجاح."}


def _session_unauthorized():
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="انتهت صلاحية الجلسة، يرجى تسجيل الدخول من جديد.",
    )


def _make_refresh(data, family_exp=None):
    days = SCANNER_REFRESH_TOKEN_EXPIRE_DAYS
    return create_refresh_token(data, days, family_exp)


async def _issue_refresh(scanner: ScannerModel, family: str, family_exp=None):
    data = {"sub": str(scanner.id), "role": "scanner", "family": family}
    value = _make_refresh(data, family_exp)
    payload = jwt.decode(value, secret_key, algorithms=[ALGORITHM])
    await refresh_store.store_refresh_token(
        payload["jti"], family, "scanner", str(scanner.id), SCANNER_REFRESH_TOKEN_EXPIRE_DAYS,
        ttl_seconds=refresh_expires_in(SCANNER_REFRESH_TOKEN_EXPIRE_DAYS, family_exp),
    )
    return value, refresh_expires_in(SCANNER_REFRESH_TOKEN_EXPIRE_DAYS, family_exp)


def _decode_refresh(refresh_value: str, role: str) -> dict:
    try:
        payload = jwt.decode(refresh_value, secret_key, algorithms=[ALGORITHM])
    except Exception:
        raise _session_unauthorized()
    if payload.get("type") != REFRESH_TOKEN_TYPE or payload.get("role") != role:
        raise _session_unauthorized()
    return payload


async def refresh_scanner_session(refresh_value: str, db: AsyncSession) -> dict:
    payload = _decode_refresh(refresh_value, role="scanner")
    family = payload.get("family")
    outcome = await refresh_store.consume_refresh_token(payload["jti"], family, "scanner")
    if outcome != "ok":
        raise _session_unauthorized()
    scanner = await db.get(ScannerModel, int(payload["sub"]))
    if not scanner:
        raise _session_unauthorized()
    access_value = create_scanner_access_token(scanner, family)
    event = await db.get(EventModel, scanner.event_id)
    rotation, rotation_expires = await _issue_refresh(scanner, family, payload.get("fexp"))
    return {
        "access_token": access_value,
        "token_type": "bearer",
        "expires_in": SCANNER_TOKEN_EXPIRE_HOURS * 3600,
        "refresh_token": rotation,
        "refresh_expires_in": rotation_expires,
        "event": event,
    }
