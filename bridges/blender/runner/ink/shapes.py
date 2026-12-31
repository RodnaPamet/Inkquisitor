# SPDX-License-Identifier: GPL-3.0-or-later
"""The five shapes a grey level is made of, as points and faces.

Blender's axes and metres: `size` is how wide (x), how deep (y) and how high (z). Every shape stands on the ground with
its origin in the middle of its base, and its front looks along -Y. Each is one closed surface whose faces look outward.

RAMP and STAIRS are low at the front and high at the back. MARKER_MODEL is one corner with three arms, to the left (+X),
up and to the front, each of another length when it is 1 by 3 by 2: it looks like itself from no other side.
"""

import math
from collections.abc import Sequence
from typing import Final

Point = tuple[float, float, float]
Face = tuple[int, ...]
Shape = tuple[list[Point], list[Face]]

ROUND: Final = 32
STEP_METRES: Final = 0.2
STEPS_MAX: Final = 100


def _along_x(outline: Sequence[tuple[float, float]], width: float) -> Shape:
    """An outline in (y, z), anticlockwise seen from +X, drawn out over the width."""
    count = len(outline)
    points = [(x, y, z) for x in (-width / 2, width / 2) for y, z in outline]
    faces: list[Face] = [tuple(reversed(range(count))), tuple(range(count, 2 * count))]
    faces += [(i, (i + 1) % count, count + (i + 1) % count, count + i) for i in range(count)]
    return points, faces


def _box(size: Point) -> Shape:
    _, deep, high = size
    return _along_x([(-deep / 2, 0.0), (deep / 2, 0.0), (deep / 2, high), (-deep / 2, high)], size[0])


def _ramp(size: Point) -> Shape:
    _, deep, high = size
    return _along_x([(-deep / 2, 0.0), (deep / 2, 0.0), (deep / 2, high)], size[0])


def _stairs(size: Point) -> Shape:
    _, deep, high = size
    steps = min(max(1, math.ceil(high / STEP_METRES - 1e-6)), STEPS_MAX)
    up: list[tuple[float, float]] = []
    for step in range(steps, 0, -1):  # from the top at the back down to the front
        up += [(-deep / 2 + deep * step / steps, high * step / steps), (-deep / 2 + deep * (step - 1) / steps, high * step / steps)]
    return _along_x([(-deep / 2, 0.0), (deep / 2, 0.0), *up], size[0])


def _cylinder(size: Point) -> Shape:
    wide, deep, high = size
    around = [(math.cos(2 * math.pi * i / ROUND) * wide / 2, math.sin(2 * math.pi * i / ROUND) * deep / 2) for i in range(ROUND)]
    points = [(x, y, z) for z in (0.0, high) for x, y in around]
    faces: list[Face] = [tuple(reversed(range(ROUND))), tuple(range(ROUND, 2 * ROUND))]
    faces += [(i, (i + 1) % ROUND, ROUND + (i + 1) % ROUND, ROUND + i) for i in range(ROUND)]
    return points, faces


def _marker(size: Point) -> Shape:
    """In halves of its width, a sixth of its depth and quarters of its height an arm is one thick."""
    at_x = (-size[0] / 2, 0.0, size[0] / 2)
    at_y = (size[1] / 2, size[1] / 3, -size[1] / 2)  # from the back to the front
    at_z = (0.0, size[2] / 4, size[2])
    places: dict[tuple[int, int, int], int] = {}
    faces: list[Face] = []

    def side(low: tuple[int, int, int], axis: int, far: bool) -> None:
        """One side of the cell whose low corner is `low`. The y of a cell runs from the back to the front."""
        u, v = (axis + 1) % 3, (axis + 2) % 3
        corners = []
        for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
            corner = list(low)
            corner[axis] += far
            corner[u] += du
            corner[v] += dv
            corners.append(places.setdefault((corner[0], corner[1], corner[2]), len(places)))
        # the y runs backwards, so what would look outward looks inward
        faces.append(tuple(reversed(corners)) if far else tuple(corners))

    for axis in range(3):
        side((0, 0, 0), axis, False)
        arm = (int(axis == 0), int(axis == 1), int(axis == 2))
        side(arm, axis, True)
        for across in range(3):
            if across != axis:
                side(arm, across, False)
                side(arm, across, True)
    return [(at_x[x], at_y[y], at_z[z]) for x, y, z in places], faces


_MADE: Final = {"BOX": _box, "RAMP": _ramp, "STAIRS": _stairs, "CYLINDER": _cylinder, "MARKER_MODEL": _marker}


def of(kind: str, size: Sequence[float]) -> Shape:
    return _MADE[kind]((size[0], size[1], size[2]))


MARKER_ENDS: Final = {"left": (0.5, 1.25, 0.25), "top": (-0.25, 1.25, 2.0), "front": (-0.25, -1.5, 0.25)}
"""The middle of each arm's end, for a marker of 1 by 3 by 2 metres, before it is put anywhere."""
