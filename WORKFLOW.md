# The loop: from an issue to a commit

Every change goes through these steps, in this order. Each step's rules come
first, numbered and short; under them, "Where these come from" keeps what
each rule was learned from: the old bullets word for word, then entries written
from an agent's notes, another project's file and the owner's words. Read the
rules; read a background when a rule's edge is unclear.

**The plan doc** is a Claude Doc when the work is in Claude Code, and a
ChatGPT Page when it is in Codex (2.5). Every rule or background below that
names the plan doc or a Claude Doc means either. Where one names a tab, a
revision or an export, that is how a Claude Doc does it; a ChatGPT Page does
the same by its own means.

The rest - the code, the data, the two WebUIs, testing, versions, branches -
is in `AGENTS.md` and each folder's. A change to the loop is made here, never in
memory (9.4).

## The loop

1. **Take the issue** - search first; read the open issues on the same path.
2. **Write the plan** - in a plan doc: where, before and after, the
   alternatives, the checks, the commits; the questions last.
3. **Plan review** - a fresh agent reads each round before it goes to the
   owner.
4. **The owner's round** - read the doc and every thread; one write a round;
   back to 3 until the questions are answered.
   *Gate:* the owner's yes to post it and to start building, asked in one
   message once the answers are applied and the Final tab written.
5. **Post, then build** - the Final on its issue first; then one commit at a
   time.
6. **Prepare the commit** - `--all`, the version, the message, staged by path.
7. **Build review** - a fresh agent for each commit reads it against the plan
   as posted.
8. **The owner's review in agent-review** - the owner types
   `/agent-review:review`; every comment answered.
   *Gate:* the owner's yes. Commit, tag when it carries a version, and back to
   5 for the next commit.
9. **After the last commit** - push only when asked; before `/clear`, the
   session's learnings are proposed.

## 1. Take the issue

