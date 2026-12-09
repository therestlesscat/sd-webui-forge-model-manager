# The loop: from an issue to a commit

Every change goes through these steps, in this order. Each step's rules are
numbered and short. What each rule was learned from - the old bullets word for
word, then entries written from an agent's notes, another project's file and
the owner's words - is its background, kept in `BACKGROUND.md` under the
rule's label (`workflow.2.writeplan.3` for 2.3), which each rule names at its
end; a line at the end of each step names the step's label. Nothing loads
that file. Read the rules; read a background when a rule's edge is unclear.

**The plan doc** is a Claude Doc when the work is in Claude Code, and a
ChatGPT Page when it is in Codex (2.5). Every rule below, and every background
in `BACKGROUND.md`, that names the plan doc or a Claude Doc means either.
Where one names a tab, a revision or an export, that is how a Claude Doc does
it; a ChatGPT Page does the same by its own means.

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

- **1.1** Every change has an issue before its plan is posted; work a check turned up gets one too. Repo maintenance - the agents' own files, as this file's move - needs none. A change asked for on top of the feature just built - its look, its words - is a follow-up on that issue: planned and posted there as comments, with no new issue. (background: `BACKGROUND.md`, workflow.1.takeissue.1)
- **1.2** Before drafting an issue, search every issue's title and body, and the history's "Fixes #N", unpushed commits included. A finding goes on the issue that already holds it. (background: `BACKGROUND.md`, workflow.1.takeissue.2)
- **1.3** Before a plan's first draft, read the open issues on the same path, its "Related issues" first. An issue whose gain another open issue takes is planned with it, each part's gain weighed with the agreed follow-ups done; the smallest change is tried on a prototype before a larger one is designed. (background: `BACKGROUND.md`, workflow.1.takeissue.3)
- **1.4** Issues grouped together still come one at a time: each planned, built and committed on its own. Two in one plan only when that is clearly faster, saying why. (background: `BACKGROUND.md`, workflow.1.takeissue.4)
- **1.5** An issue asked for in the middle of a task is filed at once, with no plan. Only the half that is new; the issue holding the rest is named; a word with two meanings goes under "To decide" and is asked. No text is shown for approval first; the reply gives the link and the reading taken. (background: `BACKGROUND.md`, workflow.1.takeissue.5)
- **1.6** A new issue gets a type (`bug`, `enhancement` or `code-refactor`) and an area. `next` (the next release's work, about ten issues, bug fixes mixed with changes a user sees) or `backlog` (the shortlist for the weeks after) goes on only when the owner places it; an issue with neither waits for later. Issues planned together are sub-issues of one parent issue. (background: `BACKGROUND.md`, workflow.1.takeissue.6)
- **1.7** An issue lets someone take it up without redoing the work: what the user sees; why, with the code by file, function and line; every case seen, by the shape of its data; how many cases one library has; how to see it, with a made-up example; what a fix touches; what is not yet known. Its text follows 5.4. Before a draft is shown, each section is checked to be there, what was seen is told apart from what was counted, and the draft is searched for ids. (background: `BACKGROUND.md`, workflow.1.takeissue.7)
- **1.8** An issue that does not reproduce, or works again with no commit shown to fix it, is not closed: it gets a comment - what was tested, on which version, what would settle it - and the labels `investigate` and `low-priority`. (background: `BACKGROUND.md`, workflow.1.takeissue.8)
- **1.9** An outside pull request that fixes its issue goes in as the contributor's: its base is changed to `rc` and it is merged there on GitHub, its commits under their name. `rc` is then merged into dev, and what dev needs on top - a conflict with work not yet on `main`, a check, the version - is ours, in that merge and the commit after it; no plan doc, and the merge's review names which lines are the contributor's. (background: `BACKGROUND.md`, workflow.1.takeissue.9)

*Where these come from: `BACKGROUND.md`, workflow.1.takeissue.*

## 2. Write the plan

- **2.1** No code change unless asked. Suggest improvements only when invited. Ask before changing anything, and say what you are about to change. (background: `BACKGROUND.md`, workflow.2.writeplan.1)
- **2.2** No change without an approved plan. "Start on #N" asks for a plan, not code; an issue's own "What" is not one. (background: `BACKGROUND.md`, workflow.2.writeplan.2)
- **2.3** A plan says where each thing lives and how it is stored; what each change does, function by function, before and after; the alternatives, pros and cons side by side; what is old and what this work makes new; what it costs (a migration, the other WebUI, the live database); how it is tested, each check failing on the old code first; the commits in build order; the version of each. (background: `BACKGROUND.md`, workflow.2.writeplan.3)
- **2.4** A plan that adds a setting says what changing it does to work under way: running, paused, queued. (background: `BACKGROUND.md`, workflow.2.writeplan.4)
- **2.5** A plan is a doc the owner can comment on - a Claude Doc when the work is in Claude Code, a ChatGPT Page when it is in Codex - and the doc is the plan. Chat gets a short line and the link; a comment is answered in its own thread. (background: `BACKGROUND.md`, workflow.2.writeplan.5)
- **2.6** What before where: a part's job in plain words, its code name after or in a closing "Code:" line. A words table when more than a few codebase terms; actions named as the page shows them; a mechanism told as a short story; tests as situations - today, after, new or a guard - with "fails first" and "guard" said once; each part opens with an italic "In short:" line or two, the part in plain words, written in the same write as the part and left out of the Final tab; file:line only where it helps look something up. (background: `BACKGROUND.md`, workflow.2.writeplan.6)
- **2.7** The usual headings - Words this plan uses, What and why, the change, what it costs, tests, version and not in this issue, Questions - each kept short. Cut repetition, never data. (background: `BACKGROUND.md`, workflow.2.writeplan.7)
- **2.8** A change to how something decides (a flow, a branch, a fallback, a race) gets a diagram of the old logic and the new, drawn in the first draft, never asked about. The Final tab carries it as mermaid. (background: `BACKGROUND.md`, workflow.2.writeplan.8)
- **2.9** A plan that adds a window says what it shows, what each row holds, what each control does, and what it shows while it works and after; with a mock-up. Any mock-up of a page change is one the owner can press - the control working, a switch for each open choice - on the stylesheets the WebUI loads. (background: `BACKGROUND.md`, workflow.2.writeplan.9)
- **2.10** Every suggestion - an option recommended, an idea for scope, a question's recommendation - gets a for and against table of its own, and how complex the change is, lines of code one measure, not the measure: files and shared modules touched, new state or storage, new moving parts, what else runs through the code, the tests, both WebUIs. A proposal names what a new thing contains and why it exists, before its costs. A cost given as the reason against an option is traced in the code before it goes in the plan; a consequence the user will see, left by that cost, is asked, not stated. (background: `BACKGROUND.md`, workflow.2.writeplan.10)
- **2.11** Questions are design decisions, numbered, each with a recommendation, each standing on its own. What only presents the plan - a diagram, a table, a mock-up - and costs minutes is put in the draft, not asked, and the round's line says so. A yes-or-no question is worded once - its heading, its table and its numbered line asking the same way round - so "no" has one meaning. (background: `BACKGROUND.md`, workflow.2.writeplan.11)
- **2.12** Dropping something the owner asked for is asked as a removal: named, said to be the owner's ask, keep or drop. Size is shown as cost, never as the reason. A yes to the larger choice is not that answer. (background: `BACKGROUND.md`, workflow.2.writeplan.12)
- **2.13** Scope is the owner's: asked about a shared part, show the code shape before changing anything. A behaviour change found inside a refactor becomes its own issue unless the owner folds it in. (background: `BACKGROUND.md`, workflow.2.writeplan.13)
- **2.14** A plan stays on its own finding. Anything beyond it, from a reviewer or a side agent, goes to the owner as a question of its own, with its cost, before it enters the plan. (background: `BACKGROUND.md`, workflow.2.writeplan.14)
- **2.15** "Unchanged" in a plan means byte for byte. (background: `BACKGROUND.md`, workflow.2.writeplan.15)
- **2.16** A plan that moves an existing function's steps into a shared helper names the checks covering each moved path, and adds a guard, run on the old code, for a path none covers. Each moved step is broken against the suites as they stood before the change, not the change's own. (background: `BACKGROUND.md`, workflow.2.writeplan.16)
- **2.17** A plan that removes a route, a function or a setting searches the AGENTS.md files and the memory notes for it, and the suites: every stand-in that answers it and every check that reads what it gives, each listed among the plan's changed checks. (background: `BACKGROUND.md`, workflow.2.writeplan.17)
- **2.18** The plan lists its commits, 200 to 400 lines each with tests, in build order: part, files, checks, size, version, what it needs built first. Each is a part that works on its own. Over about 600, the plan says why it cannot be cut further, and the owner decides. A size counts each check with its setup. (background: `BACKGROUND.md`, workflow.2.writeplan.18)
- **2.19** A planned check is read against the rules of what it drives before the plan goes out. (background: `BACKGROUND.md`, workflow.2.writeplan.19)
- **2.20** A new plan for an issue that already has a plan doc is a new root tab in that doc, after the old root and linked from its byline. (background: `BACKGROUND.md`, workflow.2.writeplan.20)
- **2.21** A waived plan doc moves the plan into the chat, written as the doc would hold it. It waives nothing else: choices asked, a fresh review, an explicit yes, a build review against it. (background: `BACKGROUND.md`, workflow.2.writeplan.21)
- **2.22** A bug fix's plan proposes a live check on 7880, before and after: the failure seen with the old code, gone with the new. A plan that would skip it asks that as a question, with a recommendation. Downloads or other writes only as the owner names them; a live check can make its own case where the live data has none. (background: `BACKGROUND.md`, workflow.2.writeplan.22)
- **2.23** Every suggestion of a new issue - a plan question, a reply, a finding - says how complex folding it in would be, in the first draft. A follow-up that is researched and cheap is offered for folding, with its cost (2.14), rather than filed. A fold is offered by everything it changes - what is shown, what is sent, what is offered - traced through the value it changes, not only the text it was found by; one built wider than offered goes back before building goes on (4.5). A question offering "its own issue, or folded?" gives the fold's cost in the question itself, researched first - what it changes, the files, the lines with their checks, the commit it lands in; only then is its own issue recommended. (background: `BACKGROUND.md`, workflow.2.writeplan.23)
- **2.24** Before offering readings of a rule, trace how the value it reads is built, from the code and the data, and have a fresh agent derive the readings from the code, not from yours. (background: `BACKGROUND.md`, workflow.2.writeplan.24)
- **2.25** The owner's scope words are taken as said. A word that could cover more than the issue - "at all", "all places", "any version" - is asked before the plan is drafted, as a numbered question with the wide reading and the narrow one side by side and what each would change. A narrowing is never written into the plan as decided; saying the reading taken (ask.1) is not enough for scope. (background: `BACKGROUND.md`, workflow.2.writeplan.25)
- **2.26** A limit a plan puts in - a cap, a count kept, a timeout - names what it bounds that nothing else in the design already bounds, and what a user meets at it, said in the plan's words; one that bounds nothing new is left out. A limit put in unasked is a question with its for and against (2.10), never a line under what it costs. (background: `BACKGROUND.md`, workflow.2.writeplan.26)
- **2.27** A plan that puts words into a box of fixed width says which of them fit, measured: each choice's text against the box's room, in headless Edge on the WebUI's stylesheets (root `AGENTS.md`, theme.12), before the plan goes out. Never "the longest may be cut". (background: `BACKGROUND.md`, workflow.2.writeplan.27)

*Where these come from: `BACKGROUND.md`, workflow.2.writeplan.*

## 3. Plan review

- **3.1** Every plan round is read by a fresh agent before it goes to the owner: handed the doc, pointed at the code and the AGENTS.md files, never the conversation or the author's conclusions. It looks for what the plan assumes without saying. (background: `BACKGROUND.md`, workflow.3.planreview.1)
- **3.2** Two or more when one would take over about 7 minutes (A.1), asked first with the cost (A.2). Each gets the doc exported to one file, the files and functions to read, about 30 tool calls, a numbered list for its report, and the contract between the halves. (background: `BACKGROUND.md`, workflow.3.planreview.2)
- **3.3** What it finds is surveyed and dealt with in the round's one write; the message to the owner names it, and the agent's cost. (background: `BACKGROUND.md`, workflow.3.planreview.3)
- **3.4** A reviewer's fix is read for what it newly allows before it enters the plan. Before code that cleans up, look for not making the thing. When fixes start stacking on fixes, step back and look for the simpler model that removes the need for them. (background: `BACKGROUND.md`, workflow.3.planreview.4)
- **3.5** A design question that comes up while building, its facts not yet run or read whole, gets one research agent first, then one round. (background: `BACKGROUND.md`, workflow.3.planreview.5)
- **3.6** A condition a reviewer puts on a fix ("this still needs X") goes into the plan with the fix, or the plan says why not and the owner is told. (background: `BACKGROUND.md`, workflow.3.planreview.6)
- **3.7** One review a round, as 7.6 says for a commit: its fixes go to the owner, not back to a reviewer. (background: `BACKGROUND.md`, workflow.3.planreview.7)

*Where these come from: `BACKGROUND.md`, workflow.3.planreview.*

## 4. The owner's round

- **4.1** A proposal needs an explicit yes. Moving on to something else is not one. (background: `BACKGROUND.md`, workflow.4.ownersround.1)
- **4.2** When the owner says they responded, in any words - "yes to all", or "comment" alone - read the doc since your last read and every comment thread before doing anything, and compare it with what they said in chat. A revision that jumped past your own writes means someone wrote - the owner or another session - and is read before going on. (background: `BACKGROUND.md`, workflow.4.ownersround.2)
- **4.3** The doc is edited in place - not struck, boxed or put in a tab; a round's edits go in one write, after the owner's last read. A line under the byline names each round and what prompted it. A round that changes a decision rewords every stale question and draft line in the same write. The plan ends with its questions, numbered, each with its recommendation and, once given, its answer beside it. (background: `BACKGROUND.md`, workflow.4.ownersround.3)
- **4.4** Answered questions are not a yes to build. The answers go into the doc in one write, the Final tab is written, then one message asks to post it and to start building. (background: `BACKGROUND.md`, workflow.4.ownersround.4)
- **4.5** Anything found later that changes the plan goes back as a plan. A rule changed while building goes to the owner when it is found, before building goes on; with the owner away (5.12), it is listed at the end as a question. (background: `BACKGROUND.md`, workflow.4.ownersround.5)
- **4.6** "A" or "Y" on a question with no lettered options, or "AR" on any, means its recommendation; on a question with lettered options a letter means that option; "ar all" answers every open question, the chat's included, as recommended. Say the reading in one line and go on. (background: `BACKGROUND.md`, workflow.4.ownersround.6)

*Where these come from: `BACKGROUND.md`, workflow.4.ownersround.*

## 5. Post, then build

- **5.1** An approved plan goes on its issue as a comment: the doc as it stands, every answer applied, in markdown with its headings, tables and code kept. Its text is written first in a tab of the doc named Final - the questions as a Decided list, no rounds line, no ports - read there, and posted only on the owner's yes. A second comment gets a tab too; a round of changes is never a tab. (background: `BACKGROUND.md`, workflow.5.postbuild.1)
- **5.2** The Final tab's export is cleaned: the byline's name goes, its date stays; "Recommended" becomes "Chosen"; a line pointing at a question goes. Nothing the owner said goes in - no answers, no quotes of comments or chat. The text is taken from the doc's export, not retyped; a list item that starts with `#N` comes out of it as `\#N`, which GitHub shows as plain text with no link, and the backslash is taken out; so with a `<` outside code, which comes out as `\<`. The ask says it was checked for personal information. An open question is resolved into the plan as a decision; one whose answer would change the text goes back to the owner. (background: `BACKGROUND.md`, workflow.5.postbuild.2)
- **5.3** No code before the comment is up. A yes to build is no leave to skip the post: unanswered, it is asked again. (background: `BACKGROUND.md`, workflow.5.postbuild.3)
- **5.4** Public text - an issue, a comment, a commit message, a changelog line, test data - holds no personal information, and nothing of the owner's library by id, name or file, and no prompt. A count is fine; an example is made up; a measurement of Civitai names no model. An edit is no removal: GitHub shows an issue's edits. A path starts inside a WebUI's folder, the WebUI named in words; never a drive, an install folder, a home or a user folder. A fixture's sources have neutral names. (background: `BACKGROUND.md`, workflow.5.postbuild.4)
- **5.5** Issues it depends on are created first and named at its top; follow-ups go under "Not in this issue". Two issues in one plan get one comment, on the first. (background: `BACKGROUND.md`, workflow.5.postbuild.5)
- **5.6** Posted with `gh.exe issue comment <N> --repo therestlesscat/sd-webui-forge-model-manager --body-file <file>`. A doc tab posted as an issue is renamed "#N title". The posting account is confirmed as therestlesscat first. (background: `BACKGROUND.md`, workflow.5.postbuild.6)
- **5.7** One commit at a time: built, `--all` run, its checks proven on the code before it, and committed on the owner's yes before the next is started. (background: `BACKGROUND.md`, workflow.5.postbuild.7)
- **5.8** An approved check is never weakened or replaced in code; it changes only by going back with a question. (background: `BACKGROUND.md`, workflow.5.postbuild.8)
- **5.9** A case of the same fault found while building is this issue's: a plan round and a commit, not a follow-up issue. A problem found along the way is said to be new (this work's, with its commit) or older, dated by the commit whose diff made the behaviour, read - not by when a line first appears (`git log -S`): this work's is fixed here; an older one becomes its own issue unless the owner folds it in, or the fix removes it anyway. An older one the owner folds in as a commit of its own is built now, and still gets an issue of its own: its plan is posted there, never on the issue in hand, and its commit fixes it. (background: `BACKGROUND.md`, workflow.5.postbuild.9)
- **5.10** A round found while building - a review's fixes, a redesign - is planned as commits too. (background: `BACKGROUND.md`, workflow.5.postbuild.10)
- **5.11** A change to the plan found while building goes in a second comment saying what changed, never an edit of the first. A second comment for build details is offered, not assumed. (background: `BACKGROUND.md`, workflow.5.postbuild.11)
- **5.12** Told "I'm away, proceed": build, review and live-check on the ports named; a commit waits for the owner's review (step 8), so the work stops at the first prepared commit. Posting, filing and pushing wait. Every departure from the plan is listed at the end as a numbered question, never among the fixes. (background: `BACKGROUND.md`, workflow.5.postbuild.12)
- **5.13** Asked whether the found issues are finished, answer about the plan's agreed items first; a new finding comes after, as a question of its own. (background: `BACKGROUND.md`, workflow.5.postbuild.13)
- **5.14** A live check the plan names runs before the owner's review (step 8); Playwright is asked each time (`AGENTS.md`). (background: `BACKGROUND.md`, workflow.5.postbuild.14)
- **5.15** Each case a live check's report lists as not covered is run, said why it cannot be, or asked about, in the same report. A planned live check runs once the last commit it covers is built and staged, before that commit is asked for. (background: `BACKGROUND.md`, workflow.5.postbuild.15)
- **5.16** Public comments stay factual - what was done, where it is - with no thanks and no pleasantries. (background: `BACKGROUND.md`, workflow.5.postbuild.16)
- **5.17** Steps for the owner's own check are numbered: the setup as commands to paste, or named as the agent's where it runs them, one action a step with what it shows, the models and files by name, then the teardown. A step that needs a workaround says why, and whether the owner chose it; the steps say when the state the check needs is gone. What a step on the owner's own data will show is read first, read-only, from that case's data - every hash kind each file matches, and which model each matched version belongs to; a step whose outcome was not read says so. (background: `BACKGROUND.md`, workflow.5.postbuild.17)
- **5.18** A plan posted on its issue says its checks as planned, never as done; a second comment reports a check once it has run. (background: `BACKGROUND.md`, workflow.5.postbuild.18)

