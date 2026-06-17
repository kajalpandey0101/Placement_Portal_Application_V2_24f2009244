import os
from pathlib import Path

from flask import Flask, abort, jsonify, render_template, send_from_directory
from flask_jwt_extended import JWTManager
from werkzeug.security import generate_password_hash

from backend.cache import get_value
from backend.config import BASE_DIR, Config
from backend.models import User, db


jwt = JWTManager()


def _prepare_storage(app):
    for key in ("INSTANCE_PATH", "UPLOAD_FOLDER", "EXPORT_FOLDER", "REPORT_FOLDER"):
        Path(app.config[key]).mkdir(parents=True, exist_ok=True)


def _initialize_database(app):
    with app.app_context():
        db.create_all()
        admins = User.query.filter_by(role="admin").all()
        if len(admins) > 1:
            raise RuntimeError("Database contains more than one admin account")
        if admins:
            return
        email_owner = User.query.filter_by(email=app.config["ADMIN_EMAIL"]).first()
        if email_owner is not None:
            raise RuntimeError("Configured admin email belongs to a non-admin account")
        admin = User(
            email=app.config["ADMIN_EMAIL"],
            password=generate_password_hash(app.config["ADMIN_PASSWORD"]),
            full_name=app.config["ADMIN_NAME"],
            role="admin",
        )
        db.session.add(admin)
        db.session.commit()


def create_app(test_config=None, configure_jobs=True):
    frontend_dir = BASE_DIR / "frontend"
    app = Flask(
        __name__,
        instance_path=str(Config.INSTANCE_PATH),
        template_folder=str(frontend_dir),
        static_folder=None,
    )
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    _prepare_storage(app)
    db.init_app(app)
    jwt.init_app(app)

    from backend.routes.admin import admin_bp
    from backend.routes.auth import auth_bp
    from backend.routes.company import company_bp
    from backend.routes.drives import drives_bp
    from backend.routes.student import student_bp

    app.register_blueprint(auth_bp, url_prefix="/api")
    app.register_blueprint(admin_bp, url_prefix="/api/admin")
    app.register_blueprint(company_bp, url_prefix="/api/company")
    app.register_blueprint(student_bp, url_prefix="/api/student")
    app.register_blueprint(drives_bp, url_prefix="/api/drives")

    if configure_jobs:
        from backend.celery_worker import celery

        celery.conf.update(
            broker_url=app.config["CELERY_BROKER_URL"],
            result_backend=app.config["CELERY_RESULT_BACKEND"],
            result_expires=app.config["EXPORT_TTL"],
        )
        app.extensions["celery"] = celery

    @jwt.token_in_blocklist_loader
    def token_is_revoked(_jwt_header, jwt_payload):
        return get_value(f"jwt:revoked:{jwt_payload['jti']}", error_default="1") is not None

    @jwt.revoked_token_loader
    def revoked_token(_jwt_header, _jwt_payload):
        return jsonify(error="Token has been revoked"), 401

    @jwt.unauthorized_loader
    def missing_token(reason):
        return jsonify(error=reason), 401

    @jwt.invalid_token_loader
    def invalid_token(reason):
        return jsonify(error=reason), 401

    @jwt.expired_token_loader
    def expired_token(_jwt_header, _jwt_payload):
        return jsonify(error="Token has expired"), 401

    @app.errorhandler(413)
    def upload_too_large(_error):
        return jsonify(error="Uploaded file exceeds the configured size limit"), 413

    @app.get("/")
    def spa_index():
        if not (frontend_dir / "index.html").is_file():
            return jsonify(error="frontend/index.html is not present"), 404
        return render_template("index.html")

    @app.get("/<path:asset_path>")
    def spa_assets(asset_path):
        if asset_path.startswith("api/"):
            abort(404)
        if asset_path == "index.html":
            return spa_index()
        candidate = (frontend_dir / asset_path).resolve()
        if frontend_dir.resolve() in candidate.parents and candidate.is_file():
            return send_from_directory(frontend_dir, asset_path)
        return spa_index()

    _initialize_database(app)
    return app


if __name__ == "__main__":
    create_app().run(
        host=os.getenv("FLASK_RUN_HOST", "0.0.0.0"),
        port=int(os.getenv("FLASK_RUN_PORT", "5000")),
        debug=os.getenv("FLASK_DEBUG", "1") == "1",
    )
