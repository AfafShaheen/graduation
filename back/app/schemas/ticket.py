import re
from datetime import date, datetime, time
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.qr_code import QrCodeTypeEnum
from app.models.ticket import TicketStatusEnum


class EventBrief(BaseModel):
    id: int
    name: str
    event_date: date
    event_time: Optional[time] = None
    model_config = ConfigDict(from_attributes=True)


class RegistrationInfo(BaseModel):
    is_open: bool
    start: Optional[datetime] = None
    end: Optional[datetime] = None


class TicketOption(BaseModel):
    companions_count: int
    has_shield: bool
    price: Decimal


class TicketOptionsResponse(BaseModel):
    event: EventBrief
    registration: RegistrationInfo
    has_ticket: bool
    info_text: str
    options: List[TicketOption]
    selected_companions_count: Optional[int] = None
    selected_has_shield: Optional[bool] = None
    can_change: bool = True


class TicketSelectRequest(BaseModel):
    companions_count: int = Field(..., ge=0, le=10)
    # optional so a page loaded before the shield option still works while the count is unambiguous
    has_shield: Optional[bool] = None
    confirm: bool = False
    model_config = ConfigDict(extra="forbid")


class TicketSummary(BaseModel):
    id: int
    status: TicketStatusEnum
    companions_count: int
    has_shield: bool
    price: Decimal
    created_at: datetime
    confirmed_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class PaymentInfoResponse(BaseModel):
    amount: Decimal
    # the chosen package, shown next to the amount
    companions_count: int
    has_shield: bool
    receiver_name: Optional[str] = None
    account_number: Optional[str] = None
    qr_image_url: Optional[str] = None
    note_instruction: str
    # ready to paste into the Sham Cash note field: first name, last name, university id
    note_text: Optional[str] = None


class PaymentSubmitRequest(BaseModel):
    transaction_number: str
    amount: Decimal
    sender_name: str
    model_config = ConfigDict(extra="forbid")

    @field_validator("transaction_number")
    @classmethod
    def _normalize_transaction_number(cls, value: str) -> str:
        # D4: store the number EXACTLY as typed; only surrounding spaces are
        # trimmed and the case is kept. Allowed characters stay A-Z a-z 0-9 -.
        cleaned = (value or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9-]{4,100}", cleaned):
            raise ValueError("رقم العملية غير صالح")
        return cleaned

    @field_validator("amount")
    @classmethod
    def _validate_amount(cls, value: Decimal) -> Decimal:
        if value is None or not value.is_finite() or value <= 0:
            raise ValueError("المبلغ غير صالح")
        try:
            quantized = value.quantize(Decimal("0.01"))
        except Exception:
            raise ValueError("المبلغ غير صالح")
        if quantized != value:
            raise ValueError("المبلغ غير صالح")
        if value >= Decimal("100000000"):
            raise ValueError("المبلغ غير صالح")
        return value

    @field_validator("sender_name")
    @classmethod
    def _validate_sender_name(cls, value: str) -> str:
        normalized = (value or "").strip()
        if not re.fullmatch(r"[\u0600-\u06FFa-zA-Z\s]{2,255}", normalized):
            raise ValueError("اسم المرسل غير صالح")
        return normalized


class PaymentSubmitResponse(BaseModel):
    status: str
    message: str


class QrCodeItem(BaseModel):
    id: int
    code_type: QrCodeTypeEnum
    code_value: str
    short_code: str
    is_activated: bool
    scanned: bool


class PaymentRejectRequest(BaseModel):
    reason: str = Field(..., min_length=1, max_length=255)


class SeatInfo(BaseModel):
    graduate: str
    companions: List[str]
    range: str


class MyTicketResponse(BaseModel):
    has_ticket: bool
    registration: RegistrationInfo
    top_rank: Optional[int] = None
    ticket: Optional[TicketSummary] = None
    event: Optional[EventBrief] = None
    message: Optional[str] = None
    payment_info: Optional[PaymentInfoResponse] = None
    qr_codes: Optional[List[QrCodeItem]] = None
    whatsapp_group_link: Optional[str] = None
    seat: Optional[SeatInfo] = None
    # when the graduate sent the payment data (the review time is counted from here)
    payment_submitted_at: Optional[datetime] = None
