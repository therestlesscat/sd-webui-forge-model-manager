# Local workflow

Core: 0.12.0, the copy in `core/WORKFLOW.md` beside this file, with its changelog `core/CHANGES.md`.

This file holds this project's own rules and the values of the core's settings and adapters. The copy of the core is replaced whole with each new core version and never edited: a change to the loop is made here ([rule.loopchange](core/WORKFLOW.md#rule.loopchange)). A rule of this project's own opens with its key, `localrule.<number>.<name>`, as [rule.keys](core/WORKFLOW.md#rule.keys) says, under the step it belongs to; where it learned from a case, a "Where these come from" under the step's rules keeps the case.

This project keeps those cases in `WORKFLOW-BACKGROUND.md` beside this file, under the same step headings, and no session loads that file: an agent reads it as needed. A local rule learned from a case ends with a pointer there, and a new case is written there.

## The loop

- <a id="localrule.1.agentsmd"></a>**localrule.1.agentsmd:** The project's own files are the root `AGENTS.md`, for what spans the repository - the two WebUIs, the data, testing, versions, branches - and each folder's `AGENTS.md`, for the rules of its own code. Background: [the loop](WORKFLOW-BACKGROUND.md#background.loop).

## Settings

The values a tool reads are in `settings.json` beside this file, and this machine's own in `settings.local.json`, which git ignores; the lines below say which, and why where it matters. The rest are written here. A setting still to be written is asked of the owner when a step first needs it, never guessed, and the answer is written into its line.

- Full test run ([adapter.testrun](core/WORKFLOW.md#adapter.testrun)): in `settings.json`, `adapters.testrun`.
- Owner's review ([adapter.review](core/WORKFLOW.md#adapter.review)): agent-review.nvim, in Neovim. The owner is asked to type `/agent-review:review`; the agent then runs `agent-review start`, gives the owner the `OPEN` line exactly as printed, and never runs it itself, and waits with the `NEXT` command and `--timeout 3600`, in the background, one wait at a time. Each comment in a batch gets its reply as the batch file says. A finished review shows as `EVENT finish`, and the commit follows it ([rule.commitonyes](core/WORKFLOW.md#rule.commitonyes)); a wait that ended with no event is no review. `agent-review start --base <ref>` diffs from the merge-base of that ref and HEAD, so a base made on top of HEAD shows the whole change ([rule.partreview](core/WORKFLOW.md#rule.partreview)).
- Plan doc ([rule.plandoc](core/WORKFLOW.md#rule.plandoc)): in `settings.json`, `adapters.plandoc`, one for each agent.
- Commands ([setting.commands](core/WORKFLOW.md#setting.commands)): plain WSL `git` for commits and pushes, as `origin` goes through an SSH host alias only WSL's ssh has; Windows' `git.exe` only to read a Windows checkout's state, whose line endings WSL's git reads as changes; gh as Windows' `gh.exe`, always given `--repo`, as it cannot tell the repository from `origin`. This machine's spellings are in `settings.local.json`.
- Live check ([adapter.livecheck](core/WORKFLOW.md#adapter.livecheck)): on the WebUI at port 7880, its own copy of the extension, which a change reaches as the root `AGENTS.md`'s env.6 says; downloads or other writes only as the owner names them; Playwright asked each time ([localrule.7.playwright](#localrule.7.playwright)).
- Labels ([setting.labels](core/WORKFLOW.md#setting.labels)): the types `bug`, `enhancement` and `code-refactor`, and an area; `next` for the next release's work and `backlog` for the shortlist for the weeks after; `investigate` and `low-priority` for an issue that does not reproduce.
- Platforms ([setting.platforms](core/WORKFLOW.md#setting.platforms)): Forge Neo and the original Forge, as the root `AGENTS.md`'s "Two WebUIs" says; a plan's costs name the other WebUI. The agents: Claude Code and Codex.
- Commit size ([setting.commitsize](core/WORKFLOW.md#setting.commitsize)): 200 to 400 lines each with tests; over about 600, the plan says why it cannot be cut further.
- Repository ([setting.repository](core/WORKFLOW.md#setting.repository)): `therestlesscat/sd-webui-forge-model-manager`, posted to by the `therestlesscat` account, confirmed first. A doc tab posted as an issue is renamed "#N title".
- Versioning ([setting.versioning](core/WORKFLOW.md#setting.versioning)): as the root `AGENTS.md`'s "Versions" says: a version where a user can see the change or a bug is fixed, and a commit that carries one tagged `vMAJOR.MINOR.PATCH`. A commit put ahead of one already prepared moves its build: `version.json`'s `build` and its changelog line are read again from `git rev-list --count HEAD`, plus one, after each commit made before it.
- Work folder ([setting.workfolder](core/WORKFLOW.md#setting.workfolder)): `tests/work/`, git-ignored, agents' reports included; a commit's message, and text quoted to the owner, under `tests/work/<issue>/`.
- Branches ([setting.branches](core/WORKFLOW.md#setting.branches)): as the root `AGENTS.md`'s "Branches" says: work is committed on `dev`; `main` is the default branch, never pushed without `dev`: whenever it is updated, `dev` goes to the same commit in the same push, with every tag (`git push origin dev dev:main --tags`), and "push to dev/main" means both branches and every tag; `rc` is pushed first to try a release, and an outside pull request's base is changed to it; the commits to go are listed first with `git log origin/dev..dev`, with author and committer.

## 1. Take the issue

- <a id="localrule.2.librarycases"></a>**localrule.2.librarycases:** An issue also says how many cases one library has; before its draft is shown, it is searched for ids ([rule.issuetext](core/WORKFLOW.md#rule.issuetext)). Background: [step 1](WORKFLOW-BACKGROUND.md#background.takeissue).

## 2. Write the plan

- <a id="localrule.3.pageui"></a>**localrule.3.pageui:** A plan names actions as the page shows them ([rule.plainwords](core/WORKFLOW.md#rule.plainwords)). Any mock-up of a page change ([rule.mockup](core/WORKFLOW.md#rule.mockup)) is one the owner can press - the control working, a switch for each open choice - on the stylesheets the WebUI loads. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.4.livedata"></a>**localrule.4.livedata:** The data already stored that a plan's costs name ([rule.plancontents](core/WORKFLOW.md#rule.plancontents)) is the live database. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.11.yesno"></a>**localrule.11.yesno:** Adds to [rule.questions](core/WORKFLOW.md#rule.questions): a yes-or-no question is worded once - its heading, its table and its numbered line asking the same way round - so "no" has one meaning. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.12.boxwidth"></a>**localrule.12.boxwidth:** A plan that puts words into a box of fixed width says which of them fit, measured: each choice's text against the box's room, in headless Edge on the WebUI's stylesheets (root `AGENTS.md`, theme.12), before the plan goes out. Never "the longest may be cut". Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.17.letteredoptions"></a>**localrule.17.letteredoptions:** Adds to [rule.questions](core/WORKFLOW.md#rule.questions): a question that offers options letters each - A, B, C - with the recommended one marked, so the owner answers with a letter as [rule.shortanswers](core/WORKFLOW.md#rule.shortanswers) reads it; a question with no options is asked yes or no. Proposed for core: reverse-ponytail#52. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.18.removedguard"></a>**localrule.18.removedguard:** Adds to [rule.newlyallows](core/WORKFLOW.md#rule.newlyallows), which reads a reviewer's fix: a plan that removes a clear, a hide or a disable - on the short path too - lists what the person can then do in the states it kept out of reach, each traced through the code that runs there, before the plan is asked for. Proposed for core: reverse-ponytail#53. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.20.splitcheck"></a>**localrule.20.splitcheck:** Adds to [rule.plancontents](core/WORKFLOW.md#rule.plancontents) and [rule.commitsize](core/WORKFLOW.md#rule.commitsize): a check whose halves land in different commits fails first only in the commit that ships the code it reads; in a later commit it is a guard, and the plan's commit table says which. Proposed for core: reverse-ponytail#54. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.21.movesearch"></a>**localrule.21.movesearch:** Adds to [rule.removesearch](core/WORKFLOW.md#rule.removesearch): a plan that moves something - a control, a function, a setting, a file - to another place searches the suites for it by every name a check can use - its id, its label, its path - and reads each check that finds it, listing it among the plan's changed checks or its guards. Proposed for core: reverse-ponytail#55. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).
- <a id="localrule.24.questionblock"></a>**localrule.24.questionblock:** Adds to [rule.questions](core/WORKFLOW.md#rule.questions), [localrule.17.letteredoptions](#localrule.17.letteredoptions) and [rule.forandagainst](core/WORKFLOW.md#rule.forandagainst): a plan doc's question is one block, in this order: a `###` heading with its number and its subject; a paragraph giving its terms, why they matter, the concrete case and the counts behind it; the options as bullets, each opening with its letter in bold, the recommended one `**A (recommended):**`; the for and against table, a label column (For, Against, How complex) and at most two option columns, a third option in a second table with the same rows; a fact the choice turns on, in a paragraph under the table; and last a paragraph of its own, `Answer: `, for the owner to type after. Each later write carries the typed answer over on that line, and the Final's Decided list takes the place of the block. Background: [step 2](WORKFLOW-BACKGROUND.md#background.writeplan).

## 3. Plan review

## 4. The owner's round

## 5. Post, then build

- <a id="localrule.5.finalports"></a>**localrule.5.finalports:** A Final ([rule.finaltab](core/WORKFLOW.md#rule.finaltab)) names no ports. Background: [step 5](WORKFLOW-BACKGROUND.md#background.postbuild).
- <a id="localrule.6.library"></a>**localrule.6.library:** Public text ([rule.publictext](core/WORKFLOW.md#rule.publictext)) holds nothing of the owner's library by id, name or file, and no prompt; a measurement of Civitai names no model. Changes rule.publictext's path: a path starts inside a WebUI's folder, the WebUI named in words, not inside the repository. Background: [step 5](WORKFLOW-BACKGROUND.md#background.postbuild).
- <a id="localrule.7.playwright"></a>**localrule.7.playwright:** Playwright is asked each time (`AGENTS.md`), for a live check ([rule.livebefore](core/WORKFLOW.md#rule.livebefore)) as for any other. Background: [step 5](WORKFLOW-BACKGROUND.md#background.postbuild).
- <a id="localrule.8.checkmodels"></a>**localrule.8.checkmodels:** Steps for the owner's own check ([rule.ownercheck](core/WORKFLOW.md#rule.ownercheck)) name the models as well as the files. What a step on the owner's own data will show is read first, read-only, from that case's data: every hash kind each file matches, and which model each matched version belongs to. Background: [step 5](WORKFLOW-BACKGROUND.md#background.postbuild).
- <a id="localrule.13.foldissue"></a>**localrule.13.foldissue:** Narrows the "folded in" of [rule.samefault](core/WORKFLOW.md#rule.samefault): an older problem the owner folds in as a commit of its own is built now, and still gets an issue of its own: its plan is posted there, never on the issue in hand, and its commit fixes it. Background: [step 5](WORKFLOW-BACKGROUND.md#background.postbuild).

## 6. Prepare the commit

- <a id="localrule.14.fixeslast"></a>**localrule.14.fixeslast:** Adds to [rule.messagepublic](core/WORKFLOW.md#rule.messagepublic), whose commits end with a line of their own naming the issue: "Fixes #N" is never in the message's first line. Background: [step 6](WORKFLOW-BACKGROUND.md#background.preparecommit).
- <a id="localrule.16.failingcheck"></a>**localrule.16.failingcheck:** A check that fails on the change is read before it is blamed: the rule it enforces, from its own text and the agents files' rule it backs, and why it was written, from its history (`git log` on it). A change to the check is proposed only after that, naming the rule it enforces and why the change, not the check, is wrong about it. Proposed for core: reverse-ponytail#45. Background: [step 6](WORKFLOW-BACKGROUND.md#background.preparecommit).
- <a id="localrule.22.quotefromfile"></a>**localrule.22.quotefromfile:** Adds to [rule.quotewhole](core/WORKFLOW.md#rule.quotewhole): text put to the owner from a file - a commit message, a comment to post - is printed from that file in the turn that quotes it, and quoted as printed; a change to the text is made in the file, then printed again. Proposed for core: reverse-ponytail#56. Background: [step 6](WORKFLOW-BACKGROUND.md#background.preparecommit).
- <a id="localrule.23.breaklist"></a>**localrule.23.breaklist:** Adds to [rule.breaks](core/WORKFLOW.md#rule.breaks) and [rule.namebreaks](core/WORKFLOW.md#rule.namebreaks): the breaks run are the plan's list, one to one, each run on its own; a break the plan names and that was not run is said not run in the ask, never counted as caught with another. Proposed for core: reverse-ponytail#57. Background: [step 6](WORKFLOW-BACKGROUND.md#background.preparecommit).

## 7. Build review

## 8. The owner's review

## 9. After the last commit

- <a id="localrule.9.learningfiles"></a>**localrule.9.learningfiles:** A learnings round ([rule.learnings](core/WORKFLOW.md#rule.learnings)) also checks `BACKGROUND.md` and `tests/README.md`. An item for the root `AGENTS.md` is a numbered rule line, and its case, where it has one, goes in `BACKGROUND.md` under the same number. Background: [step 9](WORKFLOW-BACKGROUND.md#background.afterlastcommit).
- <a id="localrule.15.learningslast"></a>**localrule.15.learningslast:** The learnings round ([rule.learnings](core/WORKFLOW.md#rule.learnings)) is proposed after the plan's last commit, never mid-plan to make room in the context: a long session goes on, its state kept in `tests/work/<issue>/notes.md`. Background: [step 9](WORKFLOW-BACKGROUND.md#background.afterlastcommit).

## A. Agents in the loop

- <a id="localrule.10.agenttimes"></a>**localrule.10.agenttimes:** One agent's time ([rule.splitagents](core/WORKFLOW.md#rule.splitagents)): a plan or commit review takes 4 to 8 minutes. Background: [step A](WORKFLOW-BACKGROUND.md#background.agents).
- <a id="localrule.19.agentcopy"></a>**localrule.19.agentcopy:** Adds to [rule.ownfolder](core/WORKFLOW.md#rule.ownfolder) and [rule.offlinecopy](core/WORKFLOW.md#rule.offlinecopy): an agent's copy that runs suites is made under `tests/work/<its own folder>/`, not the scratchpad, as Windows' Python and `node.exe` cannot run a suite from WSL's `/tmp` (`tests/AGENTS.md`); the brief says so. Background: [step A](WORKFLOW-BACKGROUND.md#background.agents).
