# SPDX-License-Identifier: GPL-3.0-or-later AND MIT
"""Three measures that only the open scene can give: leftover transforms, the pivot, and floating parts.

Ported from `scripts/verify_asset_visual.py` of open201miles/blender-use-mcp (its package: ellmos-blender-use-mcp), commit
31b1d03bca2223449d6af90f634799c730889bca: `check_transforms`, `find_pivot` with `check_pivot`, and `check_assembly`. What
they decide is the original's. What is new: they take plain numbers instead of Blender's objects, a mirrored object is a
fault of its own, and parts are the connected pieces of the meshes and are grown from ONE part, where the original asked
only that a part touch some other, so that two pairs standing apart passed. Nothing of its FBX import or its renders is
here. Its licence, and its NOTICE file, go with it:

    MIT License

    Copyright (c) 2026 Lukas Geiger

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

    NOTICE:

    ellmos-blender-use-mcp
    Copyright (c) 2026 Lukas Geiger. All rights reserved.

    Part of the ellmos-ai family (https://github.com/ellmos-ai)
    and the open-bricks open-source initiative (https://github.com/open-bricks).

    Licensed under the MIT License. See LICENSE file in the project root.
"""

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Final

import numpy as np
from numpy.typing import NDArray

from .result import FAIL, NOT_ASSESSED, PASS, WARN, Check

Floats = NDArray[np.float64]
Whole = NDArray[np.int64]

PARTS_MAX: Final = 5_000
PIVOT_OUTSIDE_MARGIN: Final = 0.02
"""How far outside the model's box a pivot still counts as in it, as a part of the box's diagonal."""


@dataclass(frozen=True)
class Transform:
    """What one object's own transform would do to a mesh: turn it, stretch it, turn it inside out."""

    about: str | None
    rotation_deg: float
    scale: tuple[float, float, float]
    mirrored: bool
    is_child: bool


def turn_deg(turn: Floats) -> float:
    """The angle of a rotation, from its sine and cosine together: a cosine alone cannot tell 0.01 degree from none."""
    sine = float(np.linalg.norm([turn[2, 1] - turn[1, 2], turn[0, 2] - turn[2, 0], turn[1, 0] - turn[0, 1]]))
    return math.degrees(math.atan2(sine, float(np.trace(turn)) - 1.0))


def transform_of(about: str | None, matrix: Floats, is_child: bool) -> Transform:
    """The turn and the stretch in one 3x3 matrix.

    A mirror in one axis is also a half turn and a mirror in all three, so a mirrored matrix has no one angle. It gets
    the least there is: mirrored along X alone, a thing is not turned.
    """
    lengths = np.linalg.norm(matrix, axis=0)
    if not lengths.any():  # shrunk to a point, which is turned no way
        return Transform(about, 0.0, (0.0, 0.0, 0.0), False, is_child)
    turn = matrix / np.where(lengths > 0, lengths, 1.0)
    mirrored = bool(np.linalg.det(turn) < 0)
    ways = [turn * np.where(np.arange(3) == axis, -1.0, 1.0) for axis in range(3)] if mirrored else [turn]
    x, y, z = (float(length) for length in lengths)
    return Transform(about, min(turn_deg(way) for way in ways), (x, y, z), mirrored, is_child)


def check_transforms(transforms: Sequence[Transform], rotation_deg: float, scale_error: float) -> list[Check]:
    """The worst of each kind. A child's rotation may be its pose, so alone it only warns; a root's is a fault."""

    def rotation_rank(t: Transform) -> tuple[bool, float]:
        return (t.rotation_deg > rotation_deg and not t.is_child, t.rotation_deg)

    def stretch(t: Transform) -> float:
        return max(abs(abs(s) - 1.0) for s in t.scale)

    turned = max(transforms, key=rotation_rank)
    stretched = max(transforms, key=stretch)
    mirrored = [t for t in transforms if t.mirrored]
    over = turned.rotation_deg > rotation_deg
    return [
        Check(
            "leftover-rotation",
            PASS if not over else WARN if turned.is_child else FAIL,
            round(turned.rotation_deg, 4),
            rotation_deg,
            turned.about if over else None,
            "MAY_BE_A_POSE" if over and turned.is_child else None,
        ),
        Check(
            "leftover-scale",
            FAIL if stretch(stretched) > scale_error else PASS,
            round(stretch(stretched), 6),
            scale_error,
            stretched.about if stretch(stretched) > scale_error else None,
        ),
        Check("mirrored", FAIL if mirrored else PASS, float(len(mirrored)), 0.0, mirrored[0].about if mirrored else None),
    ]


