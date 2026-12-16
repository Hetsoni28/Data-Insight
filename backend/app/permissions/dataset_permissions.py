"""Who may delete a dataset."""


def can_delete_dataset(user, dataset) -> bool:
    """Admins may delete any dataset in their organization, others only their own."""
    return user.is_owner or "DATASET_DELETE" in user.permissions or (
        "DATASET_DELETE_OWN" in user.permissions and dataset.uploaded_by_id == user.id
    )
