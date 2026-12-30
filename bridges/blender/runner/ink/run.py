# SPDX-License-Identifier: GPL-3.0-or-later
"""One job, from its folder to its result.

REFUSED: nothing of the job ran, and Blender never saw a byte of it. FAILED: a command could not do what it was asked,
and no file of the job counts, whatever `out/` holds. SUCCEEDED: every command is done and every output is there.
"""

import os
import shutil
import sys
import tempfile
import time
from typing import Final

from . import job as jobs
from . import result, schema
from .stop import Stop

EXIT_DONE: Final = 0
EXIT_USAGE: Final = 2
EXIT_REFUSED: Final = 4
EXIT_FAILED: Final = 5


def _blender_version() -> str:
    """Blender's version, or `none` where the runner reads a job with no Blender around it."""
    try:
        import bpy
    except ImportError:
        return "none"
    return ".".join(str(part) for part in bpy.app.version)


def run_job(folder: str) -> int:
    folder = os.path.realpath(folder)
    if os.path.lexists(os.path.join(folder, "result.json")):
        # The result of an earlier try. It is not ours to replace, and a crash now would leave it standing as if it were.
        print("ink: refused, the job folder already holds a result", file=sys.stderr)
        return EXIT_REFUSED

    rules = schema.load()
    commands: list[dict[str, object]] = []
    outputs: list[dict[str, object]] = []
    job_id: str | None = None
    status = "REFUSED"
    error: dict[str, object] | None = None
    current: str | None = None
    left_out: set[str] = set()
    try:
        if os.path.lexists(os.path.join(folder, "out")):
            raise Stop("JOB_INVALID", "the job folder already holds an out/")
        document = jobs.read_document(folder)
        job_id = jobs.job_id_of(document, rules)
        job = jobs.parse(document, rules)
        held = jobs.check_inputs(folder, job)

        status = "FAILED"
        os.mkdir(os.path.join(folder, "out"))
        scratch = tempfile.mkdtemp(prefix=".ink-", dir=folder)
        try:
            from . import commands as known  # only now: it is what needs Blender

            place = known.start(folder, scratch, job.triangles, held)
            for command in job.commands:
                current = command.id
                report = result.Report()
                started = time.monotonic()
                done = "FAILED"
                try:
                    known.COMMANDS[command.name](place, command.params, report)
                    done = "DONE"
                    left_out.update(report.left_out)
                finally:
                    commands.append(
                        {
                            "id": command.id,
                            "name": command.name,
                            "status": done,
                            "seconds": round(time.monotonic() - started, 3),
                            "metrics": report.metrics,
                            "checks": [c.as_json() for c in report.checks],
                            "warnings": report.warnings,
                        }
                    )
            current = None
            outputs = result.outputs_of(folder, [file for file in job.outputs if file not in left_out])
        finally:
            shutil.rmtree(scratch, ignore_errors=True)
        status = "SUCCEEDED"
    except Stop as stop:
        error = {"code": stop.code, "detail": stop.detail}
    except Exception as fault:  # the runner's own mistake, or memory that ran out: its kind, never its words
        error = {"code": "INTERNAL", "detail": type(fault).__name__}
    if error is not None and current is not None:
        error["commandId"] = current

    answer = {
        "schema": "blender-result/3",
        "jobId": job_id,
        "status": status,
        "blender": _blender_version(),
        "commands": commands,
        "outputs": outputs,
        "error": error,
    }
    try:
        result.write(folder, answer)
    except ValueError as fault:  # something in it that JSON cannot hold: said, and without the figures it may stand in
        status = "FAILED"
        bare = [{key: one[key] for key in ("id", "name", "status", "seconds")} for one in commands]
        result.write(folder, {**answer, "status": status, "commands": bare, "outputs": [], "error": {"code": "INTERNAL", "detail": type(fault).__name__}})
    return {"SUCCEEDED": EXIT_DONE, "REFUSED": EXIT_REFUSED, "FAILED": EXIT_FAILED}[status]
