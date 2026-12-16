"""Measured response times and server errors of this process, for the monitoring page."""

import time
from collections import deque

WINDOW_SECONDS = 900  # the last 15 minutes
_requests: deque[tuple[float, float, bool]] = deque(maxlen=20_000)


def record_request(duration_ms: float, status_code: int) -> None:
    _requests.append((time.monotonic(), duration_ms, status_code >= 500))


def request_summary() -> dict:
    """Error rate (%) and average response time (ms). None means no requests yet."""
    since = time.monotonic() - WINDOW_SECONDS
    recent = [r for r in _requests if r[0] >= since]
    if not recent:
        return {"requests": 0, "error_rate": 0.0, "avg_response_ms": None}
    return {
        "requests": len(recent),
        "error_rate": round(sum(r[2] for r in recent) / len(recent) * 100, 2),
        "avg_response_ms": round(sum(r[1] for r in recent) / len(recent), 1),
    }
