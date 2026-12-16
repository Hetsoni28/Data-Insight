"""Reads and writes all content of one organization.

Used to move an organization to another database, and for backups.
"""

import uuid
from collections import Counter
from collections.abc import AsyncIterator, Iterable
from urllib.parse import unquote, urlsplit

from sqlalchemy import Table, delete, func, select, update
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from app.core.storage import DATASETS_BUCKET, REPORTS_BUCKET
from app.db.content import CONTENT_TABLES, is_content
from app.db.dedicated_schema import dedicated_metadata
from app.db.router import tenant_route
from app.db.session import Base
from app.models.user import User

BATCH_SIZE = 100  # rows can be large: a dataset row holds its whole profile


def content_tables() -> list[Table]:
    """The content tables, parents first."""
    return [dedicated_metadata().tables[name] for name in CONTENT_TABLES]


def rows_of(table: Table, tenant_id: uuid.UUID):
    """Condition for the rows of one organization."""
    if "tenant_id" in table.c:
        return table.c.tenant_id == tenant_id
    # Chat messages only know their chat
    parent_key = next(iter(table.foreign_keys))
    parent = parent_key.column.table
    return parent_key.parent.in_(select(parent.c.id).where(rows_of(parent, tenant_id)))


async def read_rows(
    conn: AsyncConnection, table: Table, tenant_id: uuid.UUID,
) -> AsyncIterator[list[dict]]:
    """All rows of an organization, in batches."""
    query = (
        select(table)
        .where(rows_of(table, tenant_id))
        .order_by(table.c.id)
        .limit(BATCH_SIZE)
    )
    last_id = None
    while True:
        page = query if last_id is None else query.where(table.c.id > last_id)
        rows = [dict(row) for row in (await conn.execute(page)).mappings()]
        if not rows:
            return
        yield rows
        last_id = rows[-1]["id"]


async def _existing_ids(conn: AsyncConnection, table: Table, ids: Iterable) -> set:
    wanted = {value for value in ids if value is not None}
    if not wanted:
        return set()
    return set((await conn.scalars(select(table.c.id).where(table.c.id.in_(wanted)))).all())


async def drop_dead_references(
    conn: AsyncConnection,
    table: Table,
    rows: list[dict],
    platform: AsyncConnection | None,
) -> list[dict]:
    """Rows that can be saved: what they refer to may be gone by now.

    An optional reference (who uploaded it) is emptied; a row that makes no sense
    without it (a chat of a deleted member) is left out. `platform` is a connection
    to the shared database; without it, only references to content are checked.
    """
    for foreign_key in Base.metadata.tables[table.name].foreign_keys:
        parent, column = foreign_key.column.table, foreign_key.parent
        if parent.name == table.name:
            continue  # see write_rows
        source = conn if is_content(parent.name) else platform
        if source is None:
            continue
        alive = await _existing_ids(source, parent, (row[column.name] for row in rows))
        kept = []
        for row in rows:
            if row[column.name] is not None and row[column.name] not in alive:
                if not column.nullable:
                    continue
                row = {**row, column.name: None}
            kept.append(row)
        rows = kept
    return rows


async def write_rows(
    conn: AsyncConnection, table: Table, rows: list[dict], *, overwrite: bool,
) -> dict:
    """Insert rows. Rows that exist are replaced, or only if they are older.

    Returns references between rows of the same table (the previous version of a
    dataset) that link_rows sets when all rows are there.
    """
    if not rows:
        return {}
    links = {}
    if "parent_dataset_id" in table.c:
        links = {
            row["id"]: row["parent_dataset_id"] for row in rows if row["parent_dataset_id"]
        }
        rows = [{**row, "parent_dataset_id": None} for row in rows]

    dialect = postgresql if conn.dialect.name == "postgresql" else sqlite
    statement = dialect.insert(table)
    changes = {
        column.name: statement.excluded[column.name]
        for column in table.columns
        if not column.primary_key
    }
    if overwrite:
        statement = statement.on_conflict_do_update(index_elements=["id"], set_=changes)
    elif "updated_at" in table.c:
        statement = statement.on_conflict_do_update(
            index_elements=["id"],
            set_=changes,
            where=table.c.updated_at < statement.excluded.updated_at,
        )
    else:
        statement = statement.on_conflict_do_nothing(index_elements=["id"])
    await conn.execute(statement, rows)
    return links


async def link_rows(conn: AsyncConnection, table: Table, links: dict) -> None:
    alive = await _existing_ids(conn, table, links.values())
    for row_id, parent_id in links.items():
        if parent_id in alive:
            await conn.execute(
                update(table)
                .where(table.c.id == row_id)
                .values(
                    parent_dataset_id=parent_id,
                    updated_at=table.c.updated_at,  # this is not a change by a person
                ),
            )


async def copy_content(
    source: AsyncConnection,
    target: AsyncConnection,
    tenant_id: uuid.UUID,
    platform: AsyncConnection | None = None,
) -> Counter:
    """Copy everything that is missing or older in the target.

    Returns how many rows per table could not be saved (see drop_dead_references).
    """
    skipped: Counter = Counter()
    for table in content_tables():
        links: dict = {}
        async for rows in read_rows(source, table, tenant_id):
            usable = await drop_dead_references(target, table, rows, platform)
            skipped[table.name] += len(rows) - len(usable)
            links |= await write_rows(target, table, usable, overwrite=False)
        await link_rows(target, table, links)
    return skipped


async def count_rows(conn: AsyncConnection, tenant_id: uuid.UUID) -> Counter:
    return Counter(
        {
            table.name: await conn.scalar(
                select(func.count()).select_from(table).where(rows_of(table, tenant_id)),
            )
            for table in content_tables()
        },
    )


async def delete_content(conn: AsyncConnection, tenant_id: uuid.UUID) -> None:
    for table in reversed(content_tables()):
        await conn.execute(delete(table).where(rows_of(table, tenant_id)))


def stored_files(table_name: str, row: dict) -> list[tuple[str, str]]:
    """(bucket, path) of the files that belong to a content row."""
    files = []
    if table_name == "datasets":
        files = [
            (DATASETS_BUCKET, (row[column] or "").removeprefix("clean_export::"))
            for column in ("file_url", "excel_url", "pdf_url")
        ]
    elif table_name == "reports":
        # The permanent path, or a download link that contains it
        location = (row["generation_config"] or {}).get("output_file_url")
        path = unquote(urlsplit(location or row["output_url"] or "").path)
        start = path.find(f"{row['tenant_id']}/")
        files = [(REPORTS_BUCKET, path[start:] if start >= 0 else "")]
    return [
        (bucket, path) for bucket, path in files if path and ".." not in path.split("/")
    ]


async def forget_member(db: AsyncSession, user: User) -> None:
    """Remove a deleted member from content in the organization's own database.

    In the shared database, foreign keys do this.
    """
    async with tenant_route(user.tenant_id, db) as route:
        if not route or not route.engine:
            return
        for table in reversed(content_tables()):
            for foreign_key in Base.metadata.tables[table.name].foreign_keys:
                if foreign_key.column.table.name != "users":
                    continue
                column = table.c[foreign_key.parent.name]
                statement = (
                    delete(table)
                    if foreign_key.ondelete == "CASCADE"
                    else update(table).values({column.name: None})
                )
                await db.execute(statement.where(column == user.id))
