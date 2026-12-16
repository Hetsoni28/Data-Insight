"""Proves that an organization controls the custom domain it wants to use.

The organization adds a DNS TXT record with a code that only we can calculate.
Only somebody who manages the domain's DNS can do that.
"""

import asyncio
import hashlib
import hmac
import re
import uuid

import dns.exception
import dns.resolver

from app.core.config import settings

_DOMAIN = re.compile(r"^(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$")


def normalize_domain(value: str) -> str | None:
    """Clean domain name, or None when it is not a valid one."""
    domain = value.strip().lower().removeprefix("https://").removeprefix("http://")
    domain = domain.split("/", 1)[0].rstrip(".")
    return domain if len(domain) <= 253 and _DOMAIN.match(domain) else None


def verification_record(tenant_id: uuid.UUID, domain: str) -> dict[str, str]:
    """The TXT record the organization must add."""
    code = hmac.new(
        settings.SECRET_KEY.encode(), f"domain:{tenant_id}:{domain}".encode(),
        hashlib.sha256,
    ).hexdigest()[:40]
    return {
        "type": "TXT",
        "name": f"_datainsight-verify.{domain}",
        "value": f"datainsight-verify={code}",
    }


def _lookup_txt(name: str) -> list[str]:
    resolver = dns.resolver.Resolver()
    resolver.lifetime = 8
    try:
        answers = resolver.resolve(name, "TXT")
    except dns.exception.DNSException:
        return []
    return [b"".join(answer.strings).decode(errors="ignore") for answer in answers]


async def owns_domain(tenant_id: uuid.UUID, domain: str) -> bool:
    record = verification_record(tenant_id, domain)
    values = await asyncio.to_thread(_lookup_txt, record["name"])
    return any(hmac.compare_digest(v.strip().encode(), record["value"].encode()) for v in values)
