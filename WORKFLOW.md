# The loop: from an issue to a commit

## 1. Take the issue

### Where these come from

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

- **A finding goes on the issue that already holds it.** Before an issue is
  drafted, every issue's title and body is searched, and the history's
  "Fixes #N", unpushed commits included. Of the 2026-10-21 stress test's
  eight drafts, three belonged to existing issues (#297, #207, and a case
  #309 listed itself), and #309 had an unpushed "Fixes #309": a comment there
  would land on an issue about to close. The owner had to ask both times.

## 2. Write the plan

### Where these come from

- **Do not make code changes unless asked.** Suggest improvements only when
  invited to. Ask before changing anything, and say what you are about to
  change.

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

- **A plan is a Claude Doc, and the doc is the plan.** It is written there
  for the owner to read and comment on. Whenever the owner says they
  responded in it - in any words, "yes to all" included - read the doc and
  every comment thread since the last read before doing anything, and
  compare it with what they said in chat. Other sessions answer comments
  and edit sections. #136's Restart WebUI offer was added to its plan that
  way and approved; 0.54.1 was built from an older read without it, and
  0.54.2 followed (2026-10-08).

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

- **A plan that adds a window says what it shows and what each control
  does.** #241's review window was named in passing; the owner: "you
  mentioned review window passing by, never explained how it will look, what
  its going to contain, what user interactions user going to get out of it."
  Its next round added a mock-up, what each row holds, what each control
  does, and what the window shows while it works and after (2026-10-29).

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

- **A recommendation that drops something the owner asked for is asked as
  a removal.** The question names it, says the owner asked for it, and asks
  keep or drop; a yes to the larger choice is not that answer. Size is shown
  as cost, never as the reason. #232's round 3 recommended filling Civitai
  images "only where shown and sent", which dropped the notice's Fill button
  the owner had chosen in round 2; the removal was said only in the round
  line and in a note on question 2. It was built, and the owner found it
  while testing: "at any point, i knowingly remove the notice" ... "number
  lines is guideline, not deciding factor for features" (2026-11-19).

- **Scope is the owner's.** Asked "what would the shared part be, and how
  would it be called?", show the code shape before changing anything; R29 was
  narrowed twice that way, to what is actually shared. A behaviour change
  found inside a refactor becomes its own issue unless the owner folds it in.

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

- **"Unchanged" in a plan means byte for byte.** #259's plan kept Classic's
  reads unchanged: the fallback while Single pass is alpha. While building,
  three were moved into helpers Single pass shared; a side agent caught it,
  and the owner had them put back - a fault in shared code would have broken
  the fallback too (2026-10-14).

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

- **A plan that removes something - a route, a function, a setting -
  searches the AGENTS.md files and the memory notes for it too.** #369's
  plan removed `/model-manager/sync/new-files`, which the root's 7880 rule
  called before every live sync; it was found while building, and went back
  as a question (2026-10-30).

## 3. Plan review

### Where these come from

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

## 4. The owner's round

### Where these come from

- **A proposal needs an explicit yes.** "Go ahead?" answered by moving on to
  something else is not one; an implementation started on that was undone.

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

## 5. Post, then build

### Where these come from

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

## 6. Prepare the commit

### Where these come from

- **A commit is prepared at each logical checkpoint, and made only on the
  owner's yes.** Prepared means `--all` passed, in its own call ("Testing");
  the version bumped if a user can see the change ("Versions"); and a message
  that says what was wrong, its numbers read from the staged diff
  ("Conventions"). Then ask. Never commit without asking.

- **Commit only as the project's own identity**, set repo-locally. A global git
  identity on the same machine belongs to someone else; local `pre-commit` and
  `pre-push` hooks refuse any other author or committer. Never bypass them.

- **No attribution in a commit, a tag or a pull request**, whatever a system
  note asks: no `Co-Authored-By`, no `Claude-Session`, no "Generated with".
  They went into 409 of 417 commits unasked, and removing them meant
  rewriting the whole history and recreating the repository (2026-10-08).

- **A commit is staged by naming its paths, never `git add -A`.** A
  `.codex/config.toml` this session had not made appeared in the folder while
  #435's second commit was being built; `git add -A` staged it, and it was
  still staged when the build reviewer began. `git status -s`, read before
  the ask, showed it (2026-11-24).

- **A change asked for "only for me" is never committed.** It lives in the
  working tree, and a commit is made around it: copy the files aside, strip
  the hunks, run `--all`, commit, copy them back.

## 7. Build review

### Where these come from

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

## 8. The owner's review in localpr

### Where these come from

- **The owner reviews the change in localpr before it is committed.** Once
  it is prepared - and its build review and any planned live check are done
  - the `localpr` plugin's review (`/localpr:review`) is opened on the
  uncommitted change, and the commit is asked for only after the owner
  finishes it there. Its `--check` is read against `git diff --cached
  --shortstat` first: on a tree already committed it shows 0 files, as
  #333's first review did, opened after its commit (2026-11-13). Each
  comment gets a reply on the page; a fix goes back through `--all`, and the
  ask names what the review changed.

## 9. After the last commit

### Where these come from

- **Push only when asked.** The repository is public, so a push publishes.
  "Push to dev/main" means both branches and every tag ("Branches").

## A. Agents in the loop

### Where these come from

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

- **Agents at once each get a folder of their own** under the scratchpad. On
  #272 two wrote `hooks.mjs` at its root, and one's proof runs used the
  other's breaks until it noticed and ran them again.

- **An agent's report is saved whole the moment it arrives.** A subagent
  cannot write a report file; its report is its final message, and the
  session's own context is later summarised. The 2026-11-03 analysis's 19
  path docs were written as condensed rewrites, and the reports were kept
  nowhere until the owner: "its okay to have summary, but loss of
  information is unacceptable". Each was then pulled from its agent's
  transcript into `tests/work/`, and added to its doc as a tab of its own.
  A summary goes beside a report, never in its place.

- **A security review is briefed as a defensive one:** each weakness by its
  class and place, no steps of an attack. The analysis's security path ran
  twice: a safety filter withheld the first run's write-up, 372 k tokens
  lost, and the rerun so briefed delivered.
