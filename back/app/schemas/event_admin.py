import re
from pydantic import BaseModel, Field, ConfigDict, model_validator, field_validator
from datetime import date, datetime, time
from decimal import Decimal
from typing import List, Optional
from urllib.parse import urlparse

_SEAT_PREFIX_RE = re.compile(r"^[^\W\d_]{1,3}$", re.UNICODE)
_SEAT_PREFIX_ERROR = "بادئة المقاعد يجب أن تكون من 1 إلى 3 أحرف فقط دون أرقام أو رموز."


def _normalize_seat_prefix(value: Optional[str]) -> Optional[str]:
    """Treat a blank prefix as no prefix and fold Latin letters to uppercase."""
    if value is None:
        return None
    if isinstance(value, str):
        value = value.strip()
        if value == "":
            return None
        return value.upper()
    return value


REGISTRATION_END_AFTER_START = "يجب أن تكون نهاية التسجيل بعد بدايته."
REGISTRATION_BEFORE_CEREMONY = "يجب أن تنتهي فترة التسجيل قبل موعد الحفل أو عنده."


def registration_before_ceremony(
    registration_start: datetime | None,
    registration_end: datetime | None,
    event_date: date | None,
    event_time: time | None,
) -> None:
    """فترة التسجيل كاملةً يجب أن تقع قبل لحظة الحفل.

    بلا وقت للحفل تُحسب اللحظة عند بداية يوم الحفل بنفس منطقة وقت التسجيل.
    """
    if (
        registration_start is None
        or registration_end is None
        or event_date is None
    ):
        return
    tz = registration_end.tzinfo or registration_start.tzinfo
    start = registration_start
    end = registration_end
    if tz is not None:
        if start.tzinfo is None:
            start = start.replace(tzinfo=tz)
        else:
            start = start.astimezone(tz)
        if end.tzinfo is None:
            end = end.replace(tzinfo=tz)
        else:
            end = end.astimezone(tz)
        ceremony = datetime.combine(event_date, event_time or time.min, tzinfo=tz)
    else:
        ceremony = datetime.combine(event_date, event_time or time.min)
    if end <= start:
        raise ValueError(REGISTRATION_END_AFTER_START)
    # the registration may close exactly when the ceremony starts, never after it
    if end > ceremony:
        raise ValueError(REGISTRATION_BEFORE_CEREMONY)


NAME_BLANK = "اسم الحفل مطلوب ولا يكفي أن يكون مسافات."
WHATSAPP_LINK_INVALID = "رابط مجموعة واتساب غير صالح: يجب أن يبدأ بـ https:// وأن يكون رابطاً كاملاً بلا مسافات."


def _clean_name(value: Optional[str]) -> Optional[str]:
    """Trim and collapse inner spaces; a name of spaces only is no name."""
    if value is None:
        return None
    cleaned = " ".join(str(value).split())
    if len(cleaned) < 2:
        raise ValueError(NAME_BLANK)
    return cleaned


def _clean_whatsapp_link(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    link = str(value).strip()
    parsed = urlparse(link)
    if (
        not link
        or len(link) > 500
        or any(ch.isspace() for ch in link)
        or parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or "." not in parsed.netloc
    ):
        raise ValueError(WHATSAPP_LINK_INVALID)
    return link


def _validate_seat_prefix(value: Optional[str]) -> Optional[str]:
    value = _normalize_seat_prefix(value)
    if value is not None and not _SEAT_PREFIX_RE.match(value):
        raise ValueError(_SEAT_PREFIX_ERROR)
    return value


class PackageItem(BaseModel):
    companions_count: int = Field(..., ge=0, le=10)
    has_shield: bool = True
    price: Decimal = Field(..., ge=Decimal("0.00"))


def _unique_packages(packages) -> None:
    keys = [(p.companions_count, p.has_shield) for p in packages or []]
    if len(keys) != len(set(keys)):
        raise ValueError("لا يمكن تكرار باقة بنفس عدد المرافقين ونفس خيار الدرع.")

class EventCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    event_date: date
    event_time: Optional[time] = None
    seat_prefix: Optional[str] = None
    registration_start: datetime
    registration_end: datetime
    whatsapp_group_link: str
    packages: List[PackageItem] = Field(..., min_length=1)
    college_names: List[str] = Field(..., min_length=1)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: Optional[str]) -> Optional[str]:
        return _clean_name(value)

    @field_validator("whatsapp_group_link")
    @classmethod
    def clean_whatsapp_link(cls, value: Optional[str]) -> Optional[str]:
        return _clean_whatsapp_link(value)

    @field_validator("seat_prefix")
    @classmethod
    def validate_seat_prefix(cls, value: Optional[str]) -> Optional[str]:
        return _validate_seat_prefix(value)

    @model_validator(mode="after")
    def validate_dates(self) -> "EventCreate":
        if self.registration_end <= self.registration_start:
            raise ValueError(REGISTRATION_END_AFTER_START)
        registration_before_ceremony(
            self.registration_start,
            self.registration_end,
            self.event_date,
            self.event_time,
        )
        return self
    @model_validator(mode="after")
    def validate_packages(self) -> "EventCreate":
        _unique_packages(self.packages)
        return self

class EventUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    event_date: Optional[date] = None
    event_time: Optional[time] = None
    seat_prefix: Optional[str] = None
    registration_start: Optional[datetime] = None
    registration_end: Optional[datetime] = None
    whatsapp_group_link: Optional[str] = None
    packages: Optional[List[PackageItem]] = None
    college_names: Optional[List[str]] = Field(None, min_length=1)

    @model_validator(mode="after")
    def validate_packages(self) -> "EventUpdate":
        _unique_packages(self.packages)
        return self

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: Optional[str]) -> Optional[str]:
        return _clean_name(value)

    @field_validator("whatsapp_group_link")
    @classmethod
    def clean_whatsapp_link(cls, value: Optional[str]) -> Optional[str]:
        return _clean_whatsapp_link(value)

    @field_validator("seat_prefix")
    @classmethod
    def validate_seat_prefix(cls, value: Optional[str]) -> Optional[str]:
        return _validate_seat_prefix(value)

    @model_validator(mode="after")
    def validate_dates(self) -> "EventUpdate":
        if self.registration_start and self.registration_end and self.registration_end <= self.registration_start:
            raise ValueError(REGISTRATION_END_AFTER_START)
        return self

class CollegeItem(BaseModel):
    id: int
    name: str
    model_config = ConfigDict(from_attributes=True)

class EventResponse(BaseModel):
    id: int
    name: str
    event_date: date
    event_time: Optional[time] = None
    seat_prefix: Optional[str] = None
    registration_start: datetime
    registration_end: datetime
    whatsapp_group_link: str
    packages: List[PackageItem] = []
    created_at: datetime
    colleges: List[CollegeItem] = []
    model_config = ConfigDict(from_attributes=True)

class EventListResponse(BaseModel):
    total: int
    items: List[EventResponse]
    model_config = ConfigDict(from_attributes=True)
