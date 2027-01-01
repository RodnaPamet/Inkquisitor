# Bring a model, a picture or a sky into a game

A game's **Assets** page keeps the files of each asset of the game: models, pictures for surfaces, and skies. This page
says how files come in, what is asked about them, and what the page does with the answers. It is part of the desktop
application.

Files are never sent anywhere. They stay on your computer: the application copies each into its own folder, under a name
made from the file's contents. Those copies are not encrypted.

## What can be read

| File | What it is |
|---|---|
| `.glb` | A model, with its pictures inside. |
| `.gltf` | A model whose other files lie beside it. The application packs it into one file. Every file it names must be in the same folder or below it. |
| `.png`, `.jpg` | A picture for a surface. |
| `.hdr`, `.exr` | A sky. |

A model in another format, such as `.fbx`, `.blend`, `.obj` or `.usd`, is named and not read. Open it in Blender and
save it as GLB.

Each file is looked at before anything opens it: how large it says it is, how large its pictures are, and whether it
points at anything outside itself. A file that claims too much is refused, and the page says why.

A picture or a sky is always brought in as **what things are made from**. Only a model can be brought in for an engine.

## One file

1. Open the asset on the **Assets** page. An asset belongs to an asset entry in the game's bible; choose **Start on its
   files** beside an entry that has none yet.
2. Under **Add files**, give the file's full path and say what it is for.
3. Say where it came from:
   - **Licence**: the licence on the page you got it from. Choose **Your own work** for something you made, and **I do
     not know** if you cannot tell.
   - **Who made it**.
   - **Address of the page you got it from**, and the day.
4. Choose **Add these files**.

A file whose licence you do not know is kept and checked like any other, but that version cannot be approved. The same
goes for a licence the list marks as one that cannot be used. What a version says of where it came from never changes:
once you know the licence, add the same file again with the right answers, and it becomes a new version that can be
approved.

The very same file with the very same answers makes no new version. The page says that it is in the game already.

## A whole folder

1. Under **Bring files in**, give the folder's full path and choose **Look in the folder**.
2. Read the list. Nothing has been copied yet. For each file it says what it is, why it cannot be taken if it cannot, and
   whether the very same file is in the game already, and where. At most 500 files are listed; a folder with more says so.
3. For each file you want, choose the asset it becomes a new version of. Nothing is chosen for you, even where a file has
   the same name as an asset. A file that no asset is named after offers **Make an asset entry**, which opens the form
   for a new entry with the name filled in. Bringing files in never writes to the bible by itself.
4. Say once where the chosen files came from, then choose **Bring in**.

A file that is in the game already cannot be chosen from the list, whatever it is called now. To correct what was
recorded of it, add it as one file. If a file changes between the list and the copy, it is refused: look in the folder
again.

A file whose name, with the folders it is in, is very long, holds a line break or ends in a space is listed as one that
cannot be taken. Rename it, then look in the folder again.

## The free library

The application can search one free library, **Poly Haven**, for skies, surfaces and models. Everything in it is under
CC0, which allows any use and asks for no credit. Every result says **From Poly Haven, CC0**.

The library is **off** until you turn it on under **Settings → Tools**. While it is off the application asks Poly Haven
nothing at all.

While it is on:

- A search asks Poly Haven for its list of one kind (skies, surfaces or models) and looks through that list on your
  computer. The word you search for is not sent.
- The application tells Poly Haven's servers that it is Inkquisitor. As with any website, they see your computer's
  internet address. Nothing of your game is sent.
- **Bring it in** fetches the files of one result into the asset that is open. The version records that it came from the
  library, its page there, the day, and the licence.
- A surface becomes up to three pictures: its colour, its normal map, and one picture that holds its shadow, roughness
  and metal. Where the library has no such picture, the page says which is missing.

What the library sends is checked like a file of your own, and each file must be exactly the one the library described.

## The credits

**Download the credits** gives a file named `CREDITS.md`. It lists every approved asset of the game with its maker, its
licence, the address it came from and the day, as they were recorded when the asset was brought in. Assets whose licence
asks for a credit come first.

It also lists an earlier version of an asset that went into a project, if that change was not undone there, even after
you approved a newer version: its file may still be in the game, and its licence may still ask for a credit. Such a
version says so on a line of its own.

The file says what was written down. It does not say who owns anything, and it is not legal advice. Read it before you
hand it on, and correct what was recorded wrongly by adding the same file again with the right answers and approving
that version.

## What is not there yet

- Choosing a file in a file dialog. For now a file or a folder is named by its full path.
- Other libraries.