def find_pivot(roots: Mapping[str | None, Floats]) -> Floats:
    """The one root's place, or the scene's origin where several stand side by side: an engine puts them there."""
    return next(iter(roots.values())) if len(roots) == 1 else np.zeros(3)


def check_pivot(pivot: Floats, low: Floats, high: Floats, metres: float) -> Check:
    """The pivot belongs in the middle of the base, before anything moves it."""
    margin = float(np.linalg.norm(high - low)) * PIVOT_OUTSIDE_MARGIN
    inside = bool(np.all(low - margin <= pivot) and np.all(pivot <= high + margin))
    base_centre = np.array([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]])
    offset = float(np.linalg.norm(pivot - base_centre))
    if offset <= metres:
        return Check("pivot", PASS, round(offset, 4), metres)
    return Check("pivot", WARN, round(offset, 4), metres, reason="NOT_AT_THE_BASE_CENTRE" if inside else "OUTSIDE_THE_MODEL")


def part_boxes(points: Floats, triangles: Whole) -> Floats:
    """One row for each connected piece of a mesh: its lowest corner, then its highest.

    Points at one place are one point, because a GLB splits a mesh along every hard edge. In arrays: the same walk in
    plain Python took a minute and more on a million triangles.
    """
    _, welded = np.unique(points + 0.0, axis=0, return_inverse=True)
    corners = welded.reshape(-1)[triangles]
    label = np.arange(int(welded.max()) + 1)
    pairs = np.concatenate([corners[:, :2], corners[:, 1:]])
    while True:
        one, other = label[pairs[:, 0]], label[pairs[:, 1]]
        apart = one != other
        if not apart.any():
            break
        np.minimum.at(label, np.maximum(one, other)[apart], np.minimum(one, other)[apart])
        while not np.array_equal(label, label[label]):
            label = label[label]
    _, part = np.unique(label[corners[:, 0]], return_inverse=True)
    boxes: Floats = np.concatenate([np.full((int(part.max()) + 1, 3), np.inf), np.full((int(part.max()) + 1, 3), -np.inf)], axis=1)
    for corner in range(3):
        at = points[triangles[:, corner]]
        np.minimum.at(boxes[:, :3], part, at)
        np.maximum.at(boxes[:, 3:], part, at)
    return boxes


def check_assembly(boxes: Floats, gap_fraction: float) -> Check:
    """Every part can be reached from the largest, over gaps of at most a fraction of the whole model's diagonal."""
    if len(boxes) > PARTS_MAX:
        return Check("floating-parts", NOT_ASSESSED, None, 0.0, reason="TOO_MANY_PARTS")
    low, high = boxes[:, :3], boxes[:, 3:]
    gap = float(np.linalg.norm(high.max(axis=0) - low.min(axis=0))) * gap_fraction
    reached = np.zeros(len(boxes), dtype=bool)
    waiting = [int(np.argmax(np.linalg.norm(high - low, axis=1)))]
    reached[waiting] = True
    while waiting:
        one = waiting.pop()
        near = np.all((low[one] - gap <= high) & (low <= high[one] + gap), axis=1) & ~reached
        reached |= near
        waiting.extend(int(i) for i in np.flatnonzero(near))
    floating = int(np.count_nonzero(~reached))
    return Check("floating-parts", WARN if floating else PASS, float(floating), 0.0)
