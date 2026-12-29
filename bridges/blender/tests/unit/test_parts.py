# SPDX-License-Identifier: GPL-3.0-or-later
"""The small pieces, one at a time: ids, the first line of an error, operators, and the three ported measures."""

import json
import math
import re
from pathlib import Path

import numpy as np
import pytest
from ink import measure, ops, result
from ink.names import Ids
from ink.stop import Stop, scrub
from support import models


class TestIds:
    def test_any_name_becomes_an_id_the_schema_takes(self) -> None:
        ids = Ids()
        given = [ids.give(n) for n in ("Cube.001", "mixamorig:Hips", "Left Arm", "", "../../etc", "--x", "é", "a\nb", "x" * 300)]
        assert given == ["Cube_001", "mixamorig_Hips", "Left_Arm", "object", "etc", "x", "object-2", "a_b", "x" * 64]
        assert all(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", g) for g in given)

    def test_no_two_are_one_whatever_their_case_and_length(self) -> None:
        ids = Ids()
        given = [ids.give(n) for n in ("Cube", "cube", "Cube.", "Cube-2", *["y" * 80] * 12)]
        assert given[:4] == ["Cube", "cube-2", "Cube-3", "Cube-2-2"]
        assert len({g.casefold() for g in given}) == len(given)
        assert max(map(len, given)) == 64


class TestScrub:
    @pytest.mark.parametrize(
        ("said", "kept"),
        [
            ("Error: Cannot open '/home/jo smith/x.glb': no such file\nmore", "Error: Cannot open <path>: no such file"),
            ("\n  Error: read C:\\Users\\Jo Smith\\x.glb failed", "Error: read <path>"),
            ("Warning: no path here, and 3/4 is none", "Warning: no path here, and 3/4 is none"),
            ("Error: (/tmp/a) and more", "Error: (<path>"),
            ("a\x1b[31mb\tc", "a [31mb c"),
            ("", ""),
        ],
    )
    def test_keeps_the_first_line_and_no_folder(self, said: str, kept: str) -> None:
        assert scrub(said) == kept

    def test_a_long_line_is_cut(self) -> None:
        assert len(scrub("x" * 9000)) == 500


class TestOperators:
    def test_a_cancelled_operator_stops_the_job(self) -> None:
        with pytest.raises(Stop) as stopped:
            ops.call("object.join", lambda: {"CANCELLED"}, result.Report())
        assert (stopped.value.code, stopped.value.detail) == ("OPERATOR_CANCELLED", "object.join")

    def test_an_operator_s_error_keeps_its_first_line_only(self) -> None:
        def fails() -> set[str]:
            raise RuntimeError("Error: Cannot read '/home/jo/x.glb'\nTraceback of ours")

        with pytest.raises(Stop) as stopped:
            ops.call("import_scene.gltf", fails, result.Report())
        assert (stopped.value.code, stopped.value.detail) == ("OPERATOR_ERROR", "import_scene.gltf: Error: Cannot read <path>")

    def test_a_warning_beside_finished_is_kept_and_other_talk_is_not(self) -> None:
        def warns(times: int) -> set[str]:
            print("INFO: started\nWarning: Unwrap failed to solve 1 of 1 island(s)\n03:52:04 | WARNING: a texture is missing\nSaved: '/job/x'")
            for _ in range(times):
                print("Error: again")
            return {"FINISHED"}

        report = result.Report()
        ops.call("uv.unwrap", warns, report, times=0)
        assert report.warnings == ["Warning: Unwrap failed to solve 1 of 1 island(s)", "WARNING: a texture is missing"]
        ops.call("uv.unwrap", warns, report, times=500)
        assert (len(report.warnings), report.warnings[-1]) == (result.WARNINGS_MAX, "and more warnings than are kept")


class TestResult:
    def test_an_output_that_is_missing_empty_or_a_link_is_none(self, tmp_path: Path) -> None:
        (tmp_path / "out").mkdir()
        (tmp_path / "real.glb").write_bytes(b"x")
        (tmp_path / "out" / "empty.glb").write_bytes(b"")
        (tmp_path / "out" / "link.glb").symlink_to(tmp_path / "real.glb")
        for name in ("missing", "empty", "link"):
            with pytest.raises(Stop) as stopped:
                result.outputs_of(str(tmp_path), [f"out/{name}.glb"])
            assert stopped.value.code == "OUTPUT_MISSING"

    def test_a_result_that_cannot_be_written_whole_is_not_there(self, tmp_path: Path) -> None:
        with pytest.raises(ValueError, match="JSON"):
            result.write(str(tmp_path), {"metrics": float("nan")})
        assert list(tmp_path.iterdir()) == []

    def test_a_name_of_any_script_is_written_as_it_is(self, tmp_path: Path) -> None:
        result.write(str(tmp_path), {"name": "Кула 塔"})
        assert json.loads((tmp_path / "result.json").read_text("utf-8")) == {"name": "Кула 塔"}


def boxes_of(*meshes: models.Mesh) -> measure.Floats:
    whole = models.joined(*meshes)
    return measure.part_boxes(np.array(whole.points, dtype=np.float64), np.array(whole.triangles, dtype=np.int64))


def cube_at(x: float) -> models.Mesh:
    return models.box((x, 0, 0), (x + 1, 1, 1))


class TestFloatingParts:
    def test_a_mesh_split_along_its_hard_edges_is_one_part(self) -> None:
        points = np.array([models.CUBE.points[i] for t in models.CUBE.triangles for i in t], dtype=np.float64)
        points[points == 0] = -0.0  # as a turned model has them: minus nothing is where nothing is
        boxes = measure.part_boxes(points, np.arange(36).reshape(-1, 3))
        assert boxes.tolist() == [[-0.5, -0.5, 0, 0.5, 0.5, 1]]

    def test_a_long_strip_is_one_part_however_its_points_are_numbered(self) -> None:
        order = np.random.default_rng(1).permutation(20_001)
        points = np.zeros((20_001, 3))
        points[order, 0] = np.arange(20_001)
        points[order, 1] = np.arange(20_001) % 2
        triangles = np.stack([order[:-2], order[1:-1], order[2:]], axis=1)
        assert len(measure.part_boxes(points, triangles)) == 1

    def test_one_part_far_off_floats(self) -> None:
        check = measure.check_assembly(boxes_of(cube_at(0), cube_at(1.0), cube_at(5)), 0.01)
        assert (check.result, check.value) == ("WARN", 1)

    def test_two_pairs_standing_apart_do_not_hold_each_other(self) -> None:
        check = measure.check_assembly(boxes_of(cube_at(0), cube_at(1.05), cube_at(10), cube_at(11.05)), 0.01)
        assert (check.result, check.value) == ("WARN", 2)

    def test_a_chain_of_parts_that_touch_is_whole_and_a_small_gap_is_allowed(self) -> None:
        assert measure.check_assembly(boxes_of(*(cube_at(i * 1.01) for i in range(12))), 0.01).result == "PASS"

    def test_more_parts_than_are_compared_is_not_a_pass(self) -> None:
        check = measure.check_assembly(np.zeros((measure.PARTS_MAX + 1, 6)), 0.01)
        assert (check.result, check.reason) == ("NOT_ASSESSED", "TOO_MANY_PARTS")


class TestTransformsAndPivot:
    PLAIN = measure.Transform("plain", 0, (1, 1, 1), False, False)

    def results(self, *others: measure.Transform) -> list[tuple[str, str | None]]:
        return [(c.result, c.about) for c in measure.check_transforms([self.PLAIN, *others], 0.01, 0.0001)]

    def test_nothing_left_over(self) -> None:
        assert self.results() == [("PASS", None)] * 3

    def test_a_turned_root_fails_and_a_turned_child_may_be_a_pose(self) -> None:
        child = measure.Transform("child", 90, (1, 1, 1), False, True)
        root = measure.Transform("root", 5, (1, 1, 1), False, False)
        assert self.results(child)[0] == ("WARN", "child")
        assert self.results(child, root)[0] == ("FAIL", "root")

    def test_a_thing_shrunk_to_a_point_is_not_said_to_be_turned(self) -> None:
        found = measure.transform_of("gone", np.zeros((3, 3)), False)
        assert (found.rotation_deg, found.scale, found.mirrored) == (0, (0, 0, 0), False)

    def test_a_stretched_object_fails_and_so_does_a_mirrored_one(self) -> None:
        assert self.results(measure.Transform("big", 0, (1, 1, 100), False, True))[1] == ("FAIL", "big")
        assert self.results(measure.Transform("mirror", 0, (-1, 1, 1), True, False)) == [("PASS", None), ("PASS", None), ("FAIL", "mirror")]

    @pytest.mark.parametrize("degrees", [0, 0.02, 45, 90, 180])
    @pytest.mark.parametrize("mirror", [1, -1])
    def test_a_turn_is_read_whatever_the_stretch_and_the_mirror(self, degrees: float, mirror: int) -> None:
        turn = math.radians(degrees)
        about_z = np.array([[math.cos(turn), -math.sin(turn), 0], [math.sin(turn), math.cos(turn), 0], [0, 0, 1]])
        # as Blender keeps it, in half precision
        matrix = (about_z @ np.diag([2, 3, 4 * mirror])).astype(np.float32).astype(np.float64)
        found = measure.transform_of("a", matrix, False)
        assert found.rotation_deg == pytest.approx(degrees, abs=1e-3)
        assert found.scale == pytest.approx((2, 3, 4))
        assert found.mirrored == (mirror < 0)

    def test_the_pivot_is_the_one_root_or_the_origin(self) -> None:
        at = np.array([1.0, 2.0, 3.0])
        assert measure.find_pivot({"a": at}).tolist() == [1, 2, 3]
        assert measure.find_pivot({"a": at, "b": at}).tolist() == [0, 0, 0]

    @pytest.mark.parametrize(
        ("pivot", "expected"),
        [((0.5, 0.5, 0.005), ("PASS", None)), ((0.5, 0.5, 0.5), ("WARN", "NOT_AT_THE_BASE_CENTRE")), ((0.5, 0.5, -3), ("WARN", "OUTSIDE_THE_MODEL"))],
    )
    def test_the_pivot_belongs_at_the_middle_of_the_base(self, pivot: tuple[float, float, float], expected: tuple[str, str | None]) -> None:
        check = measure.check_pivot(np.array(pivot), np.zeros(3), np.ones(3), 0.01)
        assert (check.result, check.reason) == expected
