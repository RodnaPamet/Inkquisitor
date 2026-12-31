# Engine records

What a person saw when our add-on was run inside a real tool. Continuous integration cannot run Unreal, Unity or Maya,
so this is what stands in its place.

The first record is Blender 5.2.6 on Linux, made by the `Blender` workflow on 2026-12-30. For any other tool, version
or system there is none: there a command that writes is refused, and a command that reads is marked "not checked on
this version".

## Making one

On a computer that has the tool:

```bash
npm run engine:record -- --tool unreal --role TESTER
```

- `--tool` is `blender`, `maya`, `unity` or `unreal`. A tool whose adapter is not built yet says so and writes nothing.
  Blender has one, and the nightly `Blender` workflow makes its Linux record: it leaves the file as the artifact
  `blender-engine-record`, and a person lands it by pull request. Windows and macOS are run by hand.
- `--pictures` names a new or empty folder under the working directory, never this one. Each picture is copied there
  under the name the record gives it, and the copy is held to the record's hash; one that is missing or differs fails the
  run, and the record it wrote should not be landed. The workflow keeps that folder as the artifact
  `blender-engine-pictures`, and a person looks at the pictures there before the record is merged.
- `--role` is `OWNER`, `DEVELOPER`, `TESTER` or `NIGHTLY_JOB`. A role, never a name.
- `--version` picks one when two are installed.

The script makes a throwaway project in the system's temporary folder, works only there, and removes it. It takes no
project, so it cannot touch yours. Look at the pictures it leaves, then open a pull request with the new file.

## What a file holds

`<tool>-<version>-<date>.json`, with `-2` and so on for a second one that day. The schema is `engineRecordSchema` in
`src/lib/tools/records.ts`.

| Member | What it is |
|---|---|
| `tool`, `version` | The tool and its exact version. 5.2.6 says nothing about 5.2.7 |
| `os` | The system, its processor and its release. The release is kept and not compared |
| `bridgeSha256` | The hash of our add-on's folder, `bridges/<tool>` |
| `commands` | `PASS`, `FAIL` or `NOT_RUN` for each command, each with the hash of the contract it was run under |
| `pictures` | The hash of each picture a person looked at |
| `role`, `date` | Who ran it, by role, and when |

The tool may also be `desktop`, our own application. It has no add-on and no contract, so both hashes are `null`, and
its checks have names of their own.

## When a record stops counting

A record counts for a command only while both hashes are still true. An edit to the add-on stales all of its lines. An
edit to `contract.ts` or `effects.ts` stales every line of every tool. An edit to one command's entry in the catalogue
stales that command's lines.

`tests/guards/engine-records-current.test.ts` works the hashes out again. A record that went stale must be made again,
removed, or named in that test's `STALE` list, in the same pull request as the edit. Writes stay refused on it until it
is made again.
