"""Small helpers shared by the tests."""

from typing import TypeVar

T = TypeVar("T")


def present(value: T | None) -> T:
    """Fail the test if value is None; otherwise return it (typed as not None)."""
    assert value is not None, "expected a value, got None"
    return value
