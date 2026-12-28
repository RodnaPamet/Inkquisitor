# Letter to Unity

**For the owner, before sending.** Unity's [Terms of Service](https://unity.com/legal/terms-of-service) were opened on
2026-12-28. The page says it was last updated on 16 November 2026. Clauses 17.2(p), 17.2(q), 17.2(ff) and 17.2(gg), and
the definition of "Authorized Agentic Access" in section 26, say what the plan says they say. A second reader opened
them again the same day and found the same words. The page was read through a tool that returns short quotes, so compare
the quotes below with the page before sending. Unity's documentation page [Ship commands in your own
package](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/ship-commands-in-package.html) (Unity Pipeline
1.2) was opened the same day. Two things to know: section 26 lets Unity withdraw an authorisation at any time, so ask
for the answer in writing; and nothing of this integration has been built. Unity also runs a partner programme, Verified
Solutions, which may be the right door for this letter.

---

Subject: May we develop and ship a Unity package driven through the user's own Unity CLI? (Terms of Service, 17.2(gg))

Dear [contact],

We are [company], the maker of Inkquisitor. It is an application that helps writers and game designers plan their work.
It asks questions, the author answers, and the answers become a structured design: characters, places, items, levels. We
are writing before we build anything for Unity, because your terms ask for authorisation first. We plan to sell a
desktop edition of the application. The Unity package itself would be free, under the MIT licence.

**What we would like to build.** A small Unity package of our own, with source anyone can read. It would add a fixed
list of typed commands to a Unity project: check the project, describe a scene, import an asset, write data assets,
place a simple grey-box level, run the project's tests, make a build. Each command takes values. None takes program
code.

The package would also hold a small runtime kit of ours, in C#, the same for every author: walk through the level, pick
things up, open a way, talk, finish a quest, save. It is off until the author turns it on in their project. Then it goes
into the game they build and release.

**How it would run.**

- The author installs Unity, the Unity CLI and the Unity Pipeline package from Unity, under their own account and
  licence. They install our package in their own project after reading what it does.
- Our application, on the author's own computer, proposes a plan: which commands, on which files. An AI model may help
  to make the plan. The author reads and approves it. Our application then runs the commands through the author's own
  Unity CLI.
- If the author turns it on, there is one more thing. An AI model writes a small C# behaviour for one rule of their
  game. Our application screens it. The author reads it and approves it before it runs, first in a scratch project,
  where it is compiled and tested through the CLI, and then in their own. When a try fails, the compiler's messages go
  back to the model.
- The author starts every run. Nothing runs by itself, and nothing of Unity runs on our servers. The model runs at the
  provider the author chose, under the author's own account. It is sent the design and messages like those above, never
  Unity's own files or documentation.
- We use only interfaces Unity documents. We ship no part of the Editor, the CLI, the Pipeline package or any other
  Unity software, and we do not decompile or study how they work inside.

**Our questions.**

1. **Clause 17.2(gg)** says one may not "develop, distribute, or use" a third-party integration that interfaces with an
   Offering "without Unity's prior written authorization", and says authorisation may come through Documentation. Your
   page [Ship commands in your own
   package](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/ship-commands-in-package.html) explains how
   to put commands in a package one distributes. Does it authorise us to develop and distribute the package described
   above? If not, will you authorise it, and what do you need from us?
2. **Clause 17.2(ff)** allows automated callers only by Authorized Agentic Access. Section 26 names the Unity command
   line interface, and agents "that you operate". Does a run that an AI model helped to plan, that the author approved,
   and that our application starts through the author's own CLI on the author's own computer count as authorised access?
   Does the optional part, where a model writes a piece of C# that the author approves, change the answer? Must our
   application, or the model behind it, be on a list?
3. **Clauses 17.2(p) and 17.2(q)** concern products similar to, competing with or replicating an Offering. Inkquisitor
   is not a game engine or an editor. It does plan a game with its author and can prepare a first level for them to work
   on in Unity. Do you see a conflict with either clause, given your own AI tools?
4. May the package also hold the runtime kit described above, which becomes part of the author's finished game and is
   given to its players? Does your answer to the first question cover it, or does it need one of its own?
5. May the author run the package's commands and tests with no Editor window open, in batch mode, on their own computer,
   with a Personal or a Pro seat? Or does that need a Build Server licence?
6. Would a private trial on our own computer, before you have answered the first question, already need your
   authorisation?

If there is a programme or a form for this request, please point us to it. We would be glad to show the design, and
later the package, before anyone receives it.

With thanks,

[sender]
[company]
