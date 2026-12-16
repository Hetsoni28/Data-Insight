"""The one place that says what each role may do.

A custom role is a built-in role (its base) with some permissions switched off.
It can never allow more than its base role does.
"""

from __future__ import annotations

# Everybody in an organization can see datasets and reports. Custom roles decide
# what people can do with them, so these two cannot be switched off.
ALWAYS_ALLOWED = ("DATASET_VIEW", "REPORT_VIEW")

# key → (group, label). Only permissions that the API really checks belong here,
# because this list is what the role editor offers.
PERMISSION_CATALOG: dict[str, tuple[str, str]] = {
    "DATASET_VIEW": ("Datasets", "View datasets and dashboards"),
    "DATASET_UPLOAD": ("Datasets", "Upload datasets"),
    "DATASET_QUERY": ("Datasets", "Query data"),
    "DATASET_ANALYZE": ("Datasets", "Run analysis on datasets"),
    "DATASET_AI_EXCEL": ("Datasets", "Use AI Excel tools"),
    "DATASET_DOWNLOAD": ("Datasets", "Download dataset files"),
    "DATASET_EXPORT": ("Datasets", "Clean data, export it and set alerts"),
    "DATASET_SHARE": ("Datasets", "Share datasets by public link"),
    "DATASET_CREATE_DASHBOARD": ("Datasets", "Create and edit dashboards and charts"),
    "DATASET_DELETE": ("Datasets", "Delete any dataset"),
    "DATASET_DELETE_OWN": ("Datasets", "Delete datasets they uploaded"),
    "REPORT_VIEW": ("Reports", "View reports"),
    "REPORT_CREATE": ("Reports", "Create reports"),
    "REPORT_PUBLISH": ("Reports", "Approve and publish reports"),
    "REPORT_EXPORT": ("Reports", "Export and download reports"),
    "REPORT_SCHEDULE": ("Reports", "Schedule reports"),
    "REPORT_DELETE": ("Reports", "Archive and delete any report"),
    "REPORT_DELETE_OWN": ("Reports", "Archive and delete reports they created"),
    "AI_CHAT": ("AI", "Chat with the AI assistant"),
    "TEAM_INVITE": ("Team", "Invite analysts and viewers"),
}

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "org_admin": [
        "DATASET_VIEW",
        "DATASET_UPLOAD",
        "DATASET_QUERY",
        "DATASET_ANALYZE",
        "DATASET_AI_EXCEL",
        "DATASET_DOWNLOAD",
        "DATASET_EXPORT",
        "DATASET_SHARE",
        "DATASET_CREATE_DASHBOARD",
        "DATASET_DELETE",
        "REPORT_VIEW",
        "REPORT_CREATE",
        "REPORT_PUBLISH",
        "REPORT_EXPORT",
        "REPORT_SCHEDULE",
        "REPORT_DELETE",
        "AI_CHAT",
        "TEAM_INVITE",
    ],
    "manager": [
        "DATASET_VIEW",
        "DATASET_UPLOAD",
        "DATASET_QUERY",
        "DATASET_ANALYZE",
        "DATASET_AI_EXCEL",
        "DATASET_DOWNLOAD",
        "DATASET_EXPORT",
        "DATASET_SHARE",
        "DATASET_CREATE_DASHBOARD",
        "DATASET_DELETE_OWN",
        "REPORT_VIEW",
        "REPORT_CREATE",
        "REPORT_PUBLISH",
        "REPORT_EXPORT",
        "REPORT_SCHEDULE",
        "REPORT_DELETE",
        "AI_CHAT",
        "TEAM_INVITE",
    ],
    "analyst": [
        "DATASET_VIEW",
        "DATASET_UPLOAD",
        "DATASET_QUERY",
        "DATASET_ANALYZE",
        "DATASET_AI_EXCEL",
        "DATASET_DOWNLOAD",
        "DATASET_CREATE_DASHBOARD",
        "DATASET_DELETE_OWN",
        "REPORT_VIEW",
        "REPORT_CREATE",
        "REPORT_PUBLISH",
        "REPORT_EXPORT",
        "REPORT_SCHEDULE",
        "REPORT_DELETE_OWN",
        "AI_CHAT",
    ],
    "viewer": [
        "DATASET_VIEW",
        "DATASET_QUERY",
        "DATASET_DOWNLOAD",
        "REPORT_VIEW",
        "REPORT_EXPORT",
        "AI_CHAT",
    ],
}

# Roles a custom role may be based on. Organization admins always have full access.
CUSTOM_ROLE_BASES = ("manager", "analyst", "viewer")


def clean_custom_permissions(base_role: str, allowed) -> list[str]:
    """The chosen permissions that the base role really has, in catalog order."""
    chosen = set(allowed or ()) | set(ALWAYS_ALLOWED)
    return [p for p in ROLE_PERMISSIONS.get(base_role, []) if p in chosen]


def permissions_of(user) -> frozenset[str]:
    """Everything a user may do, including the limits of a custom role."""
    if user.is_owner or user.role in ("owner", "org_admin"):
        return frozenset(PERMISSION_CATALOG)
    granted = ROLE_PERMISSIONS.get(user.role, [])
    if user.custom_role_id is None:
        return frozenset(granted)

    role = user.custom_role
    if role is None or role.tenant_id != user.tenant_id:
        allowed = []  # unreadable role: only the basics
    else:
        allowed = (role.permissions or {}).get("allowed", [])
    return frozenset(clean_custom_permissions(user.role, allowed))
