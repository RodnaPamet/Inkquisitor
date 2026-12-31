# Build a grey level in Blender

A level's **Layout** tab holds a grey plan of the level: its floor and walls, its doors, what lies in it and who stands in
it. Inkquisitor can build that plan in Blender, as plain boxes and markers, in a Blender project folder on your computer.
This page says what is made, what a second build keeps, and what the page means when it says **limited protection**. It
is part of the desktop application.

Nothing in the bible changes when a level is built, and nothing is sent anywhere.

## Before you start

- The game needs a Blender project folder, linked on the **Engine** page.
- Blender has to be found on this computer, and this version of Blender checked by Inkquisitor. The page says so when it
  is not.
- The level needs a layout whose places were worked out. Save your changes to the layout first.
- If the level is open in Blender, save it and close it there.

## What is made

1. On the level's **Layout** tab, under **In Blender**, choose **Plan the build**.
2. Inkquisitor works out the whole plan first and writes nothing: every box and marker it would make or change, and every
   file it would write. The plan waits for you on the **Engine** page.
3. Read it, then approve it or say no. Before anything is written, a copy of what the plan changes is kept, so that it
   can be put back.

What is written in the project folder, under `Inkquisitor/levels/` and a folder named after the level's address:

| File | What it is |
|---|---|
| `level.blend` | The level in Blender: a grey box for each piece, a marker for each marker, each where the layout puts it. |
| `level.glb` | The same level as a model file, for an engine to read. |

Afterwards Blender is asked again what stands where, and the tab says whether everything stands as planned. It says
"built" only of a build that was carried out and read back.

A layout in which a rule that must hold does not hold is built only when you tick **Build it anyway**, for that layout.
A thing for which no place was found is left out, and named.

## What a second build keeps

You may work on the level in Blender between builds. A second build never writes over your work without asking:

- **What you added yourself** is yours. Inkquisitor did not make it, so it is kept as it is.
- **What Inkquisitor made and you moved, turned, resized or took out** is named, each thing on its own line. Say whose
  place counts: **Keep mine** or **Take the layout**, for each or for all of them.
  - A place you keep is not built over. It comes back to the **Layout** tab as a proposed place, for you to accept or
    reject. Nothing of the layout changes until you do.
  - A size you changed is not taken over into the layout.
- **A file that was changed outside Inkquisitor**, or that Inkquisitor did not write, is written over only when you say
  so, under **Write over these files**.
- A level that now uses files outside it, such as a linked library or a font, is not opened at all. Take them out, or
  pack them into the file, and plan the build again.

If something went wrong, the copy kept before the build can be put back from the **Engine** page.

## Limited protection

Blender is a program of its own, and the level file is opened in it. How closely Inkquisitor can watch it depends on your
computer:

- **On Linux** Blender is shut in: it can write only in the one folder of the job it is given, sees nothing of your
  files but that folder, has no network, and has hard limits on its time and memory.
- **On macOS and Windows** that is not possible. Blender runs with your own rights, as it does when you open it yourself.
  It is still given its own copy of the files, watched, and ended when it takes too long or too much memory. The page says
  **limited protection** wherever this is so.

Either way, a level file is read before Blender opens it, and one that would make Blender open other files is refused.