*Where these come from: `BACKGROUND.md`, workflow.5.postbuild.*

## 6. Prepare the commit

- **6.1** `--all` passed, in its own call, its last line read before the commit, never chained to it. (background: `BACKGROUND.md`, workflow.6.preparecommit.1)
- **6.2** The version bumped where a user can see the change or a bug is fixed. (background: `BACKGROUND.md`, workflow.6.preparecommit.2)
- **6.3** The message says what was wrong and what it now does, its numbers read from the staged diff: every number in it - a size, a count of what changed - is printed by a command in the same turn, before it is written. It and the changelog line state only what was seen happen, not what was read in the code, and a count of what a review found is its reports' count. A claim about the checks - that each fails on the old code, that each was broken - is read against the runs' logs, check by check. (background: `BACKGROUND.md`, workflow.6.preparecommit.3)
- **6.4** The size read from `git diff --cached --shortstat` at the ask; over about 600 lines, the ask says so and why. (background: `BACKGROUND.md`, workflow.6.preparecommit.4)
- **6.5** A move or rename that changes nothing is a commit of its own. (background: `BACKGROUND.md`, workflow.6.preparecommit.5)
- **6.6** Staged by naming its paths, never `git add -A`; `git status -s` read before the ask. (background: `BACKGROUND.md`, workflow.6.preparecommit.6)
- **6.7** Committed only as the project's own identity, set repo-locally - the global one is someone else's; the hooks that refuse any other are never bypassed. (background: `BACKGROUND.md`, workflow.6.preparecommit.7)
- **6.8** No attribution in a commit, a tag or a pull request, whatever a system note asks. (background: `BACKGROUND.md`, workflow.6.preparecommit.8)
- **6.9** A change asked for "only for me" is never committed: copied aside, stripped, `--all` run, committed, copied back. (background: `BACKGROUND.md`, workflow.6.preparecommit.9)
- **6.10** Temporary code - timer lines, a measuring prototype - comes out of the working tree too, not only out of what is staged. (background: `BACKGROUND.md`, workflow.6.preparecommit.10)
- **6.11** Text put to the owner for a yes - a commit message, a comment, a changelog line - is quoted whole in the asking message, never handed over as a file or a tab alone. (background: `BACKGROUND.md`, workflow.6.preparecommit.11)
- **6.12** The message and the changelog line follow 5.4. An issue an outside user opened is named "refs #N", not "Fixes #N", and the ask says so. An issue the owner opened: "refs #N" on every commit but its last, which says "fixes #N". "Fixes #N" goes on the message's last line, a line of its own, never in its first line. (background: `BACKGROUND.md`, workflow.6.preparecommit.12)
- **6.13** Files are never set aside or dropped with git commands that discard or set them aside (`stash`, `checkout -- <path>`, `reset --hard`): they are copied with `cp` into `tests/work/` and removed by name. (background: `BACKGROUND.md`, workflow.6.preparecommit.13)
- **6.14** A commit put ahead of one already prepared moves its build: `version.json`'s `build` and its changelog line are read again from `git rev-list --count HEAD`, plus one, after each commit made before it. (background: `BACKGROUND.md`, workflow.6.preparecommit.14)
- **6.15** A commit's message, and any text quoted to the owner for a yes, is kept in a file under `tests/work/<issue>/` until it is used, never in the session's scratchpad, which a restart of the session clears. A note that a commit is made - in memory or in a doc - is written once the commit is read back. (background: `BACKGROUND.md`, workflow.6.preparecommit.15)

