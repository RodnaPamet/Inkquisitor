# Recorded answers of the engines

What a real tool answered, kept so that a test can play it back. One folder a tool: `blender`, `maya`, `unity`,
`unreal`. Unity's has one written by hand (13.4), until 16.1 records a real one; 14.2, 15.1 and 18.1 add theirs.

Every `.json` in those folders has a label and an answer, and nothing else:

```json
{
    "label": {
        "engine": "UNREAL",
        "version": "5.9.1",
        "date": "2027-02-01",
        "bridgeCommit": "0123456789abcdef0123456789abcdef01234567",
        "how": "captured"
    },
    "answer": {}
}
```

`how` is `captured` for what a tool really said, or `written by hand` for what we think it says. An answer written by
hand proves nothing about the tool. `bridgeCommit` is the commit of this repository whose add-on was running; an
answer of the tool's own server, taken before any add-on of ours, has `null`.

`tests/unit/tools/recorded-answers.test.ts` fails on an answer with no label, on a label that lacks a member, and on
one in another tool's folder. An answer is untrusted text: cut out paths, names and addresses of the person who
captured it before it lands.
