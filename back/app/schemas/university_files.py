from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime
from typing import List, Optional

class UniversityFileCollegeItem(BaseModel):
    college_id: int
    name: str
    rows: int

class UniversityFileErrorItem(BaseModel):
    row: Optional[int] = None
    field: Optional[str] = None
    value: Optional[str] = None
    message: str = ""


class UniversityFileItem(BaseModel):
    id: int
    event_id: Optional[int] = None
    event_name: Optional[str] = None
    original_name: str
    size_bytes: Optional[int] = None
    rows_total: int
    rows_imported: int
    rows_updated: int
    rows_skipped: int
    rows_skipped_registered: int = 0
    error_count: int = 0
    errors: List[UniversityFileErrorItem] = []
    status: str
    colleges: List[UniversityFileCollegeItem] = []
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class UniversityFileListResponse(BaseModel):
    total: int
    items: List[UniversityFileItem]

class UniversityFileLinkRequest(BaseModel):
    event_id: int


class UniversityStudentCreate(BaseModel):
    """One student typed by the admin; checked by the same rules as a row of a file."""

    university_id: str = Field(..., max_length=100)
    college_id: int
    first_name: str = Field(..., max_length=120)
    last_name: str = Field(..., max_length=120)
    father_name: str = Field(..., max_length=120)
    gender: str = Field(..., max_length=10)
    gpa: str = Field(..., max_length=10)
    major_id: Optional[int] = None
    top_status: Optional[str] = Field(None, max_length=30)
    phone: Optional[str] = Field(None, max_length=30)


class UniversityStudentResponse(BaseModel):
    record_id: int
    university_id: str
    full_name: str
