"""Local file storage serve endpoint — streams uploaded files when Supabase is not configured."""

import mimetypes

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.core.storage import (
    is_local_storage,
    resolve_local_path,
    verify_local_signature,
)

router = APIRouter()


@router.get(
    "/storage/{bucket}/{path:path}",
    summary="Serve a locally-stored file (dev fallback when Supabase is not configured)",
    include_in_schema=True,
)
async def serve_local_file(
    bucket: str, path: str, expires: int = 0, signature: str = "", save_as: str = "", view: bool = False,
):
    """Streams a file from the local uploads directory.

    Only used when Supabase Storage is not configured. Like a Supabase signed URL,
    the link itself is the permission: it must carry the signature and expiry that
    get_signed_url() adds after the caller's access has been checked.
    """
    if not is_local_storage():
        raise HTTPException(status_code=404, detail="File not found")

    if not verify_local_signature(bucket, path, expires, signature):
        raise HTTPException(
            status_code=403, detail="This download link is invalid or has expired.",
        )

    file_path = resolve_local_path(bucket, path)
    if file_path is None or not file_path.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    # Guess the media type from the file extension
    media_type, _ = mimetypes.guess_type(str(file_path))
    media_type = media_type or "application/octet-stream"

    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        filename=save_as or file_path.name,
        # Only a PDF may open in the browser. Another file could run scripts there.
        content_disposition_type="inline" if view and media_type == "application/pdf" else "attachment",
    )
