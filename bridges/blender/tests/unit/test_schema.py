# SPDX-License-Identifier: GPL-3.0-or-later
import json
from pathlib import Path
from typing import Any

import pytest
from ink import job, schema, stop
from support.folders import command, document, load

RULES = schema.load()
FILE: dict[str, Any] = json.loads((Path(schema.__file__).parent / "blender-job-4.schema.json").read_text("utf-8"))


def test_every_word_of_the_file_is_one_the_checker_knows() -> None:
    def walk(rule: object) -> None:
        if isinstance(rule, dict):
            assert set(rule) <= schema._WORDS, rule
            for key, inner in rule.items():
                if key == "properties":
                    for one in inner.values():
                        walk(one)
                elif key in ("items", "oneOf", "anyOf"):
                    for one in inner if isinstance(inner, list) else [inner]:
                        walk(one)
                elif key == "$ref":
                    assert inner.removeprefix("#/$defs/") in FILE["$defs"]

    for rule in FILE["$defs"].values():
        walk(rule)
    with pytest.raises(ValueError, match="minLength"):
        schema.Schema({"$defs": {"x": {"minLength": 1}}}).check("a", "x")


def test_the_commands_of_the_schema_are_the_ones_the_reader_and_the_result_know() -> None:
    named = [r["$ref"].removeprefix("#/$defs/") for r in FILE["$defs"]["command"]["oneOf"]]
    assert named == FILE["$defs"]["result"]["properties"]["commands"]["items"]["properties"]["name"]["enum"]
    paths = [{"$ref": "#/$defs/in"}, {"$ref": "#/$defs/out"}]
    for table, path in zip((job.READS, job.WRITES), paths, strict=True):
        assert {n: set(files) for n, files in table.items()} == {
            n: files for n in named if (files := {k for k, v in FILE["$defs"][n]["properties"]["params"]["properties"].items() if v == path})
        }
    codes = FILE["$defs"]["result"]["properties"]["error"]["anyOf"][1]["properties"]["code"]["enum"]
    assert set(codes) == stop.CODES


@pytest.mark.parametrize(
    ("place", "changed"),
    [
        ("/schema", {"schema": "blender-job/1"}),
        ("/budget/seconds", {"budget": {"seconds": True, "inputBytes": 1, "triangles": 1}}),
        ("/budget/seconds", {"budget": {"seconds": 0, "inputBytes": 1, "triangles": 1}}),
        ("/budget/triangles", {"budget": {"seconds": 1, "inputBytes": 1}}),
        ("/inputs/0/sha256", {"inputs": [{"file": "in/a.glb", "sha256": "A" * 64, "bytes": 1}]}),
        ("/commands/0/version", {"commands": [{**load(), "version": 9}]}),
        ("/commands/0/name", {"commands": [{**load(), "name": "$defs"}]}),
        ("/commands", {"commands": [load()] * 65}),
        ("/commands/0/params/objects", {"commands": [command("export.gltf", file="out/a.glb", objects=["a", "a"])]}),
        ("/commands/0/params/cellPixels", {"commands": [command("render.sheet", file="out/a.png", cellPixels=1024)]}),
    ],
)
def test_a_job_that_leaves_the_schema_is_told_where(place: str, changed: dict[str, object]) -> None:
    whole = document({}, load())
    RULES.check(whole, "job")
    with pytest.raises(schema.Violation) as found:
        RULES.check({**whole, **changed}, "job")
    assert found.value.place == place


def test_a_const_is_its_type_too() -> None:
    with pytest.raises(schema.Violation):
        RULES.check({**document({}, {**load(), "version": 1.0})}, "job")
