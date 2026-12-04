import logging
import os
from uuid import uuid4

import cloudinary
import cloudinary.uploader
from fastapi import APIRouter, File, HTTPException, UploadFile

from db import engine, one, query
from inventory import MAX_UPLOAD, User, delete_photo_object, media_settings, validated_image


router = APIRouter(tags=["Profile"])


@router.post("/me/avatar")
def upload_avatar(user: User, file: UploadFile = File(...)):
    content = validated_image(file.file.read(MAX_UPLOAD + 1))
    media_settings()
    public_id = f"assetflow/avatars/{uuid4().hex}"
    try:
        uploaded = cloudinary.uploader.upload(
            content, public_id=public_id, overwrite=False, resource_type="image", timeout=15
        )
    except Exception:
        raise HTTPException(502, "Photo storage did not accept the image. Try again.") from None

    try:
        with engine().begin() as db:
            member = one(db, "SELECT avatar_public_id FROM members WHERE uid=:uid AND deleted_at IS NULL FOR UPDATE",
                         uid=user["uid"])
            if not member:
                raise HTTPException(404, "Account not found.")
            query(db, "UPDATE members SET avatar_public_id=:id, avatar_url=:url WHERE uid=:uid",
                  id=public_id, url=uploaded["secure_url"], uid=user["uid"])
    except Exception:
        if not delete_photo_object(public_id):
            logging.getLogger(__name__).warning("Could not remove unlinked avatar %s", public_id)
        raise

    old_id = member["avatar_public_id"]
    if old_id and not delete_photo_object(old_id):
        with engine().begin() as db:
            query(db, "INSERT INTO photo_cleanup VALUES (:id) ON CONFLICT DO NOTHING", id=old_id)
    return {"photo_url": uploaded["secure_url"]}


@router.delete("/me/avatar")
def remove_avatar(user: User):
    with engine().begin() as db:
        member = one(db, """
            SELECT avatar_public_id FROM members WHERE uid=:uid AND deleted_at IS NULL FOR UPDATE
        """, uid=user["uid"])
        if not member:
            raise HTTPException(404, "Account not found.")
        query(db, "UPDATE members SET avatar_public_id=NULL, avatar_url=NULL WHERE uid=:uid", uid=user["uid"])
    public_id = member["avatar_public_id"]
    if public_id and not delete_photo_object(public_id):
        with engine().begin() as db:
            query(db, "INSERT INTO photo_cleanup VALUES (:id) ON CONFLICT DO NOTHING", id=public_id)
    return {"photo_url": user.get("google_photo_url")}
