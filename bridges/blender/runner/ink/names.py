# SPDX-License-Identifier: GPL-3.0-or-later
"""The names in a model and the ids a job may use, both ways.

A model's own names are anything at all (`Cube.001`, `mixamorig:Hips`, a line break), and a job names an object only by
an id. Each object gets one when it is brought in; the result carries the list, id beside name. The object keeps its own
name in Blender, and so in an exported file.
"""

import re
from typing import Final

ID_MAX: Final = 64


class Ids:
    """Hands out ids. No two are the same, read without regard to case."""

    def __init__(self) -> None:
        self._taken: set[str] = set()

    def give(self, name: str) -> str:
        stem = re.sub(r"[^A-Za-z0-9_-]+", "_", name).lstrip("_-")[:ID_MAX].rstrip("_-") or "object"
        given, count = stem, 1
        while given.casefold() in self._taken:
            count += 1
            tail = f"-{count}"
            given = stem[: ID_MAX - len(tail)] + tail
        self._taken.add(given.casefold())
        return given
