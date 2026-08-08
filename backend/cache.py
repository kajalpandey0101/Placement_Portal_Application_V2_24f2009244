import json
from functools import lru_cache

import redis
from flask import current_app


@lru_cache(maxsize=8)
def _client(url):
    return redis.Redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=1,
        socket_timeout=1,
        retry_on_timeout=False,
    )


def redis_client():
    return _client(current_app.config["REDIS_URL"])


def get_json(key):
    try:
        value = redis_client().get(key)
        return json.loads(value) if value is not None else None
    except (redis.RedisError, ValueError):
        current_app.logger.warning("Redis cache read failed for %s", key, exc_info=True)
        return None


def set_json(key, value, ttl=None):
    ttl = ttl or current_app.config["CACHE_TTL"]
    if ttl <= 0:
        raise ValueError("Cache entries require a positive TTL")
    try:
        redis_client().setex(key, ttl, json.dumps(value))
    except redis.RedisError:
        current_app.logger.warning("Redis cache write failed for %s", key, exc_info=True)


def set_value(key, value, ttl):
    if ttl <= 0:
        raise ValueError("Redis entries require a positive TTL")
    try:
        redis_client().setex(key, ttl, value)
        return True
    except redis.RedisError:
        current_app.logger.warning("Redis write failed for %s", key, exc_info=True)
        return False


def get_value(key, error_default=None):
    try:
        return redis_client().get(key)
    except redis.RedisError:
        current_app.logger.warning("Redis read failed for %s", key, exc_info=True)
        return error_default


def delete(*keys):
    if not keys:
        return
    try:
        redis_client().delete(*keys)
    except redis.RedisError:
        current_app.logger.warning("Redis cache delete failed", exc_info=True)


def delete_pattern(pattern):
    try:
        client = redis_client()
        keys = list(client.scan_iter(match=pattern, count=100))
        if keys:
            client.delete(*keys)
    except redis.RedisError:
        current_app.logger.warning("Redis pattern delete failed for %s", pattern, exc_info=True)


def invalidate_admin_cache():
    delete("admin:dashboard", "admin:stats")


def invalidate_drive_cache():
    delete_pattern("drives:approved:*")
    delete_pattern("student:*:eligible-drives:*")
    delete_pattern("student:*:apps")
    invalidate_admin_cache()


def invalidate_student_applications(student_id):
    delete(f"student:{student_id}:apps")
    invalidate_admin_cache()
