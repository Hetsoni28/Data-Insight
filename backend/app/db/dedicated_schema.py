"""Tables of a dedicated database: the content tables only.

They have no foreign keys to users, workspaces and other tables, because those stay
in the shared database.

New tables, columns and indexes are added on their own, when a process uses the
database for the first time. A migration that renames, removes or changes content
columns has to be run on every dedicated database by hand.
"""

from functools import cache

from sqlalchemy import JSON, Column, DateTime, MetaData, Table, func, inspect, select, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.asyncio import AsyncEngine

from app.db.content import CONTENT_TABLES, is_content

# Says which organization a database belongs to
MARKER_TABLE = "data_insight_owner"
_LOCK_KEY = 727_411_903


class DatabaseNotUsable(Exception):
    """The database cannot be used for this organization. The text is for the owner."""


@cache
def dedicated_metadata() -> MetaData:
    import app.models  # noqa: F401 - registers every table
    from app.db.session import Base

    metadata = MetaData()
    for name in CONTENT_TABLES:
        table = Base.metadata.tables[name].to_metadata(metadata)
        for constraint in list(table.foreign_key_constraints):
            target = constraint.elements[0].target_fullname.split(".")[0]
            if not is_content(target):
                table.constraints.discard(constraint)
                for foreign_key in constraint.elements:
                    foreign_key.parent.foreign_keys.discard(foreign_key)
                    table.foreign_keys.discard(foreign_key)
        # Copying must keep an empty value empty instead of writing a JSON "null"
        for column in table.columns:
            if isinstance(column.type, JSONB):
                column.type = JSONB(none_as_null=True)
            elif isinstance(column.type, JSON):
                column.type = JSON(none_as_null=True)
    Table(
        MARKER_TABLE,
        metadata,
        Column("tenant_id", UUID(as_uuid=True), primary_key=True),
        Column("created_at", DateTime(timezone=True), server_default=func.now()),
    )
    return metadata


def _sync_schema(conn) -> None:
    metadata = dedicated_metadata()
    is_postgres = conn.dialect.name == "postgresql"
    if is_postgres:  # one process at a time
        conn.execute(text(f"SELECT pg_advisory_xact_lock({_LOCK_KEY})"))

    existing = set(inspect(conn).get_table_names())
    metadata.create_all(conn)

    preparer = conn.dialect.identifier_preparer
    for table in metadata.sorted_tables:
        name = preparer.format_table(table)
        if table.name not in existing:
            if is_postgres:
                # Supabase offers new tables on its public web API. Without any
                # policy, row security closes that door; we connect as the owner.
                conn.execute(text(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY"))
            continue
        present = {column["name"] for column in inspect(conn).get_columns(table.name)}
        for column in table.columns:
            if column.name not in present:
                column_type = column.type.compile(conn.dialect)
                conn.execute(
                    text(
                        f"ALTER TABLE {name} ADD COLUMN "
                        f"{preparer.format_column(column)} {column_type}",
                    ),
                )
        for index in table.indexes:
            index.create(conn, checkfirst=True)


async def ensure_schema(engine: AsyncEngine) -> None:
    """Create missing tables, columns and indexes."""
    async with engine.begin() as conn:
        await conn.run_sync(_sync_schema)


async def claim_database(engine: AsyncEngine, tenant_id) -> None:
    """Prepare a database for an organization.

    Only an empty database, or one that was prepared for the same organization
    before, is accepted. This protects other data from being changed, above all if
    somebody enters the address of the shared database here.
    """
    marker = dedicated_metadata().tables[MARKER_TABLE]
    async with engine.begin() as conn:
        names = await conn.run_sync(lambda c: set(inspect(c).get_table_names()))
        owners = (
            (await conn.scalars(select(marker.c.tenant_id))).all()
            if MARKER_TABLE in names
            else []
        )
    if owners and list(owners) != [tenant_id]:
        raise DatabaseNotUsable("This database already belongs to another organization.")
    if names and not owners:
        raise DatabaseNotUsable(
            "This database is not empty. Please use a new, empty database.",
        )

    await ensure_schema(engine)
    if not owners:
        async with engine.begin() as conn:
            await conn.execute(marker.insert().values(tenant_id=tenant_id))
