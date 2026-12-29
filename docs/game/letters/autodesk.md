# Letter to Autodesk

**For the owner, before sending. THE LIVE TERMS COULD NOT BE OPENED.** On 2026-12-28 Autodesk's [General
Terms](https://www.autodesk.com/company/terms-of-use/en/general-terms) and its Platform Services terms both refused our
reader (HTTP 403), and refused a second reader the same day. What this letter says about section 8.3 comes from search
results that quote the page, which date the General Terms 30 March 2026 and the Platform Services terms 28 April 2026.
The gist agrees with the plan: the interfaces are for "Your internal business use", and "commercial software products or
services" need "a separate developer license". **Open section 8.3 in a browser and correct the quotes before sending.**
Nothing of this integration has been built.

---

Subject: Does a Maya module sold with a commercial product need a developer licence? (General Terms, 8.3)

Dear [contact],

We are [company], the maker of Inkquisitor. It is an application that helps writers and game designers plan their work.
It asks questions, the author answers, and the answers become a structured design: characters, places, items, levels. We
plan to sell a desktop edition of it, and would like it to work with Maya for authors who have their own Maya licence.

**What we would like to build.** Two small pieces of our own, in Python, with source anyone can read:

- a Maya module, which adds a fixed list of commands to the author's Maya: describe the scene, check a model, build a
  rig from a template, export for a game engine;
- a batch worker, a script that the author's own Maya runs through `mayapy`, with no window, for checks and exports.

**How it would run.**

- The author installs Maya from Autodesk, under their own subscription. They install our module after reading what it
  does.
- Our application, on the author's own computer, proposes a plan. An AI model may help to make the plan. The author
  reads and approves it, and then the commands run in the author's own Maya. The author starts every run.
- Each command takes values. None takes program code.
- We use only the Python interfaces Autodesk documents for Maya. We ship no part of Maya or any other Autodesk software,
  no Autodesk script and no Autodesk logo. We do not run Maya for anyone else, share a licence, or offer Maya as a
  service.

**Our questions.**

1. As we understand **section 8.3 of the General Terms**, the interfaces that come with an Offering may be used to
   develop things for internal business use, and developing commercial software products or services needs a separate
   developer license. Does that apply to a Maya module and a batch worker that use only Maya's own Python interface, and
   that are sold with, or given away beside, a commercial product?
2. If it does, which licence do we need? Is membership of the Autodesk Developer Network enough, or is it one of the
   Access Options of the Platform Services terms?
3. Does the answer change if the module itself is free and under an open-source licence, and only the application beside
   it is sold?
4. Does it need the licence while we develop and test, or only when we distribute?
5. May the author run the batch worker on their own computer under an ordinary Maya or Maya Indie subscription?

A short written answer is enough. We will not release this part before we have one.

With thanks,

[sender]
[company]
