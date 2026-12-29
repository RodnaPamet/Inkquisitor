# SPDX-License-Identifier: GPL-3.0-or-later
"""JSON with one reading: no key twice in an object, no NaN or infinity, nothing nested past what Python can hold."""

import json
import math


class NotJson(Exception):
    """The bytes are not JSON as we read it."""


class KeyTwice(NotJson):
    """One object names a key twice. Python would keep the last and say nothing."""


def _object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    out = dict(pairs)
    if len(out) != len(pairs):
        raise KeyTwice("a key named twice in one object")
    return out


def _constant(name: str) -> object:
    raise NotJson(f"{name} is no JSON")


def _float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise NotJson("a number too large to hold")
    return value


def loads(data: bytes) -> object:
    try:
        text = data.decode("utf-8")
        return json.loads(text, object_pairs_hook=_object, parse_constant=_constant, parse_float=_float)
    except NotJson:
        raise
    except RecursionError:
        raise NotJson("nested too deep") from None
    except ValueError:  # not UTF-8, not JSON, or a whole number of thousands of digits
        raise NotJson("not JSON") from None
