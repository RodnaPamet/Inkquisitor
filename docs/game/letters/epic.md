# Letter to Epic Games

**For the owner, before sending.** The Unreal Engine End User License Agreement was read on 2026-12-28 as the
[`LICENSE.txt`](https://raw.githubusercontent.com/UnrealEngine/UnrealEngine/release/LICENSE.txt) of Epic's public
repository, last updated 10 December 2026. Section 7 ("Engine Products") says what the plan says it says. The file was
read through a tool that returns short quotes, so compare the quotes below with the file before sending. A second reader
opened it again the same day and found the same words. The agreement's own web page was not opened: it refused the
reader that made our report. No engine source was opened, and nothing of this integration has been built.

---

Subject: Is an editor plug-in with none of Epic's code an "Engine Product"? (Unreal Engine EULA, section 7)

Dear [contact],

We are [company], the maker of Inkquisitor. It is an application that helps writers and game designers plan their work.
It asks questions, the author answers, and the answers become a structured design: characters, places, items, levels. We
would like authors to be able to take that design into their own Unreal project. We plan to sell a desktop edition of
the application. What goes into Unreal would be free.

**What we would like to build.** A plug-in of our own for the Unreal Editor, written in Python, free, with source anyone
can read, under the MIT licence. A second small plug-in holds content assets of our own that a game may use. They add a
fixed list of commands: check the project, describe a level, import an asset, fill data tables, place a simple grey-box
level, run the project's tests. Each command takes values. None takes program code.

**And a small kit in C++.** It is our own source under the MIT licence, the same for every author: data table rows, and
a simple play loop (pick up, open a way, talk, finish a quest, save). It includes the engine's public headers by name
and holds no copy of them. When the author agrees, it is copied into their own project as source, compiled there with
their own copy of the engine, and becomes part of the game they build. We never distribute it compiled.

**How it would run.**

- The author installs Unreal Engine 5.9 or later from Epic, under their own agreement with you. They install our plug-in
  in their own project after reading what it does.
- Our application, on the author's own computer, proposes a plan. An AI model may help to make the plan. The author
  reads and approves it, and then the commands run in the author's own editor. The author starts every run.
- If the author turns it on, there is one more thing. An AI model writes a small C++ part for one rule of their game.
  Our application screens it. The author reads it and approves it before it runs, first in a scratch project, where it
  is built and tested with their own engine, and then in their own project, where it is theirs. When a try fails, the
  compiler's messages go back to the model, which runs at the provider the author chose. No engine source is sent.
- We use only interfaces Epic documents. Our plug-ins and our application contain no engine code, no code from the
  Developer or Editor directories, no Epic tool and no Epic sample content. We do not distribute or change the engine.

**Our questions.**

1. **Section 7** says an "Engine Product" is "any Product that is designed or made available to enable others to (a)
   create, build, package, or export their own Products or (b) export code or content containing any of the Licensed
   Technology". We found no exception for plug-ins or scripts. Is a plug-in like ours, which is our own source and holds
   none of Epic's code, an Engine Product?
2. Is our desktop application, which runs beside the editor and sends it commands, an Engine Product?
3. Is the C++ kit an Engine Product, given that it uses the engine's headers and is compiled in the author's project?
4. If any of the three is, does the duty to say that it "is a fork of Unreal Engine that is independently maintained"
   apply to it? It is not a fork, and saying so would mislead people. Which wording would you accept instead?
5. If any is, do we have to send a Release Form before we distribute it, and what does it cover?
6. May we give the plug-ins and the kit to authors from our own website, or only through Fab?

A short written answer is enough. We will not release this part before we have one.

With thanks,

[sender]
[company]
