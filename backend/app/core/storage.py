"""Supabase Storage helper — upload, download, signed URLs."""

import hashlib
import hmac
import mimetypes
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from loguru import logger
from storage3.utils import StorageException
from supabase import Client, create_client

from app.core.config import settings


def is_local_storage() -> bool:
    return (
        "your-project-id" in settings.SUPABASE_URL
        or "your-supabase-service" in settings.SUPABASE_SERVICE_ROLE_KEY
        or not settings.SUPABASE_URL
    )


_supabase_client: Client | None = None


def _client() -> Client:
    global _supabase_client
    if is_local_storage():
        raise Exception("Using local storage, do not initialize Supabase client.")
    if _supabase_client is None:
        _supabase_client = create_client(
            settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY,
        )
    return _supabase_client


DATASETS_BUCKET = "datasets"
REPORTS_BUCKET = "reports"
BACKUPS_BUCKET = "backups"  # private, see app/services/backups.py

LOCAL_UPLOADS_DIR = Path("uploads")


def _local_signature(bucket: str, path: str, expires: int) -> str:
    message = f"local-storage:{bucket}/{path}:{expires}".encode()
    return hmac.new(settings.SECRET_KEY.encode(), message, hashlib.sha256).hexdigest()


def verify_local_signature(
    bucket: str, path: str, expires: int, signature: str,
) -> bool:
    """Check a link made by get_signed_url() in local mode."""
    if expires < time.time():
        return False
    expected = _local_signature(bucket, path, expires)
    return hmac.compare_digest(expected.encode(), signature.encode())


def resolve_local_path(bucket: str, path: str) -> Path | None:
    """Locate a file in a local bucket, or None if the path escapes the bucket."""
    root = LOCAL_UPLOADS_DIR.resolve()
    bucket_dir = (root / bucket).resolve()
    target = (bucket_dir / path).resolve()
    if bucket_dir.parent != root or not target.is_relative_to(bucket_dir):
        return None
    return target


import asyncio


async def upload_file(
    bucket: str,
    file_bytes: bytes,
    destination_path: str,
    content_type: str | None = None,
) -> str:
    """Upload file bytes to Supabase Storage (or local disk fallback). Returns the storage path."""

    def _sync():
        nonlocal content_type
        if not content_type:
            content_type, _ = mimetypes.guess_type(destination_path)
            content_type = content_type or "application/octet-stream"

        if is_local_storage():
            # Fallback to local storage
            local_path = LOCAL_UPLOADS_DIR / bucket / destination_path
            local_path.parent.mkdir(parents=True, exist_ok=True)
            local_path.write_bytes(file_bytes)
            logger.info(f"[Local Storage] Saved file to {local_path}")
            return destination_path

        # Supabase upload
        client = _client()
        client.storage.from_(bucket).upload(
            path=destination_path,
            file=file_bytes,
            file_options={"content-type": content_type, "upsert": "true"},
        )
        return destination_path

    return await asyncio.to_thread(_sync)


async def download_file_bytes(bucket: str, path: str) -> bytes:
    """Download a file's bytes from Supabase Storage (or local disk fallback)."""

    def _sync():
        if is_local_storage():
            local_path = LOCAL_UPLOADS_DIR / bucket / path
            if not local_path.exists():
                raise FileNotFoundError(f"File not found: {local_path}")
            return local_path.read_bytes()

        client = _client()
        response = client.storage.from_(bucket).download(path)
        return response

    return await asyncio.to_thread(_sync)


def is_missing_file_error(exc: Exception) -> bool:
    """Is the file gone, as opposed to a storage that cannot be reached?"""
    if isinstance(exc, FileNotFoundError):
        return True
    text = f"{getattr(exc, 'status', '')} {getattr(exc, 'code', '')} {exc}".lower()
    return isinstance(exc, StorageException) and (
        "404" in text or "not_found" in text or "not found" in text
    )


async def ensure_private_bucket(bucket: str) -> None:
    """Create a bucket if it does not exist. Refuses to use a public one."""

    def _sync():
        if is_local_storage():
            return
        storage = _client().storage
        existing = {item.id: item for item in storage.list_buckets()}
        if bucket not in existing:
            storage.create_bucket(bucket, options={"public": False})
        elif existing[bucket].public:
            raise RuntimeError(f"The storage bucket '{bucket}' must not be public.")

    await asyncio.to_thread(_sync)


async def get_signed_url(
    bucket: str, path: str, expires_in: int = 3600, *, save_as: str | None = None,
) -> str:
    """Generate a signed download URL valid for `expires_in` seconds (or local URL fallback).

    With `save_as` the browser saves the file under that name.
    """

    def _sync():
        if is_local_storage():
            # Fallback to local API endpoint that serves the uploads directory
            logger.info(f"[Local Storage] Generating local URL for {bucket}/{path}")
            expires = int(time.time()) + expires_in
            signature = _local_signature(bucket, path, expires)
            return (
                f"/api/v1/storage/{quote(bucket)}/{quote(path)}"
                f"?expires={expires}&signature={signature}"
                + (f"&save_as={quote(save_as, safe='')}" if save_as else "")
            )

        client = _client()
        result = client.storage.from_(bucket).create_signed_url(
            path, expires_in, {"download": save_as} if save_as else {},
        )
        return result["signedURL"]

    return await asyncio.to_thread(_sync)


async def stored_file_facts(bucket: str, path: str) -> dict | None:
    """Size and time of a stored file; None when it does not exist."""

    def _sync():
        if is_local_storage():
            local_path = LOCAL_UPLOADS_DIR / bucket / path
            if not local_path.exists():
                return None
            stat = local_path.stat()
            return {
                "size_bytes": stat.st_size,
                "made_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
            }

        folder, _, name = path.rpartition("/")
        found = _client().storage.from_(bucket).list(folder, {"search": name})
        entry = next((item for item in found if item["name"] == name), None)
        if not entry:
            return None
        return {
            "size_bytes": (entry.get("metadata") or {}).get("size"),
            "made_at": entry.get("updated_at") or entry.get("created_at"),
        }

    return await asyncio.to_thread(_sync)


async def delete_file(bucket: str, path: str) -> None:
    """Delete a file from Supabase Storage (or local disk fallback)."""

    def _sync():
        if is_local_storage():
            local_path = LOCAL_UPLOADS_DIR / bucket / path
            if local_path.exists():
                local_path.unlink()
                logger.info(f"[Local Storage] Deleted file {local_path}")
            return

        client = _client()
        client.storage.from_(bucket).remove([path])

    return await asyncio.to_thread(_sync)


def dataset_storage_path(tenant_id: uuid.UUID, filename: str) -> str:
    """Generate a deterministic storage path for a dataset."""
    safe_name = Path(filename).name.replace(" ", "_")
    return f"{tenant_id}/datasets/{uuid.uuid4()}_{safe_name}"


def clean_export_storage_path(
    tenant_id: uuid.UUID, dataset_id: uuid.UUID, filename: str,
) -> str:
    """Storage path for a clean export, unique per organization and dataset."""
    return f"{tenant_id}/clean_exports/{dataset_id}/{filename}"


def report_storage_path(
    tenant_id: uuid.UUID, report_id: uuid.UUID, filename: str,
) -> str:
    """Generate a deterministic storage path for a report output."""
    return f"{tenant_id}/reports/{report_id}/{filename}"
