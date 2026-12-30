"""UTC schedule previews for approved maintenance windows."""

from datetime import date, datetime, timezone, timedelta
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
import re


class Schedule(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int = Field(gt=0)
    frequency: Literal["Once", "Daily", "Weekly", "Monthly", "Cron"]
    action: Literal["Startup", "Shutdown", "Restart"]
    start: datetime
    end: datetime
    cron: str = Field(default="", max_length=80)
    holidays: list[date] = Field(default_factory=list, max_length=366)
    advance: int = Field(default=15, ge=0, le=1440)
    retries: int = Field(default=0, ge=0, le=3)
    targets: list[int] = Field(min_length=1, max_length=100)


def occurrences(s, now):
    if not s.start.tzinfo or not s.end.tzinfo:
        raise ValueError("Use UTC")
    start, end = s.start.astimezone(timezone.utc), s.end.astimezone(timezone.utc)
    if (
        start < now + timedelta(minutes=s.advance)
        or end <= start
        or end - start > timedelta(days=366)
    ):
        raise ValueError("Check notification lead time and window (maximum 366 days).")
    slots = []
    if s.frequency == "Cron":
        from croniter import croniter

        if not re.fullmatch(r"[0-9*/,-]+( [0-9*/,-]+){4}", s.cron):
            raise ValueError("Use five numeric cron fields.")
        cron = croniter(
            s.cron, start - timedelta(minutes=1), max_years_between_matches=2
        )
        for _ in range(1001):
            stamp = cron.get_next(datetime)
            if stamp >= end:
                break
            slots.append(stamp)
        else:
            raise ValueError("Too many occurrences.")
    else:
        stamp = start
        while stamp < end:
            if s.frequency != "Monthly" or stamp.day == start.day:
                slots.append(stamp)
            if s.frequency == "Once":
                break
            stamp += timedelta(days=7 if s.frequency == "Weekly" else 1)
    filtered = [dt for dt in slots if dt.date() not in s.holidays]
    if not filtered or any(
        b - a < timedelta(minutes=30) for a, b in zip(filtered, filtered[1:])
    ):
        raise ValueError("Provide one or more occurrences at least 30 minutes apart.")
    return [dt.isoformat() for dt in filtered]
