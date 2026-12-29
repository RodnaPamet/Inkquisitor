# SPDX-License-Identifier: GPL-3.0-or-later
"""How a job ends early: one code from the result's closed list, and a line that names no folder."""

import re
from typing import Final

DETAIL_MAX: Final = 500

CODES: Final = frozenset(
    {
        "JOB_UNREADABLE",
        "JOB_TOO_LARGE",
        "JOB_INVALID",
        "INPUT_MISMATCH",
        "PATH_REFUSED",
        "BUDGET_EXCEEDED",
        "OPERATOR_CANCELLED",
        "OPERATOR_ERROR",
        "OBJECT_NOT_FOUND",
        "NOTHING_IMPORTED",
        "OUTPUT_MISSING",
        "OPENS_OTHER_FILES",
        "RIGGED_MODEL",
        "INTERNAL",
    }
)


class Stop(Exception):
    """The job cannot go on. `detail` is ours, or Blender's own words after `scrub`."""

    def __init__(self, code: str, detail: str) -> None:
        if code not in CODES:
            raise ValueError(f"{code} is no code of a result")
        super().__init__(code)
        self.code = code
        self.detail = detail[:DETAIL_MAX]


# An absolute path of any system, from its start to the quote that closes it, or else to the end of the line: a folder's
# name may hold spaces, so nothing after an unquoted one can be told from the path.
_QUOTED_PATH = re.compile(r"""(["'])(?:[A-Za-z]:)?[\\/][^"']*\1""")
_BARE_PATH = re.compile(r"""(?:(?<=[\s(=:,\[<"'])|^)(?:[A-Za-z]:[\\/]|[\\/]).*$""")


def scrub(text: str) -> str:
    """The first line of what Blender said, with no control character and no folder path."""
    line = next((part for part in text.splitlines() if part.strip()), "")
    line = "".join(c if c.isprintable() else " " for c in line).strip()
    line = _QUOTED_PATH.sub("<path>", line)
    return _BARE_PATH.sub("<path>", line)[:DETAIL_MAX]
