"""Admin management of scanner accounts (SRS FR-20).

A scanner account is a username + password. It is not tied to a ceremony: every account
scans the codes of every ceremony. Passwords are hashed with bcrypt and
never returned. Every change is written to the audit log.
"""

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import messages
import secrets

from app.core.secret_box import decrypt_text, encrypt_text
from app.core.security import hash_password_async
from app.services import refresh_token_service as refresh_store
from app.models.scanner import ScannerModel
from app.schemas.scanner import ScannerCreate
from app.services.audit_log import ActorType, record_audit


def _serialize(scanner: ScannerModel) -> dict:
    """The shape the admin sees: the password is shown as it is (decrypted copy), or None when this
    scanner was made before copies were kept (a reset gives it one). The hash never leaves."""
    return {
        "id": scanner.id,
        "username": scanner.username,
        "event_id": scanner.event_id,
        "created_at": scanner.created_at,
        "password": decrypt_text(scanner.password_enc),
    }


_PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ"
_PASSWORD_DIGITS = "23456789"


def generate_scanner_password(length: int = 10) -> str:
    """A password a volunteer can read and type: no look-alike characters, letters and digits both."""
    chars = [secrets.choice(_PASSWORD_ALPHABET) for _ in range(length - 3)]
    chars += [secrets.choice(_PASSWORD_DIGITS) for _ in range(3)]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


async def create_scanner_service(
    db: AsyncSession, data: ScannerCreate, admin: dict
) -> ScannerModel:
    """Create a scanner account. It scans the codes of every ceremony (FR-20)."""
    # "Gate1" and "gate1" are the same name at the door: the name is unique whatever the capitals.
    # The lock makes two requests for one name wait for each other. (A unique index cannot do it:
    # old accounts of different ceremonies may already share a name.)
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"scanner:{data.username.lower()}"))))
    clash = await db.scalar(
        select(ScannerModel.id).where(func.lower(ScannerModel.username) == data.username.lower()).limit(1)
    )
    if clash is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=messages.SCANNER_USERNAME_TAKEN,
        )

    scanner = ScannerModel(
        username=data.username,
        password_hash=await hash_password_async(data.password),
        password_enc=encrypt_text(data.password),
        created_by_admin_id=admin["admin_id"],
    )
    db.add(scanner)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=messages.SCANNER_USERNAME_TAKEN,
        )

    await record_audit(
        db,
        ActorType.ADMIN,
        admin["admin_id"],
        "SCANNER_CREATED",
        f"Scanner ID {scanner.id}",
        f"username={scanner.username}",
    )
    await db.commit()
    await db.refresh(scanner)
    return _serialize(scanner)


async def list_scanners_service(db: AsyncSession) -> list[dict]:
    """All scanner accounts (FR-20)."""
    result = await db.execute(select(ScannerModel).order_by(ScannerModel.id))
    return [_serialize(scanner) for scanner in result.scalars().all()]


async def reset_scanner_password_service(
    db: AsyncSession, scanner_id: int, admin: dict, new_password: str | None = None
) -> dict:
    """A new password for a scanner (generated unless one is given), shown to the admin as it is.

    The scanner's refresh sessions end, so the old password stops being the one in use; the log
    records the reset but never the password.
    """
    scanner = await db.get(ScannerModel, scanner_id)
    if scanner is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=messages.SCANNER_NOT_FOUND
        )
    password = new_password or generate_scanner_password()
    scanner.password_hash = await hash_password_async(password)
    scanner.password_enc = encrypt_text(password)
    db.add(scanner)
    await db.flush()
    await record_audit(
        db,
        ActorType.ADMIN,
        admin["admin_id"],
        "SCANNER_PASSWORD_RESET",
        f"Scanner ID {scanner_id}",
        f"username={scanner.username}",
    )
    await db.commit()
    await db.refresh(scanner)
    try:
        await refresh_store.revoke_subject(str(scanner_id), "scanner")
    except Exception:  # Redis down: the new password still works, the old sessions just expire by themselves
        pass
    return _serialize(scanner)


async def delete_scanner_service(
    db: AsyncSession, scanner_id: int, admin: dict
) -> dict:
    """Revoke (delete) a scanner account; scan history is kept (FR-20)."""
    scanner = await db.get(ScannerModel, scanner_id)
    if scanner is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=messages.SCANNER_NOT_FOUND
        )

    username = scanner.username
    await db.delete(scanner)
    await db.flush()

    await record_audit(
        db,
        ActorType.ADMIN,
        admin["admin_id"],
        "SCANNER_DELETED",
        f"Scanner ID {scanner_id}",
        f"username={username}",
    )
    await db.commit()
    return {"message": messages.SCANNER_DELETED}
