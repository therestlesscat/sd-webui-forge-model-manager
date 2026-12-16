# Local workflow's backgrounds: sd-webui-forge-model-manager

The cases this project's local rules were learned from, under the local workflow's step headings. No session loads this file: a local rule learned from a case ends with a pointer here, and an agent reads it as needed.

A bullet that opens with a rule's key alone is from reverse-ponytail's draft of this local workflow (reverse-ponytail#3), each naming the rule of model-manager's `WORKFLOW.md` it came from; localrule.1's and localrule.8's end with a sentence added when this file was written, dated 2026-12-09. A bullet under an italic line is as it stood in this repository's `BACKGROUND.md`, word for word but for its bold title, which now opens with the key, and under an italic line naming where and when it was learned; "this rule" in one is the rule of the `WORKFLOW.md` this file replaced that the local rule came from.

<a id="background.loop"></a>

## The loop

### Where these come from

- **[localrule.1.agentsmd](WORKFLOW.md#localrule.1.agentsmd): where the rest is.** model-manager's WORKFLOW.md opened by naming where the rest of the project's knowledge is kept. The core's opening says it for any project; the places that are this project's own stay here. In the move of 2026-12-09 the rule kept only what the core's opening does not say.

<a id="background.settings"></a>

## Settings

### Where these come from

*Moved from the root `AGENTS.md`, 2026-12-13:*

- **[setting.branches](core/WORKFLOW.md#setting.branches): `dev` and `main` in one push, with every tag.** Until 2026-12-13 the root `AGENTS.md` held this as two rules of its own, branch.4 and branch.5, which repeated the Branches setting; they were removed there, and their cases are here. A release on `main` alone leaves every `dev` install behind and told of nothing; on `dev` alone, new installs miss it and its issues stay open. Pushes of the branches alone left 52 tags local (v0.44.0-v0.48.6), pushed apart later: the tags are lightweight, so `--follow-tags` leaves them behind.

<a id="background.takeissue"></a>

## 1. Take the issue

### Where these come from

- **[localrule.2.librarycases](WORKFLOW.md#localrule.2.librarycases): a library's cases and its ids.** model-manager's rule 1.7 asked an issue for how many cases one library has, and had its draft searched for ids, as an issue names no image, model or version from the owner's library. Both are this project's; the core's [rule.issuetext](core/WORKFLOW.md#rule.issuetext) keeps the rest of that rule for any project.

<a id="background.writeplan"></a>

## 2. Write the plan

### Where these come from

- **[localrule.3.pageui](WORKFLOW.md#localrule.3.pageui): the page.** model-manager's rules 2.6 and 2.9 named its UI as a page and a window, its actions as the page shows them, and asked for mock-ups the owner can press on the WebUI's own stylesheets. The core names UI and actions for any project; the page and its stylesheets are this project's.

- **[localrule.4.livedata](WORKFLOW.md#localrule.4.livedata): the live database.** model-manager's rule 2.3 named the live database among a plan's costs. The core names data already stored, for any project; the live database is this project's.

*Learned on #481, 2026-12-08:*

- **[localrule.11.yesno](WORKFLOW.md#localrule.11.yesno): a yes-or-no question is worded once.** On #481's follow-up 2 (2026-12-08) a question's heading asked "Should the NSFW switch and the level picks also wait for Apply?" and its numbered line "leave them drawing at once?", recommending leaving them. The owner answered "3 no", which meant the opposite under each; it was asked again, and the owner: "no apply for nsfw switches".

*Learned on #485, 2026-12-09:*

- **[localrule.12.boxwidth](WORKFLOW.md#localrule.12.boxwidth): "may be cut" was every choice.** #485's plan put the Uploaded button in the toolbar's 150 px rule and said "'Uploaded (Last ~1.5 years)' may be cut, which the probe measures", and three plan reviews passed it. The probe, run while building commit 4, found 107 px for the text and every choice wider: "Uploaded (Last ~30 days)" 157 px, "(Last ~12 months)" 176, even "(All time)" 120. Order's choices are cut too, all but Shuffled. The owner kept 150 px: "1 A, but open issue to custom widths for buttons based on window width" (#486).

*Learned on #478, 2026-12-11:*

- **[localrule.17.letteredoptions](WORKFLOW.md#localrule.17.letteredoptions): options lettered.** #478's first round asked nine questions, each naming its options in words. The owner: "none of questions have A/B/C set for options i can easily pick, i have to type whole option name". Every option was lettered in the next write, and the answers came back as letters and "ar": Q1 B, Q6 B, the rest ar.

- **[localrule.18.removedguard](WORKFLOW.md#localrule.18.removedguard): the clear also hid the button.** #476 removed the `previousPlace.clear()` that each tile tab's `reload()` and `goBack()` made, so ↓ Back to image is kept through a grid starting again. The clear had also hidden the button while a search of the old grid waited on its part; with it gone, a press over the new grid was taken as Stop ("Stopped looking for the image you left.", nothing found). The plan was on the short path, with no plan review; the build review found it (its finding 4), a probe confirmed it, and it became a change to the posted plan while building: the owner chose B, `seekingView` in `previous_position.mjs`, and a second comment on the issue (0.101.3).

*Learned on #387, 2026-12-12:*

- **[localrule.20.splitcheck](WORKFLOW.md#localrule.20.splitcheck): the second half could not fail first.** #387's plan marked its page checks 18-19 "fails first" and its commit table put the Civitai Browser's half of them in commit 2. The badge's tooltip they read is drawn by one function both tabs share, shipped in commit 1, so in commit 2 they passed on the code before it. The build review ran them on the commit's parent (pass) and grandparent (fail); the commit's ask and the issue's second comment called them guards. Proposed for core: reverse-ponytail#54.

*Learned on #494, 2026-12-12:*

- **[localrule.21.movesearch](WORKFLOW.md#localrule.21.movesearch): the check read by id.** #494 swapped two filters between the visible row and Advanced filters, and its plan named the checks it found by the filters' labels: `toolbar_test` and `sfw_filter_test`. Before the change nine suite files named the four moved ids (`git grep -l <id> HEAD~1 -- tests`); among them `size_filter_test` compared Base Model's place in the Advanced row by its id, found it gone, and held true on the change and on the code before it. The build review found it; the check was reworded in the same commit and named in the issue's second comment. Proposed for core: reverse-ponytail#55.

*Learned on #495, 2026-12-13:*

- **[localrule.24.questionblock](WORKFLOW.md#localrule.24.questionblock): one shape for a question, an Answer line last.** #495's first round asked eight questions, each a heading, a paragraph with the case and its counts, lettered options with the recommendation marked, and a for and against table. The owner (2026-12-13): "i like this document question format, save it for future, but with minor fix, end of a question, add "Answer: " to my put my answer, otherwise i have to make space for it." Their answers had gone in as words typed onto the end of a question's last paragraph (" ar", " A") or as a new paragraph made for them.

- **[localrule.28.outsidecalls](WORKFLOW.md#localrule.28.outsidecalls): 4 requests became 1,500, said in a table of costs.** #492 had a large file asked for in pieces of 16 MB, where each connection had asked for one long part. The plan said it in one row of its costs - "A 24 GB checkpoint takes about 1,500 requests where it took 4" - and commit 2's message in half a sentence. The owner approved both, and learned it from a side note once the commit was built (2026-12-15): "wait what? i didnt realize we ask for pieces separately, i thought its still 4 pieces, but downloaded in memoery that way."

- **[localrule.29.othertools](WORKFLOW.md#localrule.29.othertools): is this industry standard.** Told why #492 asks for 16 MB pieces, with the project's own measurements, the owner (2026-12-15): "i need better evidence for this, is this industry standard, what other libs use this, if so, whats their config." Read from their source in one turn: boto3 8 MB, `hf_transfer` 10, Google Cloud Storage 32, s5cmd 50, rclone 64, pget 125, and aria2 the other way, with long ranges. The comparison also showed what the plan had missed: those tools wait longer on a refusal, and #492 then did.

- **[localrule.30.oldway](WORKFLOW.md#localrule.30.oldway): the old way was the way out.** #492's plan removed the code that fetched a file in parts in its fourth commit, and never asked. The owner, with the second commit built (2026-12-15): "we need to fallback to old download method if it keeps failing. we need a way to download file. old one downloaded files even with delay. we need that as fallback for sure." The fourth commit was dropped.

<a id="background.planreview"></a>

## 3. Plan review

### Where these come from

*Learned on #495, 2026-12-13:*

- **[localrule.25.answerswrite](WORKFLOW.md#localrule.25.answerswrite): a write of answers is no round.** #495's first round asked its questions; the owner answered them, and asked in chat for Hires fix and ADetailer drawn as tables. The agent announced the write as a second round, with a fresh review. The owner (2026-12-13): "why second round, i just answered questions, nothing else in plan changed." The answers needed none: each picked an option the first review had read. The tables were the one change outside the questions, about 40 lines already measured in the mock-up; asked, with the cost of the first review (279,150 tokens, 13 min 53 s), the owner chose to skip a review for them, and commit 1's build review read them against the Final. Proposed for core: reverse-ponytail#60.

<a id="background.postbuild"></a>

## 5. Post, then build

### Where these come from

- **[localrule.5.finalports](WORKFLOW.md#localrule.5.finalports): no ports.** model-manager's rule 5.1 left the ports out of a Final. The core's Final rule is the rest.

- **[localrule.6.library](WORKFLOW.md#localrule.6.library): the owner's library.** model-manager's rule 5.4 kept the owner's models, images and prompts, and Civitai's names for them, out of public text, and set where a path starts in a WebUI. The core keeps personal information and paths out for any project; the library and the WebUIs are this project's.

- **[localrule.7.playwright](WORKFLOW.md#localrule.7.playwright): Playwright.** model-manager's rule 5.14 asked for Playwright each time, as its `AGENTS.md` does. The core says when a live check runs, and how it runs is the project's.

- **[localrule.8.checkmodels](WORKFLOW.md#localrule.8.checkmodels): models by name.** model-manager's rule 5.17 named the models a check uses. The core names the files and whatever else a check uses. Its second sentence is the last clause of model-manager's rule 5.17, which the core's retention ledger reworded into the core's general "every value the step's outcome depends on"; the hash kinds and the model each matched version belongs to are this project's, and the move's plan review found them in no file (2026-12-09).

*Learned on #488, 2026-12-09:*

- **[localrule.13.foldissue](WORKFLOW.md#localrule.13.foldissue): a fold of an older bug still gets its own issue.** A Civitai mode bug was found after #480's commit, older than it (0.92.9): an image Civitai has no generation data for, asked by its id, was drawn with its Send enabled. The owner: "no fold it as new commit, this is simple 2 line change is it not?". Its plan was then drafted as a second comment on #480, as this rule's "unless the owner folds it in" read. Asked to post it there: "dont post it on 480, create new issue and post it there". It became #488, its plan posted on it and its commit saying "Fixes #488".

*Learned on #497, 2026-12-14:*

- **[localrule.27.artifacturls](WORKFLOW.md#localrule.27.artifacturls): no artifact links in public text.** #497's Final, written in its tab and waiting for the yes to post it, linked the plan's mock-up. The owner: "do not include artifact urls in any issue, as comment, as final doc, etc." The link was taken out before the Final was posted. Commit messages and changelog lines are the agent's reading of the "etc.", put to the owner in the learnings round. Proposed for core: reverse-ponytail#62.

<a id="background.preparecommit"></a>

## 6. Prepare the commit

### Where these come from

*Learned on #480 and #488, 2026-12-09:*

- **[localrule.14.fixeslast](WORKFLOW.md#localrule.14.fixeslast): "fixes" on the last line.** Both commits were prepared with "fixes #N" ending the first line, as 32 earlier commits since 2026-11-17 had it. The owner: "we usually put fixes as last line". 269 commits carry it as a line of their own. 039ade5 was reworded to 160b345 on the same tree, its tag moved, nothing pushed. "refs #N" sits in the first line in 68 commits and on a line of its own in 121; the owner said nothing of it.

*Learned setting up reverse-ponytail, 2026-12-09:*

- **[localrule.16.failingcheck](WORKFLOW.md#localrule.16.failingcheck): the checker was right.** Setup's block made `check_agents_files.py` fail the root `CLAUDE.md`, and the agent proposed widening the checker to allow it. The owner: "why do you think checker is the issue. you didnt write that, do you know why its written that way. may be whats written is correct, what you did something wrong". The checker's history (408c57a, 6476250) and the root `AGENTS.md` said why: a `CLAUDE.md` holds imports alone, since the root's once held text of its own that drifted and named three modules no longer there. The proposed change would also have left that `AGENTS.md` sentence contradicting the checker. The block was kept, as setup writes it, and the checker learned it in the move that followed.

*Learned on #494, 2026-12-12:*

- **[localrule.22.quotefromfile](WORKFLOW.md#localrule.22.quotefromfile): the quote was retyped.** #494's commit message was kept in `tests/work/i494/commit_msg.txt` and quoted to the owner written out again: its wrapping and one phrase ("no other box" for "no other group's box") differed from the file. Caught as the review started, the file was changed to the text quoted, so the commit carried the message the owner had read. Proposed for core: reverse-ponytail#56.

*Learned on #493, 2026-12-12:*

- **[localrule.23.breaklist](WORKFLOW.md#localrule.23.breaklist): two breaks taken as one.** #493's second round named, among its breaks, "no dispatched blur" and "`closeDropdown` always calling `blur()`". The first was run; the second was taken as the same, and the message to the owner said every planned break was caught but one that could not be. The build review ran the second on its own: it failed no check, as linkedom's own `blur()` fired the blur event whatever had the focus, so a `blur()` call and a handed blur looked alike to every suite. The harness's `blur()` was made a browser's, and the break then failed its check.

<a id="background.buildreview"></a>

## 7. Build review

### Where these come from

- **[localrule.31.latecode](WORKFLOW.md#localrule.31.latecode): a fallback no agent had read.** #492's second commit had its build review, and then got the owner's fallback and a longer wait for a busy server: 1,179 lines added where 937 were. The ask said that no agent had read them, and the commit was made. The third commit's review (2026-12-16; 218,458 tokens, 8 min 38 s) was asked to read the fallback too and found that a line down for a minute left its empty part files behind, so every later resume went the old way; that a stray part file was read as one of its parts; and that a Cancel pressed while it tried was lost. It also found a wrong file marked Complete, in code the second commit's own review had read.

<a id="background.afterlastcommit"></a>

## 9. After the last commit

### Where these come from

- **[localrule.9.learningfiles](WORKFLOW.md#localrule.9.learningfiles): where learnings go here.** model-manager's rule 9.3 named the files its learnings check and how its root `AGENTS.md` holds a lesson. The core's learnings rule is the rest.

*From the owner, during #470, 2026-12-07:*

- **[localrule.15.learningslast](WORKFLOW.md#localrule.15.learningslast): learnings after the last commit, not mid-plan.** During #470, 9
  replies proposed `/learnings`, 8 of them before the plan's last commit, to
  make room in a long session. The owner declined each time - "continue",
  "lets continue this session, whats next", "no, start 7 now" - and then
  asked: "then we do that now, why's youn suggest learnings in mid plan?"

*Learned on #495, 2026-12-13:*

- **[localrule.26.learningscommit](WORKFLOW.md#localrule.26.learningscommit): no review of a learnings round.** #495's learnings were written on the owner's yes, staged, and put to the owner's review in agent-review before their commit, as step 6 and step 8 would have a code commit. The owner (2026-12-13): "new local rule, there's no agent review or code review by me for learning changes. make changes, ask if i want to commit and commit if yes." #494's learnings had already been committed without the review on the owner's word.

<a id="background.agents"></a>

## A. Agents in the loop

### Where these come from

- **[localrule.10.agenttimes](WORKFLOW.md#localrule.10.agenttimes): times of past runs.** model-manager's rule A.1 gave its own runs' times for judging one agent's time. The core judges it from past runs of the kind, and its backgrounds hold the measurements. #495's four reviews (2026-12-13), one agent each, ran past the 8 minutes the rule then said: its plan review 13 min 53 s (279,150 tokens, 84 tool calls), round 3's plan review 7 min 1 s (268,303, 50), commit 1's build review 9 min 52 s (235,774, 38), and commit 2's 10 min 24 s (214,713, 33); the rule became 4 to 14 minutes. #492's four (2026-12-15 and 16), one agent each: its plan review took 23 min (about 235,000 tokens), and its build reviews 9 min (185,000), 17 min (223,000) and 8 min 38 s (218,458); the rule became 4 to 23.
- **[localrule.19.agentcopy](WORKFLOW.md#localrule.19.agentcopy): a copy that runs suites lives under `tests/work/`.** A build review on 2026-12-12 was briefed, as [rule.ownfolder](core/WORKFLOW.md#rule.ownfolder) says, to make its copy under the session's scratchpad in WSL's `/tmp`. Windows' `node.exe` started there, from `\\wsl.localhost\...`, and the suite threw `ERR_INVALID_FILE_URL_PATH` at its first `fileURLToPath(import.meta.url)`; the reviewer timed the suites with WSL's own node instead, whose times are not comparable with the runner's. Windows' Python was already known to fail the same way (`tests/AGENTS.md`).
