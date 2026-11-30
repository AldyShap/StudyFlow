from pydantic import BaseModel, Field, EmailStr, ConfigDict, field_validator
from typing import Optional, Annotated, Literal
from datetime import date, datetime, time
from enum import Enum
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

class Status(str, Enum):
    completed = "completed"
    in_progress = "In Progress"
    
class Thing(str, Enum):
    project = "project"
    task = "task"

class Priority(str, Enum):
    low="low"
    middle="middle"
    high="high"
    critical="critical"
    undefined="undefined"

class TaskAction(str, Enum):
    CREATED = "created"
    UPDATED = "updated"
    COMPLETED = "completed"
    DELETED = "deleted"


class ProjectStatus(str, Enum):
    PLANNED = "planned"
    ACTIVE = "active"
    ON_HOLD = "on_hold"
    COMPLETED = "completed"
    ARCHIVED = "archived"

class UserCreate(BaseModel):
    model_config = ConfigDict(strict=True)
    username: str = Field(max_length=50, min_length=3)
    password: str
    email: EmailStr

class UserRead(BaseModel):
    id: int
    username: str = Field(max_length=50)
    email: Optional[EmailStr]
    birth_date: Optional[date]

    class Config:
        from_attributes = True

class TaskCreate(BaseModel):
    project_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    goal: Thing = Thing.task
    status: Status = Status.in_progress
    category: Optional[str] = "Study"
    deadline: Optional[datetime] = None

    @field_validator("deadline")
    @classmethod
    def normalize_deadline_timezone(cls, value: Optional[datetime]) -> Optional[datetime]:
        return _to_naive_datetime(value)

class TaskRead(TaskCreate):
    id: int
    user_id: int
    project_id: Optional[int]
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class TaskUpdateDeadline(BaseModel):
    deadline: datetime

    @field_validator("deadline")
    @classmethod
    def normalize_deadline_timezone(cls, value: datetime) -> datetime:
        return _to_naive_datetime(value)

class TaskUpdateStatus(BaseModel):
    status: Status

class ProjectCreate(BaseModel):
    title: str
    description: Optional[str] = None
    category: Optional[str] = "Project"
    start_date: Optional[date] = None
    deadline: Optional[datetime] = None
    status: ProjectStatus = ProjectStatus.PLANNED

    @field_validator("deadline")
    @classmethod
    def normalize_deadline_timezone(cls, value: Optional[datetime]) -> Optional[datetime]:
        return _to_naive_datetime(value)

class ProjectRead(ProjectCreate):
    id: int
    user_id: int
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class ProjectUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    start_date: Optional[date] = None
    deadline: Optional[datetime] = None
    status: Optional[ProjectStatus] = None

    @field_validator("deadline")
    @classmethod
    def normalize_deadline_timezone(cls, value: Optional[datetime]) -> Optional[datetime]:
        return _to_naive_datetime(value)


class ProjectStatusUpdate(BaseModel):
    status: ProjectStatus

class MonthGoalCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = Field(None, max_length=5000)
    category: Optional[str] = Field(None, max_length=50)
    month_period: str = Field(..., max_length=7, description="Формат: YYYY-MM (напр. 2026-11)")
    status: Literal["active", "completed", "cancelled"] = "active"
    progress: int = Field(0, ge=0, le=100)

    @field_validator("month_period")
    @classmethod
    def validate_month_period(cls, value: str) -> str:
        period = month_period_to_date(value)
        if period.year < 1900:
            raise ValueError("month_period year must be 1900 or later")
        return value

    @field_validator("title")
    @classmethod
    def validate_month_goal_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("title must not be blank")
        return value

class MonthGoalUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = Field(None, max_length=5000)
    category: Optional[str] = Field(None, max_length=50)
    month_period: Optional[str] = Field(None, max_length=7)
    status: Optional[Literal["active", "completed", "cancelled"] | bool] = None
    progress: Optional[int] = Field(None, ge=0, le=100)

    @field_validator("month_period")
    @classmethod
    def validate_optional_month_period(cls, value: Optional[str]) -> Optional[str]:
        if value is not None:
            period = month_period_to_date(value)
            if period.year < 1900:
                raise ValueError("month_period year must be 1900 or later")
        return value

    @field_validator("status")
    @classmethod
    def normalize_legacy_status(cls, value):
        # Older clients sent a boolean completion flag.
        if isinstance(value, bool):
            return "completed" if value else "active"
        return value

    @field_validator("title")
    @classmethod
    def validate_optional_month_goal_title(cls, value: Optional[str]) -> Optional[str]:
        if value is not None:
            value = value.strip()
            if not value:
                raise ValueError("title must not be blank")
        return value


class MonthGoalStatusUpdate(BaseModel):
    status: Literal["active", "completed", "cancelled"]


class MonthGoalProgressUpdate(BaseModel):
    progress: int = Field(..., ge=0, le=100)


def month_period_to_date(value: str) -> date:
    """Convert the public YYYY-MM value to the first day stored by the ORM."""
    try:
        if len(value) != 7 or value[4] != "-":
            raise ValueError
        year, month = value.split("-")
        if len(year) != 4 or len(month) != 2:
            raise ValueError
        return date(int(year), int(month), 1)
    except (TypeError, ValueError) as error:
        raise ValueError("month_period must be a valid month in YYYY-MM format") from error


def _to_naive_datetime(value: Optional[datetime]) -> Optional[datetime]:
    """Keep the submitted wall-clock time for TIMESTAMP WITHOUT TIME ZONE columns."""
    if value is not None and value.utcoffset() is not None:
        return value.replace(tzinfo=None)
    return value

class NoteCreate(BaseModel):
    title: str
    content: Optional[str] = None

class NoteUpdate(NoteCreate):
    title: Optional[str] = None
    content: Optional[str] = None


class NotificationPreferences(BaseModel):
    enabled: bool = True
    task_reminders: bool = True
    overdue_task_notifications: bool = True
    project_reminders: bool = True
    goal_reminders: bool = False
    daily_summary: bool = False
    reminder_intervals: list[Literal[15, 60, 1440]] = Field(default_factory=lambda: [1440, 60, 15])
    daily_summary_time: time = time(9, 0)
    timezone_name: str = "UTC"
    telegram_enabled: bool = False

    @field_validator("timezone_name")
    @classmethod
    def validate_timezone_name(cls, value: str) -> str:
        value = value.strip()
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("timezone_name must be a valid IANA timezone") from error
        return value

    @field_validator("reminder_intervals")
    @classmethod
    def normalize_reminder_intervals(cls, values: list[int]) -> list[int]:
        return sorted(set(values), reverse=True)
