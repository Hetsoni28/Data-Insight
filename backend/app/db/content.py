"""Which tables hold an organization's own content.

Content lives in the shared database, or in the organization's dedicated database
when it has one. Accounts, billing, workspaces, logs and everything else always
stay in the shared database.

One SQL statement can only use one database. So a query must never combine content
tables with other tables; load the two parts separately instead.
"""

from __future__ import annotations

from sqlalchemy import Table
from sqlalchemy.sql import visitors
from sqlalchemy.sql.selectable import SelectBase

# Parents before children, so rows can be copied in this order.
CONTENT_TABLES = (
    "datasets",
    "charts",
    "dashboards",
    "reports",
    "dataset_alerts",
    "dataset_share_links",
    "report_activities",
    "report_bookmarks",
    "report_schedules",
    "chat_sessions",
    "chat_messages",
)
_CONTENT = frozenset(CONTENT_TABLES)


def is_content(table_name: str) -> bool:
    return table_name in _CONTENT


def tables_in(clause) -> set[str]:
    """The names of all tables a statement uses."""
    found: set[str] = set()
    seen: set[int] = set()
    pending = [] if clause is None else [clause]
    while pending:
        for node in visitors.iterate(pending.pop()):
            # A column knows its table, also when the statement does not list it
            source = node if isinstance(node, Table) else getattr(node, "table", None)
            while source is not None and id(source) not in seen:
                seen.add(id(source))
                if isinstance(source, Table):
                    found.add(source.name)
                    break
                source = getattr(source, "element", None)  # what an alias stands for
                if isinstance(source, SelectBase):
                    pending.append(source)
                    break
    return found
