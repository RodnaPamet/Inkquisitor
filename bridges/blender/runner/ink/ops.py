# SPDX-License-Identifier: GPL-3.0-or-later
"""The one way a Blender operator is called.

An operator may answer CANCELLED, and Blender then exits 0 as if all were well. FINISHED is needed and is not enough: an
export of nothing says FINISHED too, so each command looks at what came of it. What an operator warned about on the way
is kept, since a warning beside FINISHED is often the only sign that nothing was done.
"""

import contextlib
import io
import re
from collections.abc import Callable, Iterable

from .result import Report
from .stop import Stop, scrub

# What an operator reports, and what the glTF add-on logs, its clock left out.
_REPORTED = re.compile(r"^(?:\d\d:\d\d:\d\d \| )?((?:warning|error|critical): .*)$", re.IGNORECASE | re.MULTILINE)


def _warnings(said: str) -> Iterable[str]:
    return (scrub(line) for line in _REPORTED.findall(said))


def call(name: str, operator: Callable[..., Iterable[str]], report: Report, **options: object) -> None:
    said = io.StringIO()
    try:
        # Blender prints what an operator called from Python reported to Python's own stdout.
        with contextlib.redirect_stdout(said):
            answer = set(operator(**options))
    except RuntimeError as fault:
        raise Stop("OPERATOR_ERROR", f"{name}: {scrub(str(fault))}") from None
    finally:
        for line in _warnings(said.getvalue()):
            report.warn(line)
    if "FINISHED" not in answer:
        raise Stop("OPERATOR_CANCELLED", name)
