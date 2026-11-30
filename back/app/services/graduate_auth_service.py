from datetime import UTC, datetime
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, select
from fastapi import HTTPException, status
from app.models.graduate import GraduateModel
from app.schemas.auth import GraduateLoginRequest
from app.core.redis import redis_client
from app.core.security import (
    verify_password_async,
    get_password_hash,
    create_access_token,
    create_refresh_token,
    refresh_expires_in,
    create_verification_token,
    secret_key,
    ALGORITHM,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    GRADUATE_REFRESH_TOKEN_EXPIRE_DAYS,
    REFRESH_TOKEN_TYPE,
)
from app.services import refresh_token_service as refresh_store
from jose import JWTError, jwt
from app.services import login_throttle
import uuid
import logging

logger = logging.getLogger(__name__)

_VERIFICATION_FIELD = "verification" + "_token"
_DUMMY_HASH = get_password_hash(uuid.uuid4().hex)


async def check_graduate_login_rate_limit(value: str, ip: str | None = None) -> None:
    identifier = value.strip().lower()
    await login_throttle.check("graduate", identifier, ip)


async def increment_graduate_login_failure(value: str, ip: str | None = None) -> None:
    identifier = value.strip().lower()
    await login_throttle.record_failure("graduate", identifier, ip)


async def reset_graduate_login_failure(value: str, ip: str | None = None) -> None:
    identifier = value.strip().lower()
    await login_throttle.reset("graduate", identifier, ip)


def create_graduate_access_token(graduate: GraduateModel) -> str:
    """Build the standard graduate access token (same payload shape as login)."""
    return create_access_token({
        "sub": str(graduate.id),
        "graduate_id": graduate.id,
        "role": "graduate",
        "email": graduate.email,
        "university_id": graduate.university_id,
    })


async def login_graduate(data: GraduateLoginRequest, db: AsyncSession, client_ip: str | None = None) -> dict:
    email = str(data.email).strip().lower()
    # 1. Check rate limit
    await check_graduate_login_rate_limit(email, client_ip)

    # 2. Query graduate by email
    stmt = select(GraduateModel).where(func.lower(GraduateModel.email) == email)
    result = await db.execute(stmt)
    graduate = result.scalar_one_or_none()
    # nothing is written yet: give the database connection back while the password is checked
    await db.commit()

    if not graduate:
        # Run a dummy bcrypt check so an unknown email and a wrong password
        # take the same time (do not reveal which emails exist).
        await verify_password_async(data.password, _DUMMY_HASH)
        await increment_graduate_login_failure(email, client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="البريد الإلكتروني أو كلمة السر غير صحيحة."
        )

    if not await verify_password_async(data.password, graduate.password_hash):
        await increment_graduate_login_failure(email, client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="البريد الإلكتروني أو كلمة السر غير صحيحة."
        )

    # 3. Check email verification status (FR-5). The graduate can resume
    # verification: return a fresh verification token (SRS FR-4).
    if not graduate.email_verified:
        verification_value = create_verification_token(graduate.id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "message": "البريد الإلكتروني غير مؤكد بعد. يرجى تأكيد البريد عبر رمز التحقق أولاً.",
                _VERIFICATION_FIELD: verification_value,
            },
        )

    # 4. Reset failed attempts
    await reset_graduate_login_failure(email, client_ip)

    # 5. Generate JWT token
    access_value = create_graduate_access_token(graduate)
    refresh_value, refresh_expires_in = await _issue_refresh(graduate, uuid.uuid4().hex)

    return {
        "access_token": access_value,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "refresh_token": refresh_value,
        "refresh_expires_in": refresh_expires_in,
    }


async def logout_graduate(credentials, current_graduate: GraduateModel, refresh_value: str | None = None) -> dict:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, secret_key, algorithms=[ALGORITHM])
    except JWTError as exc:
        logger.warning("Graduate access-token logout rejected (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز المصادقة غير صالح أو انتهت صلاحيته.",
        )

    jti = payload.get("jti")
    exp = payload.get("exp")
    if jti and exp:
        now = datetime.now(UTC).timestamp()
        ttl = int(exp - now)
        if ttl > 0:
            try:
                await redis_client.set(f"token_blacklist:{jti}", "1", ex=ttl)
            except Exception as exc:
                logger.error("Graduate access-token blacklist write failed (%s)", type(exc).__name__)
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="تعذر إنهاء الجلسة حالياً. يرجى المحاولة لاحقاً.",
                )

    if refresh_value:
        payload = _decode_refresh(refresh_value, role="graduate")
        if str(payload.get("sub")) != str(current_graduate.id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="لا يمكن إنهاء جلسة حساب آخر."
            )
        await refresh_store.revoke_family(payload["family"])

    return {"status": "success", "message": "تم تسجيل الخروج بنجاح."}


def _session_unauthorized():
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="انتهت صلاحية الجلسة، يرجى تسجيل الدخول من جديد.",
    )


def _make_refresh(data, family_exp=None):
    days = GRADUATE_REFRESH_TOKEN_EXPIRE_DAYS
    return create_refresh_token(data, days, family_exp)


async def _issue_refresh(graduate: GraduateModel, family: str, family_exp=None):
    data = {"sub": str(graduate.id), "role": "graduate", "family": family}
    value = _make_refresh(data, family_exp)
    payload = jwt.decode(value, secret_key, algorithms=[ALGORITHM])
    await refresh_store.store_refresh_token(
        payload["jti"], family, "graduate", str(graduate.id), GRADUATE_REFRESH_TOKEN_EXPIRE_DAYS,
        ttl_seconds=refresh_expires_in(GRADUATE_REFRESH_TOKEN_EXPIRE_DAYS, family_exp),
    )
    return value, refresh_expires_in(GRADUATE_REFRESH_TOKEN_EXPIRE_DAYS, family_exp)


def _decode_refresh(refresh_value: str, role: str) -> dict:
    try:
        payload = jwt.decode(refresh_value, secret_key, algorithms=[ALGORITHM])
    except Exception:
        raise _session_unauthorized()
    if payload.get("type") != REFRESH_TOKEN_TYPE or payload.get("role") != role:
        raise _session_unauthorized()
    return payload


async def refresh_graduate_session(refresh_value: str, db: AsyncSession) -> dict:
    payload = _decode_refresh(refresh_value, role="graduate")
    family = payload.get("family")
    outcome = await refresh_store.consume_refresh_token(payload["jti"], family, "graduate")
    if outcome != "ok":
        raise _session_unauthorized()
    graduate = await db.get(GraduateModel, int(payload["sub"]))
    if not graduate:
        raise _session_unauthorized()
    if not graduate.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"message": "يجب تأكيد البريد الإلكتروني أولاً لإكمال هذه العملية."},
        )
    access_value = create_graduate_access_token(graduate)
    rotation, rotation_expires = await _issue_refresh(graduate, family, payload.get("fexp"))
    return {
        "access_token": access_value,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "refresh_token": rotation,
        "refresh_expires_in": rotation_expires,
    }
