# SPDX-License-Identifier: GPL-3.0-or-later
"""A checker for `blender-job-2.schema.json`: the few words of JSON Schema that file uses, and no others.

Blender's Python has no JSON Schema package, and the runner takes none along. A word this checker does not know fails
the run rather than being passed over, and `tests/unit/test_schema.py` asks that of every word in the file.
"""

import json
import os
import re
from collections.abc import Mapping, Sequence
from typing import Any, Final

_WORDS: Final = frozenset(
    "$ref oneOf anyOf const enum type pattern maxLength minimum maximum items minItems maxItems uniqueItems properties required additionalProperties".split()
)


def _is_type(value: object, name: str) -> bool:
    match name:
        case "null":
            return value is None
        case "boolean":
            return isinstance(value, bool)
        case "integer":
            return isinstance(value, int) and not isinstance(value, bool)
        case "number":
            return isinstance(value, int | float) and not isinstance(value, bool)
        case "string":
            return isinstance(value, str)
        case "array":
            return isinstance(value, list)
        case "object":
            return isinstance(value, dict)
    raise ValueError(f"{name} is no type this checker knows")


class Violation(Exception):
    """Where a document leaves its schema: the place in it (never the value there), and the definition it broke."""

    def __init__(self, place: str, definition: str | None = None) -> None:
        super().__init__(place)
        self.place = place
        self.definition = definition


class Schema:
    def __init__(self, document: Mapping[str, Any]) -> None:
        self.definitions: Mapping[str, Any] = document["$defs"]

    def check(self, value: object, definition: str) -> None:
        """Raises `Violation` at the first place `value` is not what `definition` says."""
        self._check(value, self.definitions[definition], "", definition)

    def _check(self, value: object, rule: Mapping[str, Any], place: str, name: str | None) -> None:
        unknown = set(rule) - _WORDS
        if unknown:
            raise ValueError(f"this checker does not know {sorted(unknown)}")

        def wrong(at: str = "") -> Violation:
            return Violation((place + at) or "the whole document", name)

        if "$ref" in rule:
            named = rule["$ref"].removeprefix("#/$defs/")
            self._check(value, self.definitions[named], place, named)
            return
        if "oneOf" in rule:  # the commands: told apart by their name, so that the fault is found in the right one
            asked = value.get("name") if isinstance(value, dict) else None
            branch = next((r for r in rule["oneOf"] if r["$ref"] == f"#/$defs/{asked}"), None)
            if branch is None:
                raise wrong("/name")
            self._check(value, branch, place, name)
            return
        if "anyOf" in rule:
            for branch in rule["anyOf"]:
                try:
                    self._check(value, branch, place, name)
                    return
                except Violation:
                    continue
            raise wrong()
        if "const" in rule and (value != rule["const"] or type(value) is not type(rule["const"])):
            raise wrong()
        if "enum" in rule and value not in rule["enum"]:
            raise wrong()
        if "type" in rule:
            names = rule["type"] if isinstance(rule["type"], list) else [rule["type"]]
            if not any(_is_type(value, n) for n in names):
                raise wrong()
        if isinstance(value, str):
            # fullmatch: a `$` would also stand before a line end that closes the text
            if "pattern" in rule and re.fullmatch(rule["pattern"], value) is None:
                raise wrong()
            if len(value) > rule.get("maxLength", len(value)):
                raise wrong()
        if isinstance(value, int | float) and not isinstance(value, bool):
            if not rule.get("minimum", value) <= value <= rule.get("maximum", value):
                raise wrong()
        if isinstance(value, list):
            self._check_list(value, rule, place, name)
        if isinstance(value, dict):
            self._check_object(value, rule, place, name)

    def _check_list(self, value: Sequence[object], rule: Mapping[str, Any], place: str, name: str | None) -> None:
        if not rule.get("minItems", 0) <= len(value) <= rule.get("maxItems", len(value)):
            raise Violation(place, name)
        if rule.get("uniqueItems") and len({json.dumps(v, sort_keys=True) for v in value}) != len(value):
            raise Violation(place, name)
        if "items" in rule:
            for index, item in enumerate(value):
                self._check(item, rule["items"], f"{place}/{index}", name)

    def _check_object(self, value: Mapping[str, object], rule: Mapping[str, Any], place: str, name: str | None) -> None:
        known: Mapping[str, Any] = rule.get("properties", {})
        for key in rule.get("required", []):
            if key not in value:
                raise Violation(f"{place}/{key}", name)
        if rule.get("additionalProperties") is False and not set(value) <= set(known):
            raise Violation(f"{place} (a member nobody asked for)", name)
        for key, inner in known.items():
            if key in value:
                self._check(value[key], inner, f"{place}/{key}", name)


def load() -> Schema:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "blender-job-2.schema.json"), encoding="utf-8") as f:
        return Schema(json.load(f))