*Where these come from: `BACKGROUND.md`, workflow.6.preparecommit.*

## 7. Build review

- **7.1** Once `--all` passes, with the commit prepared (step 6), a fresh agent reads the staged diff - version, changelog and message included - against the plan as posted (the Final tab and any later comment on its issue), never the conversation: what the plan calls unchanged, what it names as a check, a rule it keeps. A waived doc's fix is read against the plan as agreed in chat. (background: `BACKGROUND.md`, workflow.7.buildreview.1)
- **7.2** Two or more reviewers, split by halves or by question, by A.1's measure; under it, one, and the ask says why. Asked first, with the cost (A.2). (background: `BACKGROUND.md`, workflow.7.buildreview.2)
- **7.3** A new agent for each commit, never one resumed from the commit before. (background: `BACKGROUND.md`, workflow.7.buildreview.3)
- **7.4** The reviewer runs breaks in a scratch copy as well as reading. (background: `BACKGROUND.md`, workflow.7.buildreview.4)
- **7.5** What it finds is surveyed and fixed in the same commit; the commit is asked for with what it found and what it cost. (background: `BACKGROUND.md`, workflow.7.buildreview.5)
- **7.6** One review round - its one or several agents (7.2) - per plan round and per commit. Its fixes are not sent back to a reviewer: what changed after the review, which no agent has read, is named in the ask, and the owner reads it there or in their review (step 8). (background: `BACKGROUND.md`, workflow.7.buildreview.6)
- **7.7** The owner may waive the build review of each commit for one fresh review of all of them at the end, which reads each commit against what it changed; its fixes are one more commit, reviewed in step 8 like the rest. (background: `BACKGROUND.md`, workflow.7.buildreview.7)
- **7.8** An ask names each break by what it does, with the check that caught it. A label defined only in a break script or a reviewer's report (B4, C1) is never cited: neither is shown to the owner, and both sit in git-ignored `tests/work/`. (background: `BACKGROUND.md`, workflow.7.buildreview.8)
- **7.9** A plan whose commits change documentation alone - the README, `docs/`, nothing a user runs - offers 7.7's single end review as a question, with what the per-commit rounds cost. (background: `BACKGROUND.md`, workflow.7.buildreview.9)

