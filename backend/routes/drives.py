import hashlib

from flask import Blueprint
from sqlalchemy import or_

from backend.cache import get_json, set_json
from backend.models import CompanyProfile, PlacementDrive


drives_bp = Blueprint("drives", __name__)


def approved_drive_data(search="", branch="", min_package=None):
    """Cache only public drive data; per-student application state is added later."""
    signature = f"{search.casefold()}|{branch.casefold()}|{min_package}"
    digest = hashlib.sha256(signature.encode("utf-8")).hexdigest()[:20]
    key = f"drives:approved:{digest}"
    cached = get_json(key)
    if cached is not None:
        return cached

    query = PlacementDrive.query.join(CompanyProfile).filter(
        PlacementDrive.status == "approved"
    )
    if search:
        term = f"%{search}%"
        query = query.filter(
            or_(
                PlacementDrive.job_title.ilike(term),
                PlacementDrive.location.ilike(term),
                CompanyProfile.company_name.ilike(term),
            )
        )
    if min_package is not None:
        query = query.filter(PlacementDrive.package_lpa >= min_package)
    records = query.order_by(PlacementDrive.application_deadline).all()
    if branch:
        records = [
            drive
            for drive in records
            if branch.casefold() in {value.casefold() for value in drive.branch_list()}
        ]
    data = [drive.to_dict() for drive in records]
    set_json(key, data)
    return data