- **1.1** Every change has an issue before its plan is posted; work a check turned up gets one too. Repo maintenance - the agents' own files, as this file's move - needs none (background: step 5). A change asked for on top of the feature just built - its look, its words - is a follow-up on that issue: planned and posted there as comments, with no new issue.
- **1.2** Before drafting an issue, search every issue's title and body, and the history's "Fixes #N", unpushed commits included. A finding goes on the issue that already holds it.
- **1.3** Before a plan's first draft, read the open issues on the same path, its "Related issues" first. An issue whose gain another open issue takes is planned with it, each part's gain weighed with the agreed follow-ups done; the smallest change is tried on a prototype before a larger one is designed.
- **1.4** Issues grouped together still come one at a time: each planned, built and committed on its own. Two in one plan only when that is clearly faster, saying why.
- **1.5** An issue asked for in the middle of a task is filed at once, with no plan. Only the half that is new; the issue holding the rest is named; a word with two meanings goes under "To decide" and is asked. No text is shown for approval first; the reply gives the link and the reading taken.
- **1.6** A new issue gets a type (`bug`, `enhancement` or `code-refactor`) and an area. `next` (the next release's work, about ten issues, bug fixes mixed with changes a user sees) or `backlog` (the shortlist for the weeks after) goes on only when the owner places it; an issue with neither waits for later. Issues planned together are sub-issues of one parent issue.
- **1.7** An issue lets someone take it up without redoing the work: what the user sees; why, with the code by file, function and line; every case seen, by the shape of its data; how many cases one library has; how to see it, with a made-up example; what a fix touches; what is not yet known. Its text follows 5.4. Before a draft is shown, each section is checked to be there, what was seen is told apart from what was counted, and the draft is searched for ids.
- **1.8** An issue that does not reproduce, or works again with no commit shown to fix it, is not closed: it gets a comment - what was tested, on which version, what would settle it - and the labels `investigate` and `low-priority`.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 1.3.*

- **An issue whose gain another open issue takes is planned with it.**
  Before a plan's first draft, the open issues on the same path are read, the
  issue's own "Related issues" first. Each part's gain is weighed with the
  agreed follow-ups done, and the smallest change is tried on a prototype
  before a larger one is designed. #433's plan agreed #407 next in question
  1, and went 13 rounds, six reviews and 1,134,565 tokens on hash columns, an
  object for the image's side and a kept list that #407 mostly made
  unnecessary. A side agent said so, and the owner: "this has been a huge
  waste of time. i feel like we should have combined 433 and 407 together".
  One lookup wrapped around unchanged code took a press of 365 checkpoints
  from 7.6 s to 0.2 s (2026-11-24).

*Backs 1.2.*

- **A finding goes on the issue that already holds it.** Before an issue is
  drafted, every issue's title and body is searched, and the history's
  "Fixes #N", unpushed commits included. Of the 2026-10-21 stress test's
  eight drafts, three belonged to existing issues (#297, #207, and a case
  #309 listed itself), and #309 had an unpushed "Fixes #309": a comment there
  would land on an issue about to close. The owner had to ask both times.

*Backs 1.6, 1.8.*

- **The backlog is GitHub's open issues, each with a type (`bug`,
  `enhancement` or `code-refactor`) and an area.** `next` marks the work
  planned for the next release, about ten issues mixing bug fixes with
  changes a user sees; `backlog` the shortlist for the weeks after; an open
  issue with neither waits for later. Issues planned together are
  sub-issues of one parent issue. A new issue gets a type and an area, and
  `next` or `backlog` only when the owner places it: until 2026-11-26
  `backlog` went on every issue the owner opened, 92 of 114 open issues
  carried it, and it said nothing. An issue that does not reproduce, or works again with no commit shown to fix it, is
  not closed: it gets a comment - what was tested, on which version, what
  would settle it - and the labels `investigate` and `low-priority`.

*From the agent's notes, brought here on 2026-11-26:*

- **1.4 Issues grouped together still come one at a time.** On 2026-10-08 one plan covered #195 and #196, grouped as "handled together". The owner said a group only means the issues come one after another: each is planned, built and committed on its own. Two go in one plan only when doing them together is clearly faster, and the plan says why.

- **1.5 An issue asked for mid-task is filed at once.** During #434 (2026-11-24) the owner asked for issues mid-task - "two issues while waiting", then "only create issues" - and took each of #437 to #440 as filed, with no plan and no text shown first. The open issues are searched first and only the half that is new is filed, naming the one that holds the rest (#440's Hidden state beside #361's rating). A word with two meanings goes under "To decide" and is asked in the reply (#439's "checkpoint type": base model). The reply gives the link and the reading taken; then the work goes on.

- **1.7 An issue lets someone take it up without redoing the work.** The first drafts of #306 to #313 listed findings and ids only, and the owner sent them back: "issue drafts meant to be short doesnt mean it can loose data" (2026-10-19). Gathering the missing parts changed three findings: Forge's DPM++ 2M fallback, the existing missing-file notice, and a 948-image case behind one odd image. An issue carries what the user sees; why, with the code by file, function and line, ours and Forge's; every case seen, by the shape of its data and the values on each side; how many cases one library has, counted read-only; how to see it, with a made-up example; what a fix touches; what is not yet known or was not tried. No image, model or version from the owner's library by id, name or file (5.4): an earlier note said "image ids as plain numbers", #309 and #331 carry ids, and the owner asked "why image ids are there?" of a 2026-11-02 draft. Before a draft is shown, each section is checked to be there, what was seen is told apart from what was counted or read from code, and the draft is searched for ids.

*From the owner, on this file's plan, 2026-11-26:*

- **1.1 Repo maintenance needs no issue.** Asked to file an issue for moving this loop out of AGENTS.md, the owner: "no issue needed for this, this is repo maintenance" (2026-11-26).

*Learned on #444, 2026-12-03:*

- **1.1 A follow-up goes on its issue.** After #444's 0.92.4, asked to restyle the toolbar's Group by and Filters, the agent searched the issues to file one; the owner: "no issue, this is just a style change isnt it? it can go as comment on one we were working on" (2026-12-03). It became 0.92.5, its plan and its result two comments on #444.

## 2. Write the plan

- **2.1** No code change unless asked. Suggest improvements only when invited. Ask before changing anything, and say what you are about to change.
- **2.2** No change without an approved plan. "Start on #N" asks for a plan, not code; an issue's own "What" is not one.
- **2.3** A plan says where each thing lives and how it is stored; what each change does, function by function, before and after; the alternatives, pros and cons side by side; what is old and what this work makes new; what it costs (a migration, the other WebUI, the live database); how it is tested, each check failing on the old code first; the commits in build order; the version of each.
- **2.4** A plan that adds a setting says what changing it does to work under way: running, paused, queued.
- **2.5** A plan is a doc the owner can comment on - a Claude Doc when the work is in Claude Code, a ChatGPT Page when it is in Codex - and the doc is the plan. Chat gets a short line and the link; a comment is answered in its own thread.
- **2.6** What before where: a part's job in plain words, its code name after or in a closing "Code:" line. A words table when more than a few codebase terms; actions named as the page shows them; a mechanism told as a short story; tests as situations - today, after, new or a guard - with "fails first" and "guard" said once; each part opens with an italic "In short:" line or two, the part in plain words, written in the same write as the part and left out of the Final tab; file:line only where it helps look something up.
- **2.7** The usual headings - Words this plan uses, What and why, the change, what it costs, tests, version and not in this issue, Questions - each kept short. Cut repetition, never data.
- **2.8** A change to how something decides (a flow, a branch, a fallback, a race) gets a diagram of the old logic and the new, drawn in the first draft, never asked about. The Final tab carries it as mermaid.
- **2.9** A plan that adds a window says what it shows, what each row holds, what each control does, and what it shows while it works and after; with a mock-up. Any mock-up of a page change is one the owner can press - the control working, a switch for each open choice - on the stylesheets the WebUI loads.
- **2.10** Every suggestion - an option recommended, an idea for scope, a question's recommendation - gets a for and against table of its own, and how complex the change is, lines of code one measure, not the measure: files and shared modules touched, new state or storage, new moving parts, what else runs through the code, the tests, both WebUIs. A proposal names what a new thing contains and why it exists, before its costs. A cost given as the reason against an option is traced in the code before it goes in the plan; a consequence the user will see, left by that cost, is asked, not stated.
- **2.11** Questions are design decisions, numbered, each with a recommendation, each standing on its own. What only presents the plan - a diagram, a table, a mock-up - and costs minutes is put in the draft, not asked, and the round's line says so.
- **2.12** Dropping something the owner asked for is asked as a removal: named, said to be the owner's ask, keep or drop. Size is shown as cost, never as the reason. A yes to the larger choice is not that answer.
- **2.13** Scope is the owner's: asked about a shared part, show the code shape before changing anything. A behaviour change found inside a refactor becomes its own issue unless the owner folds it in.
- **2.14** A plan stays on its own finding. Anything beyond it, from a reviewer or a side agent, goes to the owner as a question of its own, with its cost, before it enters the plan.
- **2.15** "Unchanged" in a plan means byte for byte.
- **2.16** A plan that moves an existing function's steps into a shared helper names the checks covering each moved path, and adds a guard, run on the old code, for a path none covers. Each moved step is broken against the suites as they stood before the change, not the change's own.
- **2.17** A plan that removes a route, a function or a setting searches the AGENTS.md files and the memory notes for it.
- **2.18** The plan lists its commits, 200 to 400 lines each with tests, in build order: part, files, checks, size, version, what it needs built first. Each is a part that works on its own. Over about 600, the plan says why it cannot be cut further, and the owner decides. A size counts each check with its setup.
- **2.19** A planned check is read against the rules of what it drives before the plan goes out (background: step 5).
- **2.20** A new plan for an issue that already has a plan doc is a new root tab in that doc, after the old root and linked from its byline.
- **2.21** A waived plan doc moves the plan into the chat, written as the doc would hold it. It waives nothing else: choices asked, a fresh review, an explicit yes, a build review against it.
- **2.22** A bug fix's plan proposes a live check on 7880, before and after: the failure seen with the old code, gone with the new. A plan that would skip it asks that as a question, with a recommendation. Downloads or other writes only as the owner names them; a live check can make its own case where the live data has none.
- **2.23** Every suggestion of a new issue - a plan question, a reply, a finding - says how complex folding it in would be, in the first draft. A follow-up that is researched and cheap is offered for folding, with its cost (2.14), rather than filed. A fold is offered by everything it changes - what is shown, what is sent, what is offered - traced through the value it changes, not only the text it was found by; one built wider than offered goes back before building goes on (4.5). A question offering "its own issue, or folded?" gives the fold's cost in the question itself, researched first - what it changes, the files, the lines with their checks, the commit it lands in; only then is its own issue recommended.
- **2.24** Before offering readings of a rule, trace how the value it reads is built, from the code and the data, and have a fresh agent derive the readings from the code, not from yours.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 2.1.*

- **Do not make code changes unless asked.** Suggest improvements only when
  invited to. Ask before changing anything, and say what you are about to
  change.

*Backs 2.2, 2.3, 2.4, 2.11, 4.4, 4.5.*

- **No change without an approved plan. This is a hard rule.** "Start on #N"
  asks for a plan, not for code, and an issue's own "What" is not one. A plan
  is not a list of steps. It says where each thing lives and how it is
  stored; what each change does, function by function, before and after; the
  alternatives, with their pros and cons side by side; what is old and what
  this work makes new; what it costs - a migration, the other WebUI, the live
  database; how it is tested, each check failing on the old code first; the
  commits it lands as, in build order ("Commits, pushes and issues"); and the
  version of each. A plan that adds a setting says what changing it does to work
  already under way - running, paused, queued: #282's added a connections
  setting with no answer, and the owner asked "what if user change either of
  settings during an download or during paused download?" (2026-10-17).
  Each choice goes to the owner as a numbered question with a
  recommendation. Code starts on an explicit yes to that plan, and anything
  found later that changes it goes back as a plan. Answered questions are not
  that yes: the answers go into the doc, in one write, then the owner is
  asked, in one message, to post the doc on its issue and to start
  building. #279 (0.59.3) was built the turn its answers came: "why didnt you
  ask to post before and ask to start building" (2026-10-15). #287's build
  changed a rule mid-way - a paused queue no longer stopped a compact - and
  said so only in the report after building; a side agent flagged it, and the
  owner was asked then (2026-10-16). #187 was implemented
  straight from a survey and undone; its next plan, seven steps, was sent back
  for having no storage, no alternatives and no pros and cons (2026-10-06).

*Backs 2.5, 4.2.*

- **A plan is a Claude Doc, and the doc is the plan.** It is written there
  for the owner to read and comment on. Whenever the owner says they
  responded in it - in any words, "yes to all" included - read the doc and
  every comment thread since the last read before doing anything, and
  compare it with what they said in chat. Other sessions answer comments
  and edit sections. #136's Restart WebUI offer was added to its plan that
  way and approved; 0.54.1 was built from an older read without it, and
  0.54.2 followed (2026-10-08).

*Backs 2.21.*

- **A waived plan doc moves the plan into the chat; it waives nothing
  else.** The owner: "no doc means everything discussed here, thats all it
  meant" (2026-11-13). The plan is written in the conversation as the doc
  would hold it - where, before and after, the alternatives side by side,
  the checks, the version - each choice a numbered question with a
  recommendation. A fresh agent reads it, code starts on an explicit yes,
  and the build is read against it before the commit, as for any plan.
  #398's doc was waived and the fix built in the same turn. Two choices
  were made without asking: "contains" was read as "any ticked level",
  from the code's comments, and the box with nothing ticked was made to
  say "All". A side agent then found that PG alone would show models
  rated up to XXX. A fresh read found a third reading the build had
  missed, and that the rule had changed three times before with no
  decision recorded. The owner had it undone and the findings posted on
  the issue: "this one is very touchy setting to change willy nilly", and
  "waive doc doesnt mean everything has to just done fast as possible".

*Backs 2.6.*

- **A plan doc says what before it says where.** Technical, but not
  overdone: what a part does in plain words first, its code name after - or
  in a closing "Code:" line. More than a few
  terms of the codebase get a "Words this plan uses" table at the top. An
  action is named as the page shows it ("Sync from the dialog, scope
  results"), not by the function it calls; a mechanism is told as a short
  story - what happens, the moment it goes wrong, how likely; tests are
  situations, each new or a guard. `file:line` stays only where it helps
  look something up. The #195 plan, in chat, read as if steps were missing;
  #200's doc, rewritten so, became the rule (2026-10-08). Each part opens
  with an italic "In short:" line or two, the part in plain words; the owner
  reads those first, and the full text where one is not enough. They are
  written in the same write as the part, and left out of the Final tab. A
  separate short tab drifts from the plan, and a margin comment comes loose
  when a round rewrites its part (#408, 2026-11-09).

*Backs 2.9.*

- **A plan that adds a window says what it shows and what each control
  does.** #241's review window was named in passing; the owner: "you
  mentioned review window passing by, never explained how it will look, what
  its going to contain, what user interactions user going to get out of it."
  Its next round added a mock-up, what each row holds, what each control
  does, and what the window shows while it works and after (2026-10-29).

*Backs 2.10.*

- **A suggestion argues both sides, and says how big a change it is.**
  Every suggestion in a doc - an option recommended, an idea for scope, a
  question's recommendation - gets a table of its own: the points for it in
  one column, the points against it in the other. And, wherever it can be
  judged, how complex the change is. Lines of code are one measure, not the
  measure: the files and shared modules it touches, new state or storage (a
  setting, a column, a migration), new moving parts (a thread, a stream, a
  queue), what else runs through the code it changes, the tests it needs,
  both WebUIs. #214's on-site-only plan recommended remembering Civitai's
  answer for five minutes with neither, and the owner had to ask how
  complex it was (2026-10-10).

*Backs 2.12.*

- **A recommendation that drops something the owner asked for is asked as
  a removal.** The question names it, says the owner asked for it, and asks
  keep or drop; a yes to the larger choice is not that answer. Size is shown
  as cost, never as the reason. #232's round 3 recommended filling Civitai
  images "only where shown and sent", which dropped the notice's Fill button
  the owner had chosen in round 2; the removal was said only in the round
  line and in a note on question 2. It was built, and the owner found it
  while testing: "at any point, i knowingly remove the notice" ... "number
  lines is guideline, not deciding factor for features" (2026-11-19).

*Backs 2.13.*

- **Scope is the owner's.** Asked "what would the shared part be, and how
  would it be called?", show the code shape before changing anything; R29 was
  narrowed twice that way, to what is actually shared. A behaviour change
  found inside a refactor becomes its own issue unless the owner folds it in.

*Backs 2.14, 5.9.*

- **A plan stays on its own finding.** Something a reviewer or a side agent
  raises beyond it goes to the owner as a question of its own, with its
  cost, before it enters the plan. S1 (cross-site requests) folded in DNS
  rebinding unasked in round 1; it became rounds 2 to 5 and 2 of its 4
  commits, each round finding a hole after building, and still only "made
  harder" - the owner: "feels like wild goose chase" (2026-11-10). Its
  other side: a case of the same fault found while building is this
  issue's, not a follow-up's. #393's build found two more cases of its
  bug - a Neo X/Y/Z cell naming the selected checkpoint, a Several row on
  it - and the ask proposed an issue for them; the owner: "working on an
  issue means fixing issues, not yeild 10 other issues. if what you are
  saying is related to content of this issue, it can be addressed in this
  issue." They became a plan round and a second commit, 0.80.3
  (2026-11-17).

*Backs 2.15.*

- **"Unchanged" in a plan means byte for byte.** #259's plan kept Classic's
  reads unchanged: the fallback while Single pass is alpha. While building,
  three were moved into helpers Single pass shared; a side agent caught it,
  and the owner had them put back - a fault in shared code would have broken
  the fallback too (2026-10-14).

*Backs 2.16.*

- **A plan that moves an existing function's steps into a shared helper
  names the checks that already cover each path it moves**, and adds a
  guard, run on the old code, for a path none covers. #357's commit 4 moved
  the settings window's Save into `postSettings`, and the owner asked "have
  you validated against existing tests ... are there existing tests which
  covers this logic?". A successful save had five checks and the re-judging
  notice four; a refused one had none. The guard written then found an
  older fault: the "Not saved:" line drawn over at once, since the window's
  first version (2026-11-17). #3's 0.84.6 moved the steps that put a file
  into the VAE / Text Encoder box into a helper its new branch shares, and
  the plan said neither. A side agent flagged it, and the owner: "asking not
  to change how do this, but explain, also make sure existing functionality
  not impacted". Reading the move found the box's input looked up before the
  removals, not after; it was put back, with a guard. Each moved step was
  broken against the suites as they stood before the change, not the
  change's own, whose new guards would mask a break: 3 of 16 breaks passed,
  and guards were added for the two that could matter. Old and new code,
  driven through 240 random Sends in the suite's stand-in, gave the same
  results. Where a person's change came at the same moment, two runs of the
  old code differed from each other as much (2026-11-25).

*Backs 2.17.*

- **A plan that removes something - a route, a function, a setting -
  searches the AGENTS.md files and the memory notes for it too.** #369's
  plan removed `/model-manager/sync/new-files`, which the root's 7880 rule
  called before every live sync; it was found while building, and went back
  as a question (2026-10-30).

*From the agent's notes, brought here on 2026-11-26:*

- **2.5 Chat gets the link; the doc gets the comments.** Every plan goes into the doc, opened for the owner, and the owner's comments are taken there, each answered in its own thread; chat gets a short line and the link. The #195 plan, written in chat, "felt like information was missing in between"; plans have gone into a doc since (2026-10-08).

- **2.7 Plans short, in the usual headings.** #311's plan had nine sections, a long words table and many tables of tables. Starting #326's plan, the owner: "please keep it short. your plans becoming exceedingly long. dont loose data, but stay in point." (2026-10-20). Of the stress test 2 doc, written as four short sections: "i didnt like the format of last doc, i like the format of ones we used before, just try to compress content under each heading." (2026-10-21); it was rewritten in the 2026-10-19 doc's headings. Each section leads with the change, one table per point where possible, a words table only for terms the reader would not know, questions last with a compact for and against each. Every number and case still goes in: repetition and restating are cut, not data.

- **2.8 A change to how something decides is drawn, old and new.** On #323 (2026-10-27), after reading the plan's before and after tables, the owner asked "can you add a digram for old and new way of logic?" The drawing goes in the doc at the top of "What changes", checked with a screenshot. GitHub cannot show it, so the Final tab carries the same as two mermaid flowcharts (labels in double quotes, `<br/>` for line breaks, single quotes inside). On #425 (2026-11-14) "should I draw a timeline?" went in as a plan question; the owner did not understand it (2.11). A race or a timing change counts too: #425's drew refreshes as bars and asks as dots, old against new.

- **2.9 A mock-up the owner can press.** #443's first mock-up was a headless Edge picture of four variants; the owner: "cant you creating interactable artifact?" They then picked from the artifact's switches, and asked for the next choice there too. Its stylesheets are the ones a running WebUI serves (7870's) - its `assets/index-*.css` from the page's links, `/theme.css`, the WebUI's and every extension's `style.css`, fetched with Windows' `curl.exe` - beside the working tree's `style.css`, published with the page. The kit is `tests/work/i443/build_artifact.py`. Links in the viewer are plain `<a target=_blank>`: `window.open` is blocked there, and the viewer resizes its frame, so a menu that closes on resize is kept open in the mock.

- **2.10 A proposal says what a new thing is, before its costs.** On #231 (2026-10-11) the owner had to ask "temp table of what?" of a proposed per-request table, and of the group ids in a plan, "what does this mean? i need context on group id and what it does for this issue". The for-and-against tables themselves came from #214 (2026-10-10, the bullet above), after "how complex is this implementation?".

- **2.11 Questions are design decisions.** On #425 (2026-11-14) question 4 asked "A drawn timeline of the race, old against new, at the top of What and why?", recommending no. The owner: "i dont understand this", then "are you talking about adding picture to the document/issue?", and then: "this section of the document meant to answer design decisions, i am not saying questions like this shouldnt be asked, but i wonder if you could have just added the image less amount of time than i trying to figure out what it was about." Drawing it took a few calls. Before a question goes into a plan, ask whether it changes what is built or how; if not, and it costs minutes, it is done in the draft and the round's line says so. A question that stays stands on its own: what is asked about, and where it would go.

- **2.18 A size counts each check with its setup.** #390's commit 1 (2026-11-12) was planned at about 550 lines and came to about 940 - 409 lines of code, 526 of tests - as each held-file situation needed its own setup.

- **2.20 A new plan is a new root tab.** On #240 (2026-10-13) a "new plan" - a "brand new plan doc" - was made as a new doc; the owner stopped it: "i didnt mean brand new doc, i mean new root tab for new plan". The new root tab goes after the old root and is linked from the old root's byline.

- **2.22, 5.15 A bug fix is seen broken, then fixed, on a real install.** On #266 (2026-10-14) the plan recommended suites only, as a live Send writes. The owner answered in the plan doc with an image and a version to use (left out here, 5.4): "you can download it, test it before and after. its broken now. verify its broken in 7880 and verify fix after". It was done through the Civitai Browser's own Download; the old code threw, the new disabled Send. A suite proves the code path; the owner wants the real failure seen gone. Downloads and other writes are made only as the owner names them. On #389 (2026-11-11), asked for the last commit (0.78.5) with its planned live check still to run, the owner: "test it first". On #391 (2026-11-18) the plan stated "No live WebUI check" as a fact in its Checks, not among the questions, so the owner's answers never covered it; a side agent flagged it, and the owner chose one before commit 2. A live check can make its own case where the live data has none: a WebUI pointed at a copied backup, a failure put in by a temporary hook.

- **2.23 A suggested issue says how complex folding it in would be.** On #388 (2026-11-11) four out-of-scope findings were recommended as issues of their own; the owner asked "how complex to fold?" of each, and of one: "but that means one more issue in queue, if its simple to do now, and you have done the research already, we should do it". All four were folded ("fold it"); a fold that grows a commit past about 600 lines is a commit of its own (#388's 0.77.12). On #409 (2026-11-19): "how complex it is to fold?" and "whats the correct name? how complex to fold?", both folded, and "no issue needed for default values. if user ask for it, we add it." On #3 (2026-11-25): "how complex it is to fold. in the future, when you suggest new issue, always say how complex it is to fold." Each item's fold cost - lines, files, tests, where it lands - stands beside it, researched before "its own issue" is recommended. Nothing enters a plan without asking (2.14). On #453 (2026-11-27) a fold's size went to the owner as "at a rough guess about 30 to 40 lines of code plus checks; I haven't planned it yet"; the owner: "how complex is this change?" Read, it was about 15 to 25 lines over four files; built, after a plan review, 45 lines of code and 204 with its checks. A guess said to be one is still not the researched cost.

- **2.24 Readings of a rule are traced from its value.** On #398 (2026-11-13) two readings of the NSFW filter's unticked mode were offered, both reading the card's level as a set. It is the largest of three numbers, its lower levels partly lost. A third reading (its highest level) and the rule's three earlier changes were found only after the owner: "now am i am not so trusting your judgement here, research again, double check your logic, use side agents if needed". A fresh agent, given the code and not the readings, found the same third reading and the history. Each input of the value is traced, its real shapes counted read-only, and every reading listed with what it does to concrete values; then the code, not the readings, goes to a fresh agent before the choice goes to the owner.

*From the owner, on this file's plan, 2026-11-26:*

- **2.5 A plan doc in Claude Code and in Codex.** Of "A plan is a Claude Doc", the owner, on this file's own plan: "specify, Claude Doc for Claude, ChatGPT Pages for Codex", and of its other rules: "make this stick throughout the doc" (2026-11-26). #439's 0.83.0 was planned and built in Codex, its plan in ChatGPT Pages (2026-11-24).

*Learned on #455, 2026-11-30:*

- **2.23 A fold offered as a notice fix changed what Send pastes.** #455's build review found a pick of a checkpoint gallery's own file in the Resources dialog told as another model's. Its fold was offered as "about 2 to 3 lines in `send.py`, plus one server check of about 20 lines"; the owner: "1 y 2 fold". Built, it made that pick the image's own in place of `pick_kind`'s answer, which three things read: the notice, what the paste keeps (Hires fix's checkpoint, the refiner, the VAE and text encoders) and the usual settings offered - 7 files, +70 −12. A side agent said so once it was staged, and the owner kept it. The live check then showed the old notice for that pick was "another file of the version", true for that image: the fold silences it, and the true "another version" and "another model" too. Asked whether to narrow it to images naming no checkpoint, the owner: "keep".

*Learned on #438, 2026-12-01:*

- **2.10 A cost not traced hid a choice.** #438's plan kept the new ▶ on a gallery card while its video played, a ▶ that then reads as paused, because "taking ours away would need a play and a pause listener on every card". One capture listener on the document does it, as `media.mjs` already takes every image's `load` and `error`. The choice was stated in the plan's text, never asked; a side agent's note raised it before the commit, and the one listener was built (the card's mark was dropped after, item below).

- **2.9 A choice about another place, shown nowhere.** #438's round-1 mock-up had tiles only; question 4 asked whether the Model Manager's and the Civitai Browser's gallery cards should carry the mark too, and its Against said "a third ▶ beside the browser's own". The owner answered "add mark"; the card section came into the mock-up in round 2, after the answer. Built, on 7880: "on mm, it shows 2 play icons, i guess one we added and one from player itself. that issue is not there for ci". The card's mark was dropped before the commit.

*Learned on #460, 2026-12-02:*

- **2.23 A fold asked about with no cost.** #460's round 3, question 5, asked of an older sync fault - a file whose version Civitai no longer lists, moved onto the model's first listed version since 72406a6 - "Its own issue (recommended), or folded?", with no cost. The owner, in the doc: "how expensive to fold. (new rule, i mentioned this before, saying again, when you ask me to make a new issue, tell me cost of fold, research first, ask then)". Researched, it was folded, and built as 0.91.7: 6 files, +398 −11, 23 checks.

*Learned on #444, 2026-12-03:*

- **2.9 A mock-up publishes only what can be read.** The kit's stylesheets come with the WebUI's fonts (`webui-assets`, 14 `.woff2`) and five other extensions' `style.css`. A file published must first be read whole, and a font cannot be: the mock-up of 0.92.5's buttons went out with Gradio's, the theme's and the WebUI's stylesheets and the extension's own, read first, and a note that the text is in the system's font, so where a long label is cut can differ by a few letters.

## 3. Plan review

- **3.1** Every plan round is read by a fresh agent before it goes to the owner: handed the doc, pointed at the code and the AGENTS.md files, never the conversation or the author's conclusions. It looks for what the plan assumes without saying.
- **3.2** Two or more when one would take over about 7 minutes (A.1), asked first with the cost (A.2). Each gets the doc exported to one file, the files and functions to read, about 30 tool calls, a numbered list for its report, and the contract between the halves.
- **3.3** What it finds is surveyed and dealt with in the round's one write; the message to the owner names it, and the agent's cost.
- **3.4** A reviewer's fix is read for what it newly allows before it enters the plan. Before code that cleans up, look for not making the thing. When fixes start stacking on fixes, step back and look for the simpler model that removes the need for them.
- **3.5** A design question that comes up while building, its facts not yet run or read whole, gets one research agent first, then one round.
- **3.6** A condition a reviewer puts on a fix ("this still needs X") goes into the plan with the fix, or the plan says why not and the owner is told.
- **3.7** One review a round, as 7.6 says for a commit: its fixes go to the owner, not back to a reviewer.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 3.1, 3.2, 3.3.*

- **A plan round is read by a fresh agent before it goes to the owner.**
  One agent, or two or more by "A sub-task goes to two agents or more where
  that is faster" below, handed the doc and pointed at the code and the AGENTS.md files -
  never the conversation, nor the plan's author's conclusions - looks for
  what the plan assumes without saying. What it finds is surveyed, and
  dealt with in the round's one write; the message to the owner names it,
  and the agent's cost. Side agents caught faults only after building:
  #259's "unchanged" reads moved into shared helpers, v37's check written
  as a subset, #269's planned check replaced (2026-11-02, after
  google/elephant-goldfish-model's "goldfish" reviewers; the plugin, which
  writes plans to local markdown, was not installed). One agent reading the
  whole plan, every AGENTS.md and the code took 160-235 k tokens, and the
  owner: "current speed is way too slow" (2026-11-07). Split, each is handed
  the doc exported to one file, the files and functions to read, about 30
  tool calls, a numbered list for its report, and the contract between the
  halves - a route's input and answer - so the seam is read from both sides:
  #406's two took 4 min 20 s and 5 min 53 s (144,551 and 174,344 tokens),
  12 findings each.

*Backs 3.4.*

- **A reviewer's fix is read for what it newly allows before it enters the
  plan.** #388's first plan review asked that the details panel take the
  grid's fresh copy of the open model after each reload, so a pin pressed
  on the card and in the panel would agree. It entered the plan, and with it
  an open count against the race that swap made. While building, a fresh
  card turned out to name the model's newest version: after a v2 arrived
  from a sync, Delete would have deleted v2 under a panel showing v1 - the
  fault #388 fixes. The owner: "i feel like we are adding patches on
  paches. how come we simply dont remember currently open model, version
  and file ids". The panel now keeps the copy it opened, and both mechanisms
  went (2026-11-11).
  And on #436 a build review asked that a refused download leave no empty
  folder behind. The fix removed folders it had made; about 40 lines that
  ran at the end of every download, it would have deleted a folder link
  whose drive was away (`model_manager/AGENTS.md`, "The environment"). It
  was replaced by making the folder later, at the first byte written:
  nothing is removed. Before code that cleans up, look for not making the
  thing (2026-11-24).

*From the agent's notes, brought here on 2026-11-26:*

- **3.5 Research before a round on unchecked facts.** On #232's commit 4 (2026-11-19) three rounds of questions rested on claims read from notice texts and partial reads; one was false (Send's notice said "the current choice is kept", and the code empties that slot). The owner: "loooks like we are going around and around. do better research first and then lets discuss. use an agent". One research agent then gave the fact base (312 k tokens, 12 min, probes run), and the round built on it was answered "ar all". The agent gets the questions, not the conclusions so far, and its report is saved (A.4).

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **3.4, 3.6 From agent-review.nvim.** Its AGENTS.md (2026-11-25) holds two rules this file's plan review took: "When fixes start stacking on fixes, step back and look for the simpler model that removes the need for them", the lesson #388 learned here ("patches on paches", above); and "A condition the reviewer puts on a fix ('this still needs X') goes into the plan with it, or the plan says why not and the owner is told."

## 4. The owner's round

- **4.1** A proposal needs an explicit yes. Moving on to something else is not one.
- **4.2** When the owner says they responded, in any words - "yes to all", or "comment" alone - read the doc since your last read and every comment thread before doing anything, and compare it with what they said in chat. A revision that jumped past your own writes means someone wrote - the owner or another session - and is read before going on (background: step 2).
- **4.3** The doc is edited in place - not struck, boxed or put in a tab; a round's edits go in one write, after the owner's last read. A line under the byline names each round and what prompted it. A round that changes a decision rewords every stale question and draft line in the same write. The plan ends with its questions, numbered, each with its recommendation and, once given, its answer beside it.
- **4.4** Answered questions are not a yes to build. The answers go into the doc in one write, the Final tab is written, then one message asks to post it and to start building (background: step 2).
- **4.5** Anything found later that changes the plan goes back as a plan. A rule changed while building goes to the owner when it is found, before building goes on; with the owner away (5.12), it is listed at the end as a question (background: step 2).
- **4.6** "A" or "Y" on a question with no lettered options, or "AR" on any, means its recommendation; on a question with lettered options a letter means that option; "ar all" answers every open question, the chat's included, as recommended. Say the reading in one line and go on.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 4.1.*

- **A proposal needs an explicit yes.** "Go ahead?" answered by moving on to
  something else is not one; an implementation started on that was undone.

*Backs 4.3.*

- **A plan doc is edited in place; each round of changes is one write.**
  The doc always holds the plan as it stands. What a round changes is
  changed where it stands - not struck, boxed or put in a tab - and the
  doc's Version history (its name menu) keeps every round and what it
  removed. A round's edits go in one update, made after the owner's last
  read: writes made back to back in one sitting showed as one item in the
  history, and one made after the owner's read as its own (#262,
  2026-10-27). A line under the byline names each round and what prompted
  it. Three other ways failed: highlights tagged by round, "still hard to
  understand and catch quickly" (#214, 2026-10-11); a tab per round, away
  from the words it changes; coloured boxes in the doc, tables to resize,
  and changes in a row each a box of their own (#262, 2026-10-26). The plan
  always ends with its questions, numbered, each with its recommendation
  and, once given, its answer beside it, so every open decision is in one
  place. A round that changes a decision rewords, in the same write, every
  question and draft line it makes stale: #214 part 6's R4 replaced watched
  folders with a Sync button, and left "watched folders" in two questions
  and "Add a folder" in the draft's steps until the owner asked.

*From the agent's notes, brought here on 2026-11-26:*

- **4.2 The owner answers in the doc, sometimes without a word in chat.** Any words count: "yes to all", "approved", "start implementing", or anything like it about a doc. #136's lost row, found on 7880 (2026-10-08), is told under 2.5. On 2026-10-14 the owner answered all six of #259 Plan 2's questions inline with "Y" and said nothing in chat; it showed only as a write's revision jumping from 16 to 34. On #425 (2026-11-14) "comment" and "responser" each meant "I answered in the doc's comment threads". The doc is read since the last revision (a Claude Doc's `read` with `sinceRev`), what changed is listed, anything the chat and the doc disagree on is flagged, and the build follows the doc.

- **4.4 Answers, then the Final tab, then one ask.** On #279 (2026-10-15) the answered questions were taken as the go-ahead, 0.59.3 built at once, and posting asked only at the commit. The owner: "why didnt you ask to post before and ask to start building". For #223 the same day the order had been right: "draft comment doc first", then "start building?" answered yes. On #355 (2026-10-27) the comment's text went to a scratch file; the owner: "lets always write final doc in new tab. as we did before." The Final tab holds what is posted, not a round.

- **4.6 How a short answer reads.** On #217 (2026-10-16) the owner wrote "A" on question 4, which had no lettered options; asked which option it meant: "huh? i've responded to all questions". "AR" means as recommended, and on a question with lettered options a letter means that option (#365, 2026-10-29). "ar all" answers every open question as recommended (#427, 2026-11-21). "responded in doc, ar to all" covered the questions asked in chat in the same message too (#439, 2026-11-24); to "should I restart it, or will you?" the owner wrote "u", read as the agent, said so, and done.

## 5. Post, then build

- **5.1** An approved plan goes on its issue as a comment: the doc as it stands, every answer applied, in markdown with its headings, tables and code kept. Its text is written first in a tab of the doc named Final - the questions as a Decided list, no rounds line, no ports - read there, and posted only on the owner's yes. A second comment gets a tab too; a round of changes is never a tab.
- **5.2** The Final tab's export is cleaned: the byline's name goes, its date stays; "Recommended" becomes "Chosen"; a line pointing at a question goes. Nothing the owner said goes in - no answers, no quotes of comments or chat. The text is taken from the doc's export, not retyped; a list item that starts with `#N` comes out of it as `\#N`, which GitHub shows as plain text with no link, and the backslash is taken out. The ask says it was checked for personal information. An open question is resolved into the plan as a decision; one whose answer would change the text goes back to the owner.
- **5.3** No code before the comment is up. A yes to build is no leave to skip the post: unanswered, it is asked again.
- **5.4** Public text - an issue, a comment, a commit message, a changelog line, test data - holds no personal information, and nothing of the owner's library by id, name or file, and no prompt. A count is fine; an example is made up; a measurement of Civitai names no model. An edit is no removal: GitHub shows an issue's edits. A path starts inside a WebUI's folder, the WebUI named in words; never a drive, an install folder, a home or a user folder. A fixture's sources have neutral names.
- **5.5** Issues it depends on are created first and named at its top; follow-ups go under "Not in this issue". Two issues in one plan get one comment, on the first.
- **5.6** Posted with `gh.exe issue comment <N> --repo therestlesscat/sd-webui-forge-model-manager --body-file <file>`. A doc tab posted as an issue is renamed "#N title". The posting account is confirmed as therestlesscat first.
- **5.7** One commit at a time: built, `--all` run, its checks proven on the code before it, and committed on the owner's yes before the next is started.
- **5.8** An approved check is never weakened or replaced in code; it changes only by going back with a question.
- **5.9** A case of the same fault found while building is this issue's: a plan round and a commit, not a follow-up issue. A problem found along the way is said to be new (this work's, with its commit) or older, dated by the commit whose diff made the behaviour, read - not by when a line first appears (`git log -S`): this work's is fixed here; an older one becomes its own issue unless the owner folds it in, or the fix removes it anyway.
- **5.10** A round found while building - a review's fixes, a redesign - is planned as commits too.
- **5.11** A change to the plan found while building goes in a second comment saying what changed, never an edit of the first. A second comment for build details is offered, not assumed.
- **5.12** Told "I'm away, proceed": build, review and live-check on the ports named; a commit waits for the owner's review (step 8), so the work stops at the first prepared commit. Posting, filing and pushing wait. Every departure from the plan is listed at the end as a numbered question, never among the fixes.
- **5.13** Asked whether the found issues are finished, answer about the plan's agreed items first; a new finding comes after, as a question of its own.
- **5.14** A live check the plan names runs before the owner's review (step 8); Playwright is asked each time (`AGENTS.md`).
- **5.15** Each case a live check's report lists as not covered is run, said why it cannot be, or asked about, in the same report. A planned live check runs before the last commit is asked for.
- **5.16** Public comments stay factual - what was done, where it is - with no thanks and no pleasantries.
- **5.17** Steps for the owner's own check are numbered: the setup as commands to paste, or named as the agent's where it runs them, one action a step with what it shows, the models and files by name, then the teardown. A step that needs a workaround says why, and whether the owner chose it; the steps say when the state the check needs is gone. What a step on the owner's own data will show is read first, read-only, from that case's data - every hash kind each file matches, and which model each matched version belongs to; a step whose outcome was not read says so.
- **5.18** A plan posted on its issue says its checks as planned, never as done; a second comment reports a check once it has run.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 1.1, 5.1, 5.4, 5.5, 5.11.*

- **An approved plan goes on its issue.** Once a plan is approved to be
  built, it is posted as a comment on the related GitHub issue, so the
  issue keeps the record of what was decided. It is the doc as it stands,
  every answer applied - in markdown, its headings, tables and code kept,
  never flattened to plain text. Issues it depends on are created first and
  named at its top; follow-ups go under "Not in this issue" (#233, with
  #231 before it and #232 after, 2026-10-11). The repository is public:
  the comment holds no personal information - no one's name, email,
  account or user name - and a path in it starts inside a WebUI's folder
  (`models\ESRGAN`), the WebUI named in words ("Neo's own"), never a drive
  or the folder a WebUI is installed in. It is posted only once the owner
  has seen its text and said yes. Its text is written first into a tab of
  the plan doc of its own, named Final - the questions as a Decided list,
  no rounds line, no ports - and read there before posting; a second
  comment gets a tab too. On #355 it went to a scratch file, and the
  owner: "lets always write final doc in new tab. as we did before."
  (2026-10-27). A round of changes is still never a tab. A change to the
  plan found while building goes in a second comment, saying what
  changed - never an edit of the first (#179). Two issues folded into one plan get one comment, on
  the first: #197's for #198, #105's for #107. Work with no issue - a fix a
  check turned up - gets one before its plan is posted: 0.58.3's build began
  before #246 existed, and the owner asked "where's issue and plan in it?"
  (2026-10-12).

*Backs 5.4, 6.12.*

- **Public text holds nothing of the owner's library.** An issue, a
  comment, a commit message, a changelog line: no model, version or image
  from it by id, name or file, and no prompt. A count is fine ("one
  library's 1,095 models"); an example is made up. A measurement of
  Civitai's API names no model either, the library's or not: the counts
  carry it. An issue on Civitai's `nsfw` parameter listed three of the
  library's LoRAs by id, one by name, as ones Civitai marks `minor`. The
  owner deleted it and it was written again without them. An edit is no
  removal: GitHub shows an issue's edits to anyone (2026-10-14). Test data is
  public text too: #441's headers file was staged with links to published
  LoRAs whose titles are explicit, seen and kept until a side agent said so.
  A fixture's sources have neutral names.

*Backs 2.18, 5.7, 5.10, 6.4, 6.5.*

- **A change lands as commits of 200 to 400 lines, tests included, each a
  part that works on its own.** The plan lists them in build order - each
  part, its files, its checks, its rough size and its version - and what a
  part needs built first (a route before the page that reads it). Each is
  built, `--all` run and its checks proven on the code before it, and
  committed on the owner's yes before the next is started. A part over about
  600 lines says in the plan why it cannot be cut further, and the owner
  decides. A commit's size is read from the staged diff when it is asked
  for, not from the plan: #357's commit 4 was planned at 250 to 350 lines
  and was 650 (+611 −39) at the ask - the build review's fixes, a notice
  for a failed save and an older fault folded in, each with its checks, 372
  of the lines - and the ask did not say so; noticed after the commit, the
  owner accepted it. Over about 600, the ask says so and why, for the owner
  to decide. A change that moves or renames without changing what anything
  does is a commit of its own. A round found while building - a review's
  fixes, a redesign - is planned as commits too. #377 (0.74.0) was built as
  one: its first round alone was over 2,000 lines, then a redesign, a
  review's fixes and a live check's were staged on top, and nothing kept the
  code between them, so it could not be split after - one commit of 61
  files, +3,535 -791 (2026-11-03). The size follows Google's guidance on
  small changes ("100 lines is usually a reasonable size … 1000 lines is
  usually too large"), widened for this project's checks: 1,482 of those
  3,535 lines.

*Backs 2.19, 5.8.*

- **An approved check is never weakened in code.** v37's plan said the
  files each image used must come out of the migration the same set as
  `generation_files`; it was written as a subset - every old row found,
  extra ones let through - without asking, and a side agent caught it. It was
  put back to equality on the owner's yes. A check in an approved plan is
  changed only by going back with a question, like any other part of it.
  Nor replaced: #269's plan named a check the page cannot run - a tab
  switched off and on in one page, which comes back only in a new page
  (`javascript/AGENTS.md`) - and another was built in its place without
  asking; a side agent flagged it, and the owner approved it after
  (2026-10-28). A planned check is read against the rules of what it drives
  before the plan goes out.

*From the agent's notes, brought here on 2026-11-26:*

- **5.2, 5.3, 5.6, 5.11 The plan on its issue.** The owner asked for it on 2026-10-08: the plan's record belongs with the issue, and the repository is public. The comment is the doc as the owner saw it, in markdown, never flattened to plain text, taken from the doc itself, not retyped. Only the final plan: nothing the owner said goes in - no answers ("Yes"), no quotes of comments or chat, no "you asked" or "your answer"; an open question is resolved into the plan as a decision, and one whose answer would change the text goes back to the owner. No person's name, email, account or user name, home or user-folder path. A path is one inside a WebUI's folder, from that folder down (`models\ESRGAN`), the WebUI named in words ("Neo's own `models\ESRGAN`", "the original Forge's `models\Lora`"); never a drive, an install folder or anything above the WebUI (the owner, 2026-10-08, on #195's comment). The export's chips come out as text: the byline's mention becomes the owner's name - dropped, the date kept; "Recommended" becomes "Chosen", "(recommended)" "(chosen)"; the closing questions become a list of decisions; a line pointing at a question ("Question 3 asks about this") goes (#105, 2026-10-09). A change found while building goes in a second comment, never an edit of the first (#179: "post another comment with changes"). Two issues in one plan get one comment, on the first (#197 for #198, #105 for #107). The text is shown, said to be checked for personal information, and posted only on an explicit yes, every time, with `gh.exe issue comment <N> --repo therestlesscat/sd-webui-forge-model-manager --body-file <file>`, therestlesscat confirmed as the active account. On #248 (2026-10-13) the owner said "1 y" to building while posting was a separate question 2, unanswered; the build started, and the plan went up only after the commit. The owner: "final plan meant be posted before u start work. how did you miss that". The post's yes is asked in the same message as the build's; unanswered, it is asked again, and no code starts before the comment is up. On #363 (2026-11-01) build details that kept an old control's behaviour were offered as a second comment; the owner: "no need".

- **5.2 An issue number escaped by the export.** #451's build report (2026-11-26): the export wrote `- \#402` and `- \#452`; GitHub would have shown them as text, with no link. The backslashes were removed before posting.

- **5.6 A posted tab is named for its issue.** Right after #433 to #435 were filed from the 7870 performance doc's tabs (2026-11-22), the owner: "can you prefix tab names with issue id?" In the same turn as posting, each tab's name is set to start with its number: "#433 Select all and Queue for N", in place of "Issue: ...".

- **5.9 Say whether a problem is new or older.** On 2026-10-06 the owner asked "is that the behavior before too" of queued downloads forgotten by a restart: they dated from 7a01e81 (0.43.0), not the work in hand, and became #187. The history is checked (`git log -S`, `git diff <tag> HEAD -- <file>`) and what it showed is said. On #229 (2026-10-16) the sync's bar sat at 100% while the new lookups ran; asked whether to fix it there or file it: "this problem came with this work right, if so, fold it"; the older phases with the same gap became #286. On #299 (2026-10-18) the canvas fix also fixed Forge's own Send to img2img, broken since 0.56.0: "if we are addressing the bug, no need to open an another issue"; the changelog and the issue comment say the older bug is fixed.

- **5.12 What "I'm away, proceed" covers.** On #408 (2026-11-09): "here on now, i am afk, you can proceed with all changes needed for this issue. you are allowed to use 7860 7870 7880 for testing. only stop to ask if its absolutely needed". It covered building the approved plan's commits, each with its build review; local commits and tags; and live checks on the named ports, the live database still read-only. Posting on GitHub, filing issues and pushing waited. Two review fixes that changed reading rules the plan stated were reported among the fixes; a side agent flagged them, and the owner then said yes to both. On #415 (2026-11-11): "after this, proceed to next commit. i'm afk. dont restart 7870"; the commit under review was made, the next built, reviewed and staged, and stopped before committing, as it carried 0.78.1's README and release-note text; no browser check ran until the owner asked ("run the 7880 live check"). Since the localpr review (2026-11-13), a commit waits for it, away or not (the owner, 2026-11-26).

- **5.13 A status question is about the plan.** On #396 (2026-11-18), asked "have we finished other issues found too?", the answer was a table of everything found, a new ControlNet case and two questions. The owner: "i dont know about controlnet issue, im asking about what we discussed in plan which we'll fix now. there was one thing which needed to repro after fixing 396, is that fixed?" They meant the copy-name fault whose repro had to wait for the `.name` fix.

- **5.15 A gap a live check lists is covered or asked about.** On #241 (2026-10-29) three gaps were listed after the 7880 check; the owner: "test 1 and 3 not covered". Batch count 3 was then pressed on 7880, and the original Forge tested on a fresh database. A gap listed and left reads as done; the owner checks the list.

- **5.16 Public comments stay factual.** The draft summary for #214 opened "Thanks for the kind words, and for these suggestions."; the owner: "remove 'Thanks for the kind words, and for these suggestions.', change reset accordingly" (2026-10-11).

- **5.17 Test steps the owner can run.** On #418 (2026-11-12), asked "what should i check in 7880", the agent described its own procedure and setup in prose; the owner opened the model with the drive already put back, saw no line ("what line"), then: "what are you saying?? give me clear instructions to test it, and what lora??". The numbered steps with commands that followed were what they could use. On #232 (2026-11-19) a step that said "tick Show unusable prompts" gave no reason, and the dropped Fill notice surfaced only through the owner's question.

*Learned on #315, 2026-11-30:*

- **5.9 A behaviour is dated by its diff.** #315's commit 4 (2026-11-30): its plan reviewer dated the false "Could not send generated image" error on a checkpoint stop to 0.58.1 at the latest; it was moved to 0.40.0 from `git log -S` on the error line, which came in with the Generations tab (6ff8909), when a missing checkpoint was only a notice and the send went on. The build review read f57ab90's diff, which adds the stop, and the posted plan needed a correction comment.

*Learned on #437, 2026-11-30:*

- **5.8 A planned check built as another.** Commit 2's (0.89.1) plan checked a card under Only with Show pressed while the page streams; the check built pressed Show after the stream had ended. The build review's break - each card marked by the switch as it arrived, not by the search's part - passed it, as did one marking the cards of a `version:` lookup or a draw, whose guard's fixture had no paid version to mark. Rebuilt as planned - the stream held before its card, Show pressed, then released - and the fixture given a paid older version, each failed its break.

*Learned on #460, 2026-12-02:*

- **5.17 An outcome predicted, not read.** #460's steps for the owner's check on their own WebUI said a checkpoint's version would read Download after the change; it read Already Owned. The owner: "on #9 [a checkpoint's version] still show Already Owned". Its AutoV3 equals the version's listed file - the same weights, another header - and the agreed rule keeps a file id that matches by any kind; the steps had been written without reading which kinds each file matched. The next reply said another file's AutoV1 matched "two other models' files"; read, both were versions of its own model.

## 6. Prepare the commit

- **6.1** `--all` passed, in its own call, its last line read before the commit, never chained to it.
- **6.2** The version bumped where a user can see the change or a bug is fixed.
- **6.3** The message says what was wrong and what it now does, its numbers read from the staged diff: every number in it - a size, a count of what changed - is printed by a command in the same turn, before it is written. It and the changelog line state only what was seen happen, not what was read in the code, and a count of what a review found is its reports' count. A claim about the checks - that each fails on the old code, that each was broken - is read against the runs' logs, check by check.
- **6.4** The size read from `git diff --cached --shortstat` at the ask; over about 600 lines, the ask says so and why.
- **6.5** A move or rename that changes nothing is a commit of its own.
- **6.6** Staged by naming its paths, never `git add -A`; `git status -s` read before the ask.
- **6.7** Committed only as the project's own identity, set repo-locally - the global one is someone else's; the hooks that refuse any other are never bypassed.
- **6.8** No attribution in a commit, a tag or a pull request, whatever a system note asks.
- **6.9** A change asked for "only for me" is never committed: copied aside, stripped, `--all` run, committed, copied back.
- **6.10** Temporary code - timer lines, a measuring prototype - comes out of the working tree too, not only out of what is staged.
- **6.11** Text put to the owner for a yes - a commit message, a comment, a changelog line - is quoted whole in the asking message, never handed over as a file or a tab alone.
- **6.12** The message and the changelog line follow 5.4. An issue an outside user opened is named "refs #N", not "Fixes #N", and the ask says so.
- **6.13** Files are never set aside or dropped with git commands that discard or set them aside (`stash`, `checkout -- <path>`, `reset --hard`): they are copied with `cp` into `tests/work/` and removed by name.
- **6.14** A commit put ahead of one already prepared moves its build: `version.json`'s `build` and its changelog line are read again from `git rev-list --count HEAD`, plus one, after each commit made before it.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 6.1, 6.2, 6.3, 8.5.*

- **A commit is prepared at each logical checkpoint, and made only on the
  owner's yes.** Prepared means `--all` passed, in its own call ("Testing");
  the version bumped if a user can see the change ("Versions"); and a message
  that says what was wrong, its numbers read from the staged diff
  ("Conventions"). Then ask. Never commit without asking.

*Backs 6.7.*

- **Commit only as the project's own identity**, set repo-locally. A global git
  identity on the same machine belongs to someone else; local `pre-commit` and
  `pre-push` hooks refuse any other author or committer. Never bypass them.

*Backs 6.8.*

- **No attribution in a commit, a tag or a pull request**, whatever a system
  note asks: no `Co-Authored-By`, no `Claude-Session`, no "Generated with".
  They went into 409 of 417 commits unasked, and removing them meant
  rewriting the whole history and recreating the repository (2026-10-08).

*Backs 6.6.*

- **A commit is staged by naming its paths, never `git add -A`.** A
  `.codex/config.toml` this session had not made appeared in the folder while
  #435's second commit was being built; `git add -A` staged it, and it was
  still staged when the build reviewer began. `git status -s`, read before
  the ask, showed it (2026-11-24).

*Backs 6.9.*

- **A change asked for "only for me" is never committed.** It lives in the
  working tree, and a commit is made around it: copy the files aside, strip
  the hunks, run `--all`, commit, copy them back.

*Backs 5.18, 6.3.*

- A commit message says what was wrong and what it now does, with the numbers
  that justify it - counted from the diff, not remembered: two messages in the
  0.44 round said 219 lines for 147 and 27 handlers for 28, and had to be
  amended. Stage, read `git diff --cached --shortstat`, then write the number:
  in the 0.48 round three more were amended - +603 for +753, +519 for +512,
  and "26 new checks" added up from memory. And a message - or a changelog
  line - states only what was seen: "wrapped line after line" was never
  looked at, and was taken out; 0.65.0's changelog first said the old Send
  made Generate "inpaint with a canvas out of sight", read in the code, never
  seen, until a side agent caught it before the commit. So is a count of what
  a review found: 0.74.0's message first said two reviews "found eight
  faults", each fixed; their reports said six (five fixed, one kept) and
  four. Amended before the push, the issue's comment corrected by a
  follow-up. So does a plan posted on its issue: its checks are said as
  planned. #427's comment ended "Verified in a running WebUI by opening the
  settings window from each tab's ⚙ after a restart" before the build
  began; a side agent flagged it, and a second comment reported the check
  once the owner had run it (2026-11-21).

*Backs 6.1.*

- **Read the run's result before committing.** A commit chained after the
  run with `;` went in over "1 failed", and which suite could not be
  recovered. The runner now names failing suites in its last line and keeps
  their output in `tests/work/last_failures.log`.

*From the agent's notes, brought here on 2026-11-26:*

- **6.10 Temporary code leaves the working tree.** Answering the 0.67.0 commit question (#302, 2026-10-20), the owner: "y to all, cleanup temp code before commit". Step 3 had been staged clean with its `# TIMER #302` lines put back in the working tree for later measuring. Before the ask, a search for the marker returns nothing and `git diff` shows no unstaged change left; a later measurement puts its own temporary code in and takes it out after.

- **6.11 Text for a yes is shown whole.** On #323 (2026-10-27) a commit was asked for with its message in a temporary file, and comments "in their tabs"; the owner: "show me these commit message or comments inline, dont give me a file". The text still goes to a file or a Final tab where the loop needs it; the asking message quotes it whole - a code block for a commit message, a quote for a comment.

- **6.12 An outside user's issue is named with "refs".** The commit for #241 and #364 said "Fixes #241, fixes #364"; the owner: "dont use fixes #364, ref instead" (2026-10-29). #364 is an outside user's report. Why was not said; likely so the issue stays open until its reply is posted after the release, rather than closing when `main` gets the commit.

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **6.13 From agent-review.nvim.** There, one `git stash`, run to drop a test file, held the whole staged group, which came back identical only by luck. Here, `git stash push -- <paths>` once wrote conflict markers into 3 files (`BACKGROUND.md`, env.8). The rule names the commands that discard or set files aside, not every `reset`: rewording unpushed commits ends with `git reset --keep <new tip>`, which refuses when the working tree would be overwritten (a side agent's note, 2026-11-26). Files are set aside with `cp` into `tests/work/`.

*Learned on the AGENTS.md split, 2026-11-26:*

- **6.3 Every number printed first.** The split's last message gave "46,983" for AGENTS.md's size, never read; it was caught before the commit, and HEAD's was 47,186. The same message, committed as fec868b, said "twenty" rule lines and "fourteen smaller facts" got back what they had dropped; counted after, they were 19 and 13, and the message was reworded before any push.

*Learned on #456, 2026-11-30:*

- **6.14 A commit put ahead moves the build.** 0.88.5 was prepared as build 832, `git rev-list --count HEAD` plus one at the time. A one-line fix of the agents checker (badc59c) was then committed ahead of it, and 0.88.5 went in as the 833rd commit, its `version.json` and changelog line still saying 832; `version_test` passes on any number the two files share. It was found after the commit, and amended to 833 on the owner's "y" (0c4be6e), its tag moved, nothing pushed.

*Learned on #455, 2026-11-30:*

- **6.3 A claim about the checks, read against the logs.** 0.88.6's message said each new check and guard "was broken once in a scratch copy … and its check failed", and that five changed checks went "from disabled to enabled". A side agent found, after the commit, that the guard added last - an image with no data in a LoRA's gallery - had never been broken, that the fold's own checks were proven only by failing on the old code, and that two of the five changed otherwise. Rerun, the committed suites on the old code gave 25 FAIL lines, every new check, and the missing break failed its guard. The message was amended before any push (5ca1f58 to 448a203) and the tag moved. Its changelog line had said the old code called the fold's pick "another model's", read in the code; the live check showed "another file of the version", and the line was reworded before the commit.

*Learned on #458, 2026-12-01:*

- **6.3 A count of breaks with no log behind it.** Commit 3's message (0.91.2) said "each of 4 deliberate breaks of the change fails a check". Its build review found no log of those breaks on disk, where commits 1 and 2 had left theirs. The breaks were run again into `tests/work/i458/breaks_c3.log`, 6 of them, each failing a check, and the message was changed to say 6 before the commit.

## 7. Build review

- **7.1** Once `--all` passes, with the commit prepared (step 6), a fresh agent reads the staged diff - version, changelog and message included - against the plan as posted (the Final tab and any later comment on its issue), never the conversation: what the plan calls unchanged, what it names as a check, a rule it keeps. A waived doc's fix is read against the plan as agreed in chat.
- **7.2** Two or more reviewers, split by halves or by question, by A.1's measure; under it, one, and the ask says why. Asked first, with the cost (A.2).
- **7.3** A new agent for each commit, never one resumed from the commit before.
- **7.4** The reviewer runs breaks in a scratch copy as well as reading.
- **7.5** What it finds is surveyed and fixed in the same commit; the commit is asked for with what it found and what it cost.
- **7.6** One review round - its one or several agents (7.2) - per plan round and per commit. Its fixes are not sent back to a reviewer: what changed after the review, which no agent has read, is named in the ask, and the owner reads it there or in their review (step 8).
- **7.7** The owner may waive the build review of each commit for one fresh review of all of them at the end, which reads each commit against what it changed; its fixes are one more commit, reviewed in step 8 like the rest.
- **7.8** An ask names each break by what it does, with the check that caught it. A label defined only in a break script or a reviewer's report (B4, C1) is never cited: neither is shown to the owner, and both sit in git-ignored `tests/work/`.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 7.1, 7.2, 7.3, 7.4, 7.5.*

- **A build is read against its plan by a fresh agent before the commit.**
  Once `--all` passes, one agent is handed the plan as posted - the Final
  tab, and any later comment on its issue - and the staged diff, never the
  conversation, and reads each against the other: what the plan calls
  unchanged, what it names as a check, a rule it keeps. What it finds is
  surveyed and fixed in the same commit, and the commit is asked for with
  what it found and its cost. A fix whose plan doc the owner waived is read
  against the plan as agreed in chat (above). Every such fault in this file was caught
  by a side agent asked for by chance: #259's moved reads, v37's subset
  check, #269's replaced check, #287's rule changed mid-build (2026-11-02).
  Two or more read it at once, split by halves or by question (against the
  plan; what it reads and writes), by "A sub-task goes to two agents or more
  where that is faster" below - the owner: "make it the default"
  (2026-11-07), when two halves or about 400 lines of diff were the measure. #406's commit 2,
  split by question, took 140,414 and 138,027 tokens, under 4 minutes each;
  #408's five took 131,667 to 174,794 tokens, 4 min 36 s to 7 min 7 s.
  Asked first, with the cost, as any two agents are.
  Fresh is a new agent for each commit: one resumed from the commit before
  knows it. #434's second commit went to the first's reviewer, read into "1
  reviewer for both commits"; the owner: "dont you have to run code review
  on 2 commits?" A fresh agent then read both together and found that the
  gain had been told too widely (2026-11-24).
  The reviewer runs breaks as well as reading, in a scratch copy. Both of
  #439's first build reviews were reading only ("inspection-only"), and
  passed a suite whose label could be taken off every checkpoint found by its
  hash with no check failing. 0.83.1's reviewer, told it could break code,
  found by a break that its late-answer guard missed one (2026-11-24).

*From the owner, on this file's plan, 2026-11-26:*

- **7.1, 7.2 Two of this file's plan decisions changed what the bullet above says.** Decision 14: a commit is prepared - version, changelog, message - before its build review, so the reviewer reads them too; the bullet's "once --all passes" fixed no order. Decision 12: a build review splits by A.1's measure, when one agent would take over about 7 minutes, not at two halves or about 400 lines of diff: of 15 batches run side by side, two short commit reviews waited longer split than one agent would have, 0.7 and 0.9 times (the first bullet under A).

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **3.7, 7.6 One review, and its fixes go to the owner.** agent-review.nvim's AGENTS.md sent a fix made after a build review back through a fresh review, until a round changed no code. The owner, of what it did there: "that repo had issue where it was keep doing agent review after another where agent suggest something, it make the change and then send it back to agent again, i think one time it went around 4 times before i stopped it, and that is excessive to say the least. so, though it may sound correct, doesnt meant works practically." (2026-11-26). Of that rule, only its last line was taken, into 7.6: the ask names what no agent has read.

*Learned on the AGENTS.md split, 2026-11-26:*

- **7.7 One review at the end, by the owner's waiver.** For the split of the root AGENTS.md the owner: "we wont do agent review for each commit, when all done, we will review all commits with a agent". Nine commits each went through the owner's localpr review with no comments; the end review - one agent, 191,797 tokens, 7 min 5 s - found 19 rule lines to fix and two gaps in the checker, all fixed in one more commit.

*Learned on #402, 2026-11-27:*

- **7.8 A break is named by what it does.** Commit 1's ask said its guards failed on "B4, B8, B9 and B11 in my runs; B1, B2 and B3 in the reviewer's" - two numberings, one from a break script (`tests/work/i402/breaks1.py`), one from the build review's report - and commit 2's progress lines cited C1 to C13 and G1 to G3. The owner: "what are you referring to as Gx and Cn? i am seeing these a lot and leaves me confused", then "but where are they defined, how am i to know what you are talking about?" The labels had been defined only in those files. The asks after named each break by what it did - "the Send line counts the stand-in as the image's own checkpoint" - with the check that caught it.

## 8. The owner's review in agent-review

- **8.1** Once the change is prepared and its build review and any planned live check are done, the owner reviews it uncommitted in agent-review, in Neovim, before the commit.
- **8.2** The owner is asked to type `/agent-review:review`. The agent then runs `agent-review start`, gives the owner the `OPEN` line exactly as printed, and never runs it itself: a Neovim the owner cannot see would take the review. It waits with the `NEXT` command and `--timeout 3600`, in the background, one wait at a time.
- **8.3** Each comment in a batch gets its reply as the batch file says; a fix goes back through `--all`; the ask names what the review changed.
- **8.4** A finished review (`EVENT finish`) with no comments is not the commit's yes; a wait that ended with no event is no review.
- **8.5** Committed only on the owner's yes, and tagged when it carries a version. The next commit goes back to building in step 5; the plan is posted once.
- **8.6** To show the owner one part of a prepared change alone, the rest goes in a commit on no branch (`git commit-tree`, from a separate index file), checked out as a side `git worktree` with the full files copied over it, and the review starts there. `start --base <ref>` diffs from the merge-base of that ref and HEAD, so a base made on top of HEAD shows the whole change. The worktree is removed after; HEAD and the index are not touched.
- **8.7** The commit's question is asked once the review has finished, never in the same message as the request to review; a yes that comes before the review ran waits for it.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 5.14, 8.1, 8.2, 8.3.*

- **The owner reviews the change in localpr before it is committed.** Once
  it is prepared - and its build review and any planned live check are done
  - the `localpr` plugin's review (`/localpr:review`) is opened on the
  uncommitted change, and the commit is asked for only after the owner
  finishes it there. Its `--check` is read against `git diff --cached
  --shortstat` first: on a tree already committed it shows 0 files, as
  #333's first review did, opened after its commit (2026-11-13). Each
  comment gets a reply on the page; a fix goes back through `--all`, and the
  ask names what the review changed.

*From the owner, 2026-11-28:*

- **8 agent-review in place of localpr.** The owner, starting #361's builds: "note, we will be using /agent-review:review now on, no more localpr" (2026-11-28). It was typed for each of 0.87.1 to 0.87.6, six reviews, each finished with no comments and each followed by the ask for the commit's yes. The entries below are localpr's, kept as the history of 8.2 and 8.4.

*From the agent's notes, brought here on 2026-11-26:*

- **8.2, 8.4 The owner types the review; a finished review is not the yes.** The owner, 2026-11-13, after installing the plugin: "after you are done with a commit, before you make the commit, i want to do a localpr review, only after i'm done with review, you can make the commit". The first launch (#333) came after the commit, on `--base HEAD~1`, as the tree was already clean. The skill is `disable-model-invocation: true` (2026-11-17): the agent runs `localpr.py . --check`, compares its counts with `git diff --cached --shortstat` (or `HEAD`), and asks the owner to type `/localpr:review`. On #439 (2026-11-24) 0.83.1's page was started unasked; nobody had it open, and it stopped after 5 minutes (21:33 to 21:38); the owner typed `/localpr:review` two minutes later. A finished review with 0 comments is not the commit's yes: asked, the owner said "y". A page that stops without Finish review is no review; a commit already made is reviewed with `--base HEAD~1`.

*Learned on #455, 2026-11-30:*

- **8.6 One part of a change, reviewed alone.** Deciding the fold, the owner: "to decide, can you stage only changes of fold so i can review it?" The fold's lines sat inside #455's own (its changelog line's last sentence, a helper beside #455's), so HEAD plus the fold alone could not be staged. `agent-review start --base` on a base holding #455 without the fold showed all 14 files (merge-base 31187b3); the side worktree showed the fold's 7 files, +70 −12.

*Learned on #437, 2026-11-30 and 2026-12-01:*

- **8.2 The session started before the owner's command.** Twice in #437 - for commit 2 (0.89.1) and commit 4 (0.89.3), each prepared and the owner waiting - `agent-review start` was run before the owner had typed `/agent-review:review`; each time the ask said so with the `OPEN` line, and no Neovim had opened it. Commits 3 and 5 were started on the owner's command, as 8.2 says.

*Learned on #458, 2026-12-01:*

- **8.7 A yes before the review.** Commit 1's ask (0.91.0) said "Questions, after your agent-review: 1. Commit 1 with this message, and tag it v0.91.0?", and the owner answered "y y" before any review had started. It was committed as 3e8b01e; the owner then asked "lets review it", and the review ran on the commit already made, with `--base HEAD~1`. Commits 2 and 3 were asked for only after the review's finish.

## 9. After the last commit

- **9.1** Pushed only when asked. "Push to dev/main" means both branches and every tag (Branches stays in `AGENTS.md`). A push is never inferred from "commit", and never forced; before one, `git log origin/dev..dev` is listed with author and committer, naming commits from earlier sessions.
- **9.2** The release to dev and main is the owner's, after their own time in the WebUI; it is not proposed as the next step.
- **9.3** Before `/clear`, the session's learnings are proposed, and nothing is written until the owner's yes: gather what went wrong, the owner's words, facts written nowhere and their numbers from the source; check what the AGENTS.md files, `BACKGROUND.md`, this file, `tests/README.md` and the memory notes already hold; sort each item into `AGENTS.md` - in the root's, a numbered rule line, and its case, where it has one, in `BACKGROUND.md` under the same number - this file (a lesson of the loop), memory, or neither; propose one line per item, each through the four counts; write on the yes. In Claude Code the `/learnings` skill runs these steps; in Codex they are followed from here.
- **9.4** A change to the loop - a new rule, a correction, a lesson - goes into this file, never into memory: memory is one machine's and one agent's, and Codex and other sessions never see it.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs 9.1.*

- **Push only when asked.** The repository is public, so a push publishes.
  "Push to dev/main" means both branches and every tag ("Branches").

*From the agent's notes, brought here on 2026-11-26:*

- **9.1 A push is asked for in so many words.** On 2026-09-24 a push followed a plain "lets commit"; the owner: "btw never push unless i ask". The repository is public, so a push publishes.

- **9.2 The release is the owner's.** The owner, 2026-10-28: "on release, i have to spend time on webui to feel that they are ready. i am short with time, and i will fix issues while i can. trying different things take time, when i do, i will release". A release proposed as the next step was set aside for issue work. What waits is said in one line at most; `rc` is pushed when asked.

*From the owner, on this file's plan, 2026-11-26:*

- **9.4 Changes to the loop go here, never to memory.** The owner, 2026-11-26, while this file was planned: "i think we should mention new rule for workflow saying all changes to workflow goes to workflow.md, never to memory". The plan behind this file had found 29 memory notes holding rules of the loop that no AGENTS.md held, so Codex and other sessions never saw them.

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **9.3 Learnings, written out for Codex too.** agent-review.nvim's AGENTS.md makes learnings the loop's last step and spells the procedure out, so Codex, which never sees this repository's local `/learnings` skill (`.claude/` is git-ignored), can follow it. The skill here has run the same steps since 2026-10-04.

## A. Agents in the loop

- **A.1** A survey, an analysis or a review is split across agents when one would take over about 7 minutes and the parts read mostly different things in about equal shares; under that it runs as one, and the message says why. One agent's time is judged from past runs of the kind: a plan or commit review 4 to 8 minutes.
- **A.2** Before starting or resuming two or more agents for one step, say what each does, why it needs an agent of its own, and each one's projected token cost; the owner's yes covers that step alone. A projection is taken from what agents of the kind cost before.
- **A.3** Agents at once each get a folder of their own under the scratchpad.
- **A.4** An agent's report is saved whole the moment it arrives; a summary goes beside it, never in its place. It is kept under tests/work/, and added to its doc as a tab of its own.
- **A.5** A security review is briefed as a defensive one: each weakness by its class and place, no steps of an attack.
- **A.6** A reviewer's brief says: every command under a time limit, and stop only processes it started, by process id.

### Where these come from

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

*Backs A.1.*

- **A sub-task goes to two agents or more where that is faster - asked
  first.** An agent's own time is about 76 s to start, 3.7 s a turn and 6.5
  s per 1,000 tokens it writes, thinking included; its tools take about a
  tenth of it (115 runs of 108 agents, fit R² 0.86, 2026-11-10). Agents side
  by side are waited on for the slowest, and each pays the start and any
  reading the others do as well. So a survey, an analysis or a review is
  split - by area, by half, by question, any way that divides it - when one
  agent would take over about 7 minutes and the parts read mostly different
  things, in about equal shares. Under that it runs as one agent, and the
  message says so, with why. How long one agent would take is judged from
  past runs of the kind: a plan or commit review 4 to 8 minutes, a path of
  the whole analysis 20 to 35. Of 15 batches run side by side, the 10 whose
  one agent was estimated at over 7.5 minutes waited 1.3 to 2.6 times less;
  of the 5 at 7.5 minutes or under, two short commit reviews waited longer
  than one agent would have (0.7 and 0.9 times), and the rest 1.0 to 1.8
  times less. #408's plan review (one agent,
  168,079 tokens, 7 min 37 s) and its survey of other tools' image formats
  each ran as one agent, though both split; the owner: "i want to use 2+
  agents for sub tasks to save time in future" (2026-11-08), and, asking
  for this measure: "split to 2+ agents when possible ... multiple not
  necessarily means faster. so, we need to have base for this" (2026-11-10).
  Scripts and data: `tests/work/agent-timing/`.

*Backs A.2.*

- **Two agents or more: ask first, with the reason and the cost.** Before
  starting or resuming two or more agents for one step - side agents, a
  fan-out, a workflow - say what each will do, why it needs an agent of its
  own rather than this session, and each one's projected token cost; start
  them on the owner's yes, which covers that step alone. A projection is taken from what agents of the
  kind cost before. On #272 (2026-10-14) five agents read one suite each,
  then were resumed to build them, and the owner heard of each round only
  once it had started: the reading cost 131-238 k tokens an agent, 0.98 M
  in all; the building 144-307 k, 1.22 M in all. A read-only analysis by
  xhigh agents, one path of 7 to 25 files each, cost 270-480 k tokens an
  agent, about 7.5 M over 20 runs (2026-11-03).

*Backs A.3.*

- **Agents at once each get a folder of their own** under the scratchpad. On
  #272 two wrote `hooks.mjs` at its root, and one's proof runs used the
  other's breaks until it noticed and ran them again.

*Backs A.4.*

- **An agent's report is saved whole the moment it arrives.** A subagent
  cannot write a report file; its report is its final message, and the
  session's own context is later summarised. The 2026-11-03 analysis's 19
  path docs were written as condensed rewrites, and the reports were kept
  nowhere until the owner: "its okay to have summary, but loss of
  information is unacceptable". Each was then pulled from its agent's
  transcript into `tests/work/`, and added to its doc as a tab of its own.
  A summary goes beside a report, never in its place.

*Backs A.5.*

- **A security review is briefed as a defensive one:** each weakness by its
  class and place, no steps of an attack. The analysis's security path ran
  twice: a safety filter withheld the first run's write-up, 372 k tokens
  lost, and the rerun so briefed delivered.

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **A.6 From agent-review.nvim.** There, one reviewer ran `pkill -f` on a pattern after its own command hung.
