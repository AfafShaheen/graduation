"""Thin adapter between the HTTP scan endpoint and ``qr_service`` (FR-25).

The heavy lifting (locking, decision order, audit trail) lives in
``app.services.qr_service``. This module only turns the domain ``ScanResult``
into the JSON contract mandated by D13: always HTTP 200 with a ``valid`` flag
and never any personal data of the graduate.
"""

import uuid

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import messages
from app.models.scanner import ScannerModel
from app.services import scan_throttle
from app.services.qr_service import ScanDecision, ScannerNotFoundError, scan_qr_code


def _is_uuid(code: str) -> bool:
    try:
        uuid.UUID(code)
        return True
    except ValueError:
        return False


async def scan_service(db: AsyncSession, code: str, scanner: ScannerModel) -> dict:
    # a code typed by hand is a short code: wrong ones are counted and limited
    manual = not _is_uuid(code)
    if manual:
        await scan_throttle.check(scanner.id)
    try:
        result = await scan_qr_code(db, code, scanner.id)
    except ScannerNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=messages.SCANNER_NOT_FOUND,
        )

    if manual and result.decision == ScanDecision.NOT_FOUND:
        await scan_throttle.record_failure(scanner.id)

    response = {
        "valid": result.decision == ScanDecision.SUCCESS,
        "decision": result.decision.value,
        "message": result.message,
        "code_type": result.code_type.value if result.code_type else None,
    }
    # the volunteer sees whose ticket it is (name and surname only), which companion, and the
    # college and ceremony to check the person against
    for key, value in (
        ("graduate_name", result.graduate_name),
        ("companion_number", result.companion_number),
        ("companions_count", result.companions_count),
        ("ticket_event_name", result.ticket_event_name),
        ("college_name", result.college_name),
    ):
        if value is not None:
            response[key] = value
    return response
