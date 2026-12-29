# SPDX-License-Identifier: GPL-3.0-or-later
"""A `.blend` of ours comes back from the author's computer, and anybody may have worked in it. Opening it starts nothing
and opens nothing.

Each trap is sprung once first, by opening the file as a careless program would: a trap that never closes proves nothing.
What was opened is seen by a file's time of last reading, which is set before its time of last writing here, so that any
reading moves it.
"""

import os
import shutil
from pathlib import Path

import pytest
from support import launch
from support.folders import Outcome, command, document, lay_out

LOOK = command("scene.describe", "look", file="in/level.blend")
OUTSIDE = ("library.blend", "picture.png", "sound.wav", "notes.txt")

START = """
import wave
bpy.ops.wm.read_factory_settings(use_empty=True)
def thing(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(0, 0, 0), (1, 0, 0), (0, 1, 0)], [], [(0, 1, 2)])
    made = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(made)
    return made
def save(name):
    bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/{name}', relative_remap=False)
"""

LIBRARY = """
thing('from outside')
save('library.blend')
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(HERE + '/library.blend', link=True) as (_, wanted):
    wanted.objects = ['from outside']
bpy.context.scene.collection.objects.link(wanted.objects[0])
save('level.blend')
"""

PLANTED = """
picture = bpy.data.images.new('picture', 4, 4)
picture.filepath_raw, picture.file_format = HERE + '/picture.png', 'PNG'
picture.save()
picture.source = 'FILE'
with wave.open(HERE + '/sound.wav', 'wb') as sound:
    sound.setnchannels(1), sound.setsampwidth(2), sound.setframerate(8000), sound.writeframes(bytes(1600))
open(HERE + '/notes.txt', 'w').write('x')
crate = thing('BOX_crate')
crate['ink_id'] = 'crate0000000'
paint = bpy.data.materials.new('paint')
paint.node_tree.nodes.new('ShaderNodeTexImage').image = picture
crate.data.materials.append(paint)
speaker = bpy.data.speakers.new('speaker')
speaker.sound = bpy.data.sounds.load(HERE + '/sound.wav')
bpy.context.scene.collection.objects.link(bpy.data.objects.new('speaker', speaker))
bpy.data.texts.load(HERE + '/notes.txt')
script = bpy.data.texts.new('start.py')
script.write(f'''import bpy
open("{HERE}/ran-script", "w").close()
bpy.app.handlers.depsgraph_update_post.append(lambda *_: open("{HERE}/ran-handler", "w").close())
''')
script.use_module = True
driver = crate.driver_add('location', 0).driver
driver.type, driver.expression = 'SCRIPTED', f'(open("{HERE}/ran-driver", "w").close() or 5)'
save('level.blend')
"""

CARELESS = """
bpy.context.preferences.filepaths.use_scripts_auto_execute = True
bpy.ops.wm.open_mainfile(filepath=HERE + '/level.blend', use_scripts=True)
bpy.data.objects['BOX_crate'].scale.x = 2
bpy.context.view_layer.update()
"""


@pytest.fixture(autouse=True)
def _the_program() -> None:
    assert launch.program() is not None, "INK_BLENDER names no program"


def made(folder: Path, script: str) -> Path:
    """The file, and every other file it names, none of them read since."""
    folder.mkdir()
    launch.scripted(folder, START + script)
    for name in OUTSIDE:
        if (folder / name).exists():
            os.utime(folder / name, (1_000_000_000, 1_700_000_000))
    return folder


def opened(folder: Path) -> set[str]:
    return {name for name in OUTSIDE if (folder / name).exists() and (folder / name).stat().st_atime != 1_000_000_000}


def ran(folder: Path) -> set[str]:
    return {p.name for p in folder.iterdir() if p.name.startswith("ran-")}


def looked_at(folder: Path) -> Outcome:
    """The runner's own reading, in the very folder the file was made in, so that every path in it still leads somewhere."""
    given = {"level.blend": (folder / "level.blend").read_bytes()}
    job = lay_out(folder.parent / "job", document(given, LOOK), given)
    for item in job.iterdir():
        shutil.move(item, folder / item.name)
    return launch.run(folder)


def test_a_script_a_handler_and_a_driver_start_nothing(tmp_path: Path) -> None:
    folder = made(tmp_path / "file", PLANTED)
    for name in ran(folder):
        (folder / name).unlink()

    outcome = looked_at(folder)
    objects = outcome.done("look")["metrics"]["objects"]
    assert next(o for o in objects if o["inkId"])["name"] == "BOX_crate"
    assert (ran(folder), opened(folder)) == (set(), set())

    launch.scripted(folder, CARELESS)
    assert ran(folder) == {"ran-script", "ran-handler", "ran-driver"}


def test_a_linked_library_stays_closed(tmp_path: Path) -> None:
    folder = made(tmp_path / "file", LIBRARY)
    assert (folder / "library.blend").exists()
    outcome = looked_at(folder)
    assert (outcome.exit, outcome.code, opened(folder)) == (4, "OPENS_OTHER_FILES", set())

    launch.scripted(folder, "bpy.ops.wm.open_mainfile(filepath=HERE + '/level.blend', load_ui=False, use_scripts=False)")
    assert opened(folder) == {"library.blend"}, "Blender opens it by itself: this is why the file is read before"
