# Where the tools are looked for

What `src/lib/tools/discovery/` looks at (Phase 13.4), where each place is written down, and whether a person has seen it
on a real computer. **Nobody has yet**: every row says "not checked" until the run at the end of this page is made. A place
that is not checked is tried, and nothing is said when it leads nowhere. "Found" on the Tools page never rests on a list
alone: the file has to be there, under its own name, in a place that fits.

The order for each tool: what the author chose, the maker's own program, a file or a registry key, the usual folder, the
search path. What the sources say in full is in [the report](research/local-first-apps.md), section 6.

When a place is checked, write the system, the tool's version and the date in its last column. When it is wrong, change the
code and its row together.

## Unity

| What | Where | Source | Checked |
|---|---|---|---|
| Its own program | `unity` on the search path, in `~/.local/bin`, or in `UNITY_CLI_HOME` and its `bin`; asked `editors -i --format json` | [Unity](https://docs.unity.com/en-us/unity-cli/use-unity-cli). That `bin` may be in it is a guess | not checked |
| Its answer | an envelope with `success`, `command`, `data`, `errors`, `warnings`; exit code 11 means none | [Unity](https://docs.unity.com/en-us/unity-cli/reference/output-formats). What is inside `data` is not documented | not checked: the recorded answer is written by hand |
| What it is told | `UNITY_NO_CLI_INVOKED_TELEMETRY`, `UNITY_NO_CRASH_REPORT` and `UNITY_NO_CLOUD`, each `1` | [Unity](https://docs.unity.com/en-us/unity-cli/data-collection-privacy-controls/turn-off-data-collection) | not checked |
| Unity Hub's data folder | `%APPDATA%\UnityHub`; `~/Library/Application Support/UnityHub`; `~/.config/unityhub` and `~/.config/UnityHub` | [Unity](https://docs.unity.com/en-us/hub/hub-log-locations); the second Linux spelling from the `unity-hub` crate 0.6.1 | not checked |
| Editors added by hand | `editors.json` there | the same crate, from before Hub 4 | not checked |
| A folder the author chose | `secondaryInstallPath.json` there | the same crate | not checked |
| The usual folder | `C:\Program Files\Unity\Hub\Editor`; `/Applications/Unity/Hub/Editor`; `~/Unity/Hub/Editor` | [Unity](https://docs.unity.com/en-us/hub/settings) | not checked |
| The editor in a version's folder | `Editor\Unity.exe`; `Unity.app/Contents/MacOS/Unity`; `Editor/Unity` | the same crate | not checked |

**`unity` is a name others have.** The editor is called so too, and starting that opens a window; an old Linux desktop was.
So a `unity` that is the editor, or in a folder of the Linux system's own, is never started.

## Unreal Engine

| What | Where | Source | Checked |
|---|---|---|---|
| The launcher's list | `%ProgramData%\Epic\UnrealEngineLauncher\LauncherInstalled.dat` | [a forum post](https://forums.unrealengine.com/t/where-does-the-engine-launcher-keep-its-settings-specifically-engines-install-locations-on-windows/1168872) | not checked |
| Engines for everybody | `HKLM\SOFTWARE\EpicGames\Unreal Engine\<version>`, `InstalledDirectory` (`EpicGames` without a space) | the same post | not checked |
| Engines the author built | `HKCU\Software\Epic Games\Unreal Engine\Builds` (with a space) | [X157's notes](https://x157.github.io/UE5/Windows-Registry-Keys) | not checked |
| Linux | `~/.config/Epic/UnrealEngine/Install.ini`, `[Installations]` | a third-party note | not checked |
| The usual folder | `%ProgramFiles%\Epic Games\UE_5.x`; `/Users/Shared/Epic Games/UE_5.x` | `ue4cli` 0.0.54 | not checked |
| The editor | `Engine\Binaries\Win64\UnrealEditor.exe`; `Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor`; `Engine/Binaries/Linux/UnrealEditor` | `ue4cli`; Linux by the same pattern, a guess | not checked |

## Blender

| What | Where | Source | Checked |
|---|---|---|---|
| The installer's entry | `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall\<code>`, `Publisher` = `Blender Foundation`; `InstallLocation`, `DisplayVersion` | read from Blender's [packaging file](https://raw.githubusercontent.com/blender/blender/main/build_files/cmake/packaging.cmake) and CMake's installer | not checked |
| What opens a `.blend` file | `HKCR\.blend` names a class, whose `shell\open\command` names `blender-launcher.exe`; `blender.exe` beside it is used | Blender's own source, read for facts | not checked |
| The usual folder, Windows | `C:\Program Files\Blender Foundation\Blender <x.y>\blender.exe` | the same packaging file | not checked |
| The usual folder, macOS | `/Applications/Blender*.app/Contents/MacOS/Blender`, and in `~/Applications` | general knowledge | not checked |
| Linux | `/snap/blender/current/blender`, and the search path | how a snap is laid out; general knowledge | not checked |
| Its version | `blender --version`; a Mac application's `CFBundleShortVersionString` | Blender's manual | not checked by this finder |

A copy from the Microsoft Store, from Steam or from a zip leaves little behind. "Choose it myself" is the answer there.

## Maya

| What | Where | Source | Checked |
|---|---|---|---|
| The registry | `HKLM\SOFTWARE\Autodesk\Maya\<year>\Setup\InstallPath`, `MAYA_INSTALL_LOCATION` | posts for 2011 and 2022; nothing for 2025 and later | not checked |
| The usual folder | `C:\Program Files\Autodesk\Maya<year>\bin`; `/Applications/Autodesk/maya<year>/Maya.app/Contents/bin`; `/usr/autodesk/Maya<year>/bin`, also in lower case | [Autodesk](https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Scripting/files/GUID-D64ACA64-2566-42B3-BE0F-BCE843A1702F.htm) | not checked |

Nothing of Maya is started, and found does not mean licensed.

## Who signed it

Asked on Windows (`Get-AuthenticodeSignature`) and macOS (`codesign`) before a program is started. On macOS the certificate
has to be one that Apple issued (`-R=anchor apple generic`), because anybody can make one of their own with a maker's name on
it. The names are how the makers are known to sign; a name that is another reads "Publisher not checked" and asks for the
author's own choice.

| Tool | The organisation's name begins with | Checked |
|---|---|---|
| Blender | `Stichting Blender Foundation`, `Blender Foundation` | not checked |
| Maya | `Autodesk` | not checked |
| Unity | `Unity Technologies` | not checked |
| Unreal Engine | `Epic Games` | not checked |

A Mac's application is checked as a whole, and one that writes into its own folder no longer fits its signature. It then reads
"changed after its maker signed it" and is never started. Look at each tool AFTER it has been opened and used once: if one
of them does that to itself, the rule for it is the owner's to decide.

## The registry's letters

`reg.exe` prints in the console's own code page. A folder whose letters that page has not got is printed wrong, so it does
not exist as printed, and that program is missed. If the run below shows it, the answer is `registry-js` 1.16.1, which
reads the registry itself. It has an install script, so `LOCK_INSTALL_SCRIPTS` in `scripts/check-lock.js` moves with it.

## The run by hand

By a person, on Windows 11 and on a Mac, each with two versions of one tool and one program in an unusual folder, one of
whose names holds a letter outside English:

1. open Settings, Tools, and compare every row with what is there: version, path, how it was found, publisher;
2. choose the one in the unusual folder; turn one off; look again; on the Mac, once more after each tool was used;
3. rename a program's folder, look again, name it back, look again.

| Date | System | Tools and versions | What was wrong |
|---|---|---|---|
| | | | |
