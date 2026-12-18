from collections import defaultdict
import ipaddress
import threading
import time
from typing import Dict, List, Optional
from fastapi import HTTPException, Request, status

from app.core.config import get_settings

settings = get_settings()


def _is_trusted_proxy(host: Optional[str]) -> bool:
    if not host:
        return False
    if host in settings.TRUSTED_PROXIES:
        return True
    try:
        ip = ipaddress.ip_address(host)
        for entry in settings.TRUSTED_PROXIES:
            if "/" in entry:
                if ip in ipaddress.ip_network(entry, strict=False):
                    return True
    except ValueError:
        pass
    return False


def get_client_ip(request: Request) -> str:
    peer_host = request.client.host if request.client else None
    if _is_trusted_proxy(peer_host):
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        real_ip = request.headers.get("X-Real-IP")
        if real_ip:
            return real_ip.strip()
    return peer_host or "unknown"


class RateLimiter:
    """Sliding-window rate limiter using Redis when configured, falling back to TTL-pruned in-memory storage."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: Dict[str, List[float]] = defaultdict(list)
        self._last_prune = time.monotonic()
        self._redis = None
        self._redis_checked = False

    def _get_redis(self):
        if self._redis_checked:
            return self._redis
        self._redis_checked = True
        if settings.REDIS_URL.strip():
            try:
                import redis  # type: ignore
                client = redis.Redis.from_url(settings.REDIS_URL.strip(), socket_connect_timeout=1.0, socket_timeout=1.0)
                client.ping()
                self._redis = client
            except Exception:
                self._redis = None
        return self._redis

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        r = self._get_redis()
        if r is not None:
            try:
                now_ms = int(time.time() * 1000)
                cutoff_ms = now_ms - window_seconds * 1000
                rkey = f"cp:rl:{key}"
                pipe = r.pipeline()
                pipe.zremrangebyscore(rkey, 0, cutoff_ms)
                pipe.zcard(rkey)
                pipe.zadd(rkey, {f"{now_ms}:{time.monotonic_ns()}": now_ms})
                pipe.expire(rkey, window_seconds + 2)
                _, current_count, _, _ = pipe.execute()
                if int(current_count) >= max_requests:
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail="Rate limit exceeded. Please slow down.",
                    )
                return
            except HTTPException:
                raise
            except Exception:
                pass

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] < cutoff:
                bucket.pop(0)
            if len(bucket) >= max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please slow down.",
                )
            bucket.append(now)

            # Periodic memory hygiene
            if now - self._last_prune > 300:
                self._last_prune = now
                stale_keys = [k for k, vals in self._buckets.items() if not vals or vals[-1] < now - 3600]
                for k in stale_keys:
                    self._buckets.pop(k, None)

    def reset_for_tests(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = RateLimiter()