*Where these come from: `BACKGROUND.md`, workflow.7.buildreview.*

## 8. The owner's review in agent-review

- **8.1** Once the change is prepared and its build review and any planned live check are done, the owner reviews it uncommitted in agent-review, in Neovim, before the commit. (background: `BACKGROUND.md`, workflow.8.ownersreview.1)
- **8.2** The owner is asked to type `/agent-review:review`. The agent then runs `agent-review start`, gives the owner the `OPEN` line exactly as printed, and never runs it itself: a Neovim the owner cannot see would take the review. It waits with the `NEXT` command and `--timeout 3600`, in the background, one wait at a time. (background: `BACKGROUND.md`, workflow.8.ownersreview.2)
- **8.3** Each comment in a batch gets its reply as the batch file says; a fix goes back through `--all`; the ask names what the review changed. (background: `BACKGROUND.md`, workflow.8.ownersreview.3)
- **8.4** A finished review (`EVENT finish`) with no comments is not the commit's yes; a wait that ended with no event is no review. (background: `BACKGROUND.md`, workflow.8.ownersreview.4)
- **8.5** Committed only on the owner's yes, and tagged when it carries a version. The next commit goes back to building in step 5; the plan is posted once. (background: `BACKGROUND.md`, workflow.8.ownersreview.5)
- **8.6** To show the owner one part of a prepared change alone, the rest goes in a commit on no branch (`git commit-tree`, from a separate index file), checked out as a side `git worktree` with the full files copied over it, and the review starts there. `start --base <ref>` diffs from the merge-base of that ref and HEAD, so a base made on top of HEAD shows the whole change. The worktree is removed after; HEAD and the index are not touched. (background: `BACKGROUND.md`, workflow.8.ownersreview.6)
- **8.7** The commit's question is asked once the review has finished, never in the same message as the request to review; a yes that comes before the review ran waits for it. (background: `BACKGROUND.md`, workflow.8.ownersreview.7)
- **8.8** The request for the owner's review quotes the commit message whole: the owner may answer "commit" in the review's final comment, and that yes then covers a message they have read. (background: `BACKGROUND.md`, workflow.8.ownersreview.8)

