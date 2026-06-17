#!/bin/sh
set -eu

python -c "from backend.app import create_app; create_app()"
exec flask --app backend.app:create_app run --host=0.0.0.0 --port=5000 --debug
