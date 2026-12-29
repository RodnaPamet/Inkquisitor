# SPDX-License-Identifier: GPL-3.0-or-later
"""Levels for the tests of `blockout.build`, in Blender's axes."""

import math
from collections.abc import Mapping, Sequence
from typing import Any

from .folders import command

LAYOUT = "1" * 64
SHAPES = ("BOX", "RAMP", "CYLINDER", "STAIRS", "MARKER_MODEL")


def about_up(degrees: float) -> dict[str, float]:
    half = math.radians(degrees) / 2
    return {"x": 0.0, "y": 0.0, "z": math.sin(half), "w": math.cos(half)}


def place(ink: str, kind: str, at: Sequence[float], size: Sequence[float] | None = None, turn: float = 0, **changes: object) -> dict[str, Any]:
    tone = "MARKER" if kind == "MARKER_MODEL" or size is None else "THING"
    return {
        "inkId": ink.ljust(12, "0"),
        "kind": kind,
        "name": f"{kind}_{ink}",
        "tone": tone,
        "position": list(at),
        "rotation": about_up(turn),
        "size": None if size is None else list(size),
        "keep": False,
        **changes,
    }


def level() -> list[dict[str, Any]]:
    """A room of ten by eight with one of each shape, a way in, and two places to look from.

    The marker block stands at (2, 0, 3) of our frame, turned by +30 degrees: here that is (2, -3, 0), and +30 about Z.
    """
    return [
        place("floor", "BOX", (0, 0, -0.25), (10.5, 8.5, 0.25), tone="FLOOR"),
        place("north", "BOX", (0, 4.125, 0), (10.5, 0.25, 3), tone="WALL"),
        place("south", "BOX", (0, -4.125, 0), (10.5, 0.25, 3), tone="WALL"),
        place("crate", "BOX", (-3, 1, 0), (1, 1.5, 1), 20),
        place("ramp", "RAMP", (3, 2, 0), (1, 2, 0.5), 90),
        place("stairs", "STAIRS", (-1, 2.5, 0), (1, 2, 1)),
        place("barrel", "CYLINDER", (0, -1, 0), (0.6, 0.8, 1.1)),
        place("block", "MARKER_MODEL", (2, -3, 0), (1, 3, 2), 30),
        place("start", "PLAYER_START", (-4, -3, 0), turn=135),
        place("viewone", "VIEWPOINT", (-4, -3, 0), turn=120),
        place("viewtwo", "VIEWPOINT", (4, 3, 0), turn=-60),
    ]


def build(places: Sequence[Mapping[str, object]], **params: object) -> dict[str, object]:
    files = {"blend": "out/level.blend", "glb": "out/level.glb", "sheet": "out/sheet.png"}
    return command(
        "blockout.build", "build", **{"layoutSha256": LAYOUT, "places": list(places), "release": [], "cellPixels": 64, "samples": 1, **files, **params}
    )


def kept(places: Sequence[Mapping[str, Any]], *but: str) -> list[dict[str, Any]]:
    """The same places, each left as it stands but the ones named."""
    return [{**p, "keep": p["inkId"].rstrip("0") not in but} for p in places]