*Where these come from: `BACKGROUND.md`, workflow.8.ownersreview.*

## 9. After the last commit

- **9.1** Pushed only when asked. "Push to dev/main" means both branches and every tag (Branches stays in `AGENTS.md`). A push is never inferred from "commit", and never forced; before one, `git log origin/dev..dev` is listed with author and committer, naming commits from earlier sessions. (background: `BACKGROUND.md`, workflow.9.afterlastcommit.1)
- **9.2** The release to dev and main is the owner's, after their own time in the WebUI; it is not proposed as the next step. (background: `BACKGROUND.md`, workflow.9.afterlastcommit.2)
- **9.3** Before `/clear`, the session's learnings are proposed, and nothing is written until the owner's yes: gather what went wrong, the owner's words, facts written nowhere and their numbers from the source; check what the AGENTS.md files, `BACKGROUND.md`, this file, `tests/README.md` and the memory notes already hold; sort each item into `AGENTS.md` - in the root's, a numbered rule line, and its case, where it has one, in `BACKGROUND.md` under the same number - this file (a lesson of the loop: a rule line under its step, ending with its label, and its case in `BACKGROUND.md` under that label, placed as that file's note on the loop says), memory, or neither; propose one line per item, each through the four counts; write on the yes. In Claude Code the `/learnings` skill runs these steps; in Codex they are followed from here. (background: `BACKGROUND.md`, workflow.9.afterlastcommit.3)
- **9.4** A change to the loop - a new rule, a correction, a lesson - goes into this file, its case into `BACKGROUND.md`, never into memory: memory is one machine's and one agent's, and Codex and other sessions never see it. (background: `BACKGROUND.md`, workflow.9.afterlastcommit.4)
- **9.5** `/learnings` is proposed after the plan's last commit, never mid-plan to make room in the context: a long session goes on, its state kept in `tests/work/<issue>/notes.md`. (background: `BACKGROUND.md`, workflow.9.afterlastcommit.5)

*Where these come from: `BACKGROUND.md`, workflow.9.afterlastcommit.*

## A. Agents in the loop

- **A.1** A survey, an analysis or a review is split across agents when one would take over about 7 minutes and the parts read mostly different things in about equal shares; under that it runs as one, and the message says why. One agent's time is judged from past runs of the kind: a plan or commit review 4 to 8 minutes. (background: `BACKGROUND.md`, workflow.A.agents.1)
- **A.2** Before starting or resuming two or more agents for one step, say what each does, why it needs an agent of its own, and each one's projected token cost; the owner's yes covers that step alone. A projection is taken from what agents of the kind cost before. (background: `BACKGROUND.md`, workflow.A.agents.2)
- **A.3** Agents at once each get a folder of their own under the scratchpad. (background: `BACKGROUND.md`, workflow.A.agents.3)
- **A.4** An agent's report is saved whole the moment it arrives; a summary goes beside it, never in its place. It is kept under tests/work/, and added to its doc as a tab of its own. (background: `BACKGROUND.md`, workflow.A.agents.4)
- **A.5** A security review is briefed as a defensive one: each weakness by its class and place, no steps of an attack. (background: `BACKGROUND.md`, workflow.A.agents.5)
- **A.6** A reviewer's brief says: every command under a time limit, and stop only processes it started, by process id. (background: `BACKGROUND.md`, workflow.A.agents.6)

*Where these come from: `BACKGROUND.md`, workflow.A.agents.*
