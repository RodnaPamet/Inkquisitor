# SPDX-License-Identifier: GPL-3.0-or-later
"""Job folders, as a host makes them, and what comes back."""

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

VERSIONS: Mapping[str, int] = {"scene.describe": 2, "blockout.build": 2, "export.gltf": 3, "asset.import": 2}
BUDGET: Mapping[str, int] = {"seconds": 120, "inputBytes": 100_000_000, "triangles": 1_000_000}


def command(name: str, id: str | None = None, **params: object) -> dict[str, object]:
    return {"id": id or name.replace(".", "-"), "name": name, "version": VERSIONS.get(name, 1), "params": params}


def load(file: str = "in/a.glb", id: str = "load") -> dict[str, object]:
    return command("asset.import", id, file=file)


def listed(inputs: Mapping[str, bytes]) -> list[dict[str, object]]:
    return [{"file": f"in/{n}", "sha256": hashlib.sha256(d).hexdigest(), "bytes": len(d)} for n, d in inputs.items()]


def document(inputs: Mapping[str, bytes], *commands: Mapping[str, object], **changes: object) -> dict[str, Any]:
    return {"schema": "blender-job/4", "jobId": "job-1", "budget": dict(BUDGET), "inputs": listed(inputs), "commands": list(commands), **changes}


def lay_out(folder: Path, job: Mapping[str, object] | bytes, inputs: Mapping[str, bytes]) -> Path:
    (folder / "in").mkdir(parents=True)
    for name, data in inputs.items():
        (folder / "in" / name).write_bytes(data)
    (folder / "job.json").write_bytes(job if isinstance(job, bytes) else json.dumps(job).encode())
    return folder


@dataclass(frozen=True)
class Outcome:
    exit: int
    folder: Path
    said: str

    @property
    def result(self) -> dict[str, Any]:
        found: dict[str, Any] = json.loads((self.folder / "result.json").read_text("utf-8"))
        return found

    @property
    def code(self) -> str | None:
        error = self.result["error"]
        return None if error is None else error["code"]

    def done(self, id: str) -> dict[str, Any]:
        """One command of a job that succeeded, its outputs hashed again here."""
        result = self.result
        assert (self.exit, result["status"], result["error"]) == (0, "SUCCEEDED", None), (result, self.said)
        for output in result["outputs"]:
            data = (self.folder / output["file"]).read_bytes()
            assert (output["sha256"], output["bytes"]) == (hashlib.sha256(data).hexdigest(), len(data))
        one: dict[str, Any] = next(c for c in result["commands"] if c["id"] == id)
        return one

    def checks(self, id: str) -> dict[str, str]:
        return {c["id"]: c["result"] for c in self.done(id)["checks"]}
