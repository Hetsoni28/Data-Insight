"""Counting per day and per month for the platform owner's pages.

Days and months without any rows are included with zeros, and the queries run on
Postgres as well as on the SQLite database the tests use.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: datetime | None) -> str | None:
    """For the browser. Some columns have no time zone; their times are UTC."""
    if value is None:
        return None
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


def percent_change(current: float, previous: float) -> float | None:
    """Change against the period before, or None when there is nothing to compare with."""
    if not previous:
        return None
    return round((current - previous) / previous * 100, 1)


def last_months(count: int) -> list[datetime]:
    """The first moment of the last `count` calendar months, oldest first."""
    month = utc_now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    months = [month]
    while len(months) < count:
        months.append((months[-1] - timedelta(days=1)).replace(day=1))
    return months[::-1]


async def _grouped(db: AsyncSession, parts, column, start, values, where) -> dict:
    keys = [func.extract(part, column) for part in parts]
    rows = await db.execute(
        select(*keys, *[value.label(name) for name, value in values.items()])
        .where(column >= start, *where)
        .group_by(*keys),
    )
    return {
        tuple(int(part) for part in row[: len(parts)]): {
            name: float(row[len(parts) + i] or 0) for i, name in enumerate(values)
        }
        for row in rows.all()
    }


async def per_day(db: AsyncSession, column, days: int, values: dict, *where) -> list[dict]:
    """One entry per day, oldest first: {"date": "2026-05-01", <name>: <value>, ...}."""
    first = (utc_now() - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    found = await _grouped(db, ("year", "month", "day"), column, first, values, where)
    empty = dict.fromkeys(values, 0.0)
    return [
        {"date": day.strftime("%Y-%m-%d"), **found.get((day.year, day.month, day.day), empty)}
        for day in (first + timedelta(days=i) for i in range(days))
    ]


async def per_month(db: AsyncSession, column, months: int, value, *where) -> list[float]:
    """The value for each of the last `months` calendar months, oldest first."""
    starts = last_months(months)
    found = await _grouped(db, ("year", "month"), column, starts[0], {"value": value}, where)
    return [found.get((m.year, m.month), {"value": 0.0})["value"] for m in starts]
