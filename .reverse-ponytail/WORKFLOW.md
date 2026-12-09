# Local workflow

Core: 0.10.0, the copy in `core/WORKFLOW.md` beside this file, with its changelog `core/CHANGES.md`.

This file holds this project's own rules and the values of the core's settings and adapters. The copy of the core is replaced whole with each new core version and never edited: a change to the loop is made here ([rule.loopchange](core/WORKFLOW.md#rule.loopchange)). A rule of this project's own opens with its key, `localrule.<number>.<name>`, as [rule.keys](core/WORKFLOW.md#rule.keys) says, under the step it belongs to; where it learned from a case, a "Where these come from" under the step's rules keeps the case.

## Settings

The values a tool reads are in `settings.json` beside this file, and this machine's own in `settings.local.json`, which git ignores; the lines below say which, and why where it matters. The rest are written here. A setting still to be written is asked of the owner when a step first needs it, never guessed, and the answer is written into its line.

- Full test run ([adapter.testrun](core/WORKFLOW.md#adapter.testrun)): in `settings.json`, `adapters.testrun`.
- Owner's review ([adapter.review](core/WORKFLOW.md#adapter.review)): the owner reviews the staged change their own way, in a tool they start themselves or by reading it: the agent asks them to, with the commit message quoted whole, and waits for their word. A tool the owner names is read up from its own instructions, and how it goes is written here.
- Plan doc ([rule.plandoc](core/WORKFLOW.md#rule.plandoc)): in `settings.json`, `adapters.plandoc`, one for each agent.
- Commands ([setting.commands](core/WORKFLOW.md#setting.commands)): plain `git` and `gh`, unless `settings.json` names others in `commands`; this machine's own spellings in `settings.local.json`.
- Live check ([adapter.livecheck](core/WORKFLOW.md#adapter.livecheck)): to be written: what is started, and where a bug's failure is seen before its fix and gone after it.
- Labels ([setting.labels](core/WORKFLOW.md#setting.labels)): to be written: the types and areas a new issue gets, the labels for the next release's work and for the shortlist after it, and the two for an issue that does not reproduce.
- Platforms ([setting.platforms](core/WORKFLOW.md#setting.platforms)): to be written: the versions, programs and agents the project supports.
- Commit size ([setting.commitsize](core/WORKFLOW.md#setting.commitsize)): to be written: the size a commit aims for, tests included, and the size past which a plan says why it cannot be cut further.
- Repository ([setting.repository](core/WORKFLOW.md#setting.repository)): to be written: the GitHub repository issues and plans go to, and the account that posts.
- Versioning ([setting.versioning](core/WORKFLOW.md#setting.versioning)): to be written: the files that hold the version, when a commit raises it, and which versions are tagged.
- Work folder ([setting.workfolder](core/WORKFLOW.md#setting.workfolder)): to be written: the git-ignored folder for files set aside, trees, break scripts and agents' reports.
- Branches ([setting.branches](core/WORKFLOW.md#setting.branches)): to be written: the branch work is done on, where each push goes, what is never pushed, whether tags go with a push, and the branch an outside pull request's base is changed to.

## 1. Take the issue

## 2. Write the plan

## 3. Plan review

## 4. The owner's round

## 5. Post, then build

## 6. Prepare the commit

## 7. Build review

## 8. The owner's review

## 9. After the last commit

## A. Agents in the loop
