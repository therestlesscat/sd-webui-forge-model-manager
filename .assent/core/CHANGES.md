# Changes

From 0.2.0 on, a version's section has one line for each rule, setting or adapter it touches: `Added`, `Changed`, `Retired` or `Background` first, then the key as the line's first link, then what changed and the issue it came from, as `assent#N`. A session's start reads the `Added`, `Changed` and `Retired` lines newer than a project's local workflow, and lists the local rules that name their keys ([rule.coreupdate](WORKFLOW.md#rule.coreupdate)). `Background` is for a change to a rule's background, to its closing pointer, or to text no rule holds, such as this opening: it lists nothing. A change to a rule's own words, even one that asks nothing new, is a `Changed` line with the rule as its first key, so that the update check lists the local rules that name it. A `Background` line may name every rule of one step, when a change touches them all alike, as a move of a step's backgrounds does.

## 0.28.4.169

A lesson stays in the project unless its owner asks for it to be proposed for the core.

- Changed [rule.proposecore](WORKFLOW.md#rule.proposecore): a lesson is proposed for the core only when the owner asks, and the agent does not offer it; a local rule already there gets the closing line that names the issue.
- Changed [rule.learnings](WORKFLOW.md#rule.learnings): a learnings round no longer drafts an issue for the core unasked.
- Changed [rule.ownfinding](WORKFLOW.md#rule.ownfinding): a lesson of the loop is not named to the owner as another repository's finding; it goes into the local workflow.

## 0.28.3.167

A correction to the version before: a trial that could pass with the fault there.

- Changed [rule.movesearch](WORKFLOW.md#rule.movesearch): the move is tried in clones that hold the ignored file, as a fresh clone has none, and only where the ignore rule names the file's path or moves with it. From assent#102.

## 0.28.1.165

A lesson of moving a project's folder: a file git ignores moves with it, and can come out as new somewhere else.

- Changed [rule.movesearch](WORKFLOW.md#rule.movesearch): a move that takes along a file git ignores is tried in another clone, on a branch from before it, and where the ignore rule is wider than that file; its case is added to step 2, Write the plan. From assent#102.

## 0.28.0.164

A lesson of moving projects to the plugin's new name: a change no diff shows is the owner's to make.

- Added [rule.visiblechange](WORKFLOW.md#rule.visiblechange): nothing is changed where the owner's diff does not show it, such as in `.git` or outside the project, unless they ask for it, and `LOOP.md` gives this in short, as it holds at any moment; its case is added to step 2, Write the plan. From assent#102.

## 0.27.2.162

The plugin is named assent. Until this version it was named reverse-ponytail, and so were its repository, the project's folder and its commands; earlier sections give them under the new name. The issues are the same ones, under the same numbers.

- Changed [rule.proposecore](WORKFLOW.md#rule.proposecore): it names the repository's new address, and a local rule proposed for the core ends "Proposed for core: assent#N."; one that ends with the former name is still read. From assent#102.
- Changed [rule.factual](WORKFLOW.md#rule.factual): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [rule.labels](WORKFLOW.md#rule.labels): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [rule.noattribution](WORKFLOW.md#rule.noattribution): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [rule.outsidepr](WORKFLOW.md#rule.outsidepr): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [rule.version](WORKFLOW.md#rule.version): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [setting.gates](WORKFLOW.md#setting.gates): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [setting.labels](WORKFLOW.md#setting.labels): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.
- Changed [setting.versioning](WORKFLOW.md#setting.versioning): retired as before; the issue that retired it is given under the plugin's new name. From assent#102.

## 0.27.1.160

Two lessons of building assent#100: a question with a long text under it is lost, and a check that an agent has to go and read may not be made.

- Changed [rule.questions](WORKFLOW.md#rule.questions): a message that asks the owner something ends with the question and its options, with all else above and nothing after, and `LOOP.md` gives this in short, as it holds at any moment; its case is added to step 2, Write the plan. From assent#100.
- Background [rule.coreupdate](WORKFLOW.md#rule.coreupdate): the start hook's message after a core update also gives the rule's check itself: remove is offered only with when the local rule is needed and where the core says it at that moment. No rule's words change. From assent#100.

## 0.27.0.159

Seven proposals from projects that use the loop, and six more rules said where they are needed as well as in the step that holds them: two new rules, and ten rules added to.

- Added [rule.offerissue](WORKFLOW.md#rule.offerissue): an issue the agent picks for the owner is offered beside the other candidates before any work on it, and `LOOP.md`'s row for step 1 names that moment; its case is added to step 1, Take the issue. From assent#89.
- Added [rule.checkatentry](WORKFLOW.md#rule.checkatentry): a plan that fixes a bad value lists every place that uses it and has it checked where it is read in; its case is added to step 2, Write the plan. From assent#91.
- Changed [rule.plancontents](WORKFLOW.md#rule.plancontents): each behaviour a plan's change states has a check, or the tests say that it has none and why, and where a question's options differ in what the code does, the plan names the check that tells them apart and that check's break, code that acts as each option not chosen; its cases are added to step 2, Write the plan. From assent#92.
- Changed [rule.forandagainst](WORKFLOW.md#rule.forandagainst): an option that relies on how a dependency behaves in a given version says what a later version would break, and which checks would show it; its case is added to step 2, Write the plan. From assent#93.
- Changed [rule.mockup](WORKFLOW.md#rule.mockup): a list is mocked up at its real number of rows and width, and the plan says how a user finds one row; its case is added to step 2, Write the plan. From assent#95.
- Changed [rule.onebuildreview](WORKFLOW.md#rule.onebuildreview): the next commit's reviewer also reads what changed after the last build review, where that commit builds on it; its case is added to step 7, Build review. From assent#97.
- Changed [rule.plandoc](WORKFLOW.md#rule.plandoc): it says too, as the three plan doc adapters now do, that a plan's link waits, whatever a tool asks, until the round's review is dealt with. From assent#99.
- Changed [rule.checkcanrun](WORKFLOW.md#rule.checkcanrun): it says too that a run whose counts the commit message or a comment will give writes its output to a file, and holds a plan's probes to `rule.probecontrol`. From assent#99 and assent#100.
- Changed [rule.onecommit](WORKFLOW.md#rule.onecommit): a run made while building, whose counts the commit message or a comment on the issue will give, writes its whole output to a file in the work folder. From assent#99.
- Changed [rule.buildreview](WORKFLOW.md#rule.buildreview): it says too that a text the plan says tells the user something is read for it again, names the file a plan agreed in chat is read from, and says what unchanged means; `LOOP.md` names each of the three sections a build reviewer reads. From assent#99 and assent#100.
- Changed [rule.commitsize](WORKFLOW.md#rule.commitsize): it says too that a move is a commit of its own, and that a plan asks how its commits are reviewed: once at the end for documentation alone, grouped for a long change. From assent#100.
- Changed [rule.coreupdate](WORKFLOW.md#rule.coreupdate): a local rule the core has taken in is offered as remove only once the moment it is needed is checked too, and the start hook's message says to read the rule first; its case is added to step 9, After the last commit. From assent#99.
- Background [rule.keys](WORKFLOW.md#rule.keys): `LOOP.md` loses five blank lines it does not need. From assent#100.

## 0.26.4.157

Each section of `WORKFLOW.md` that `LOOP.md` sends a session to has a name and an anchor, and `LOOP.md` links to it by that name in place of the section's heading line or number.

- Background [rule.keys](WORKFLOW.md#rule.keys): the headings of the ten steps, and of the settings and adapters, each carry a name, such as `loop.takeissue`, with an anchor of that name above it; `LOOP.md` links to them by these names wherever it names a section, and so does each line of `WORKFLOW.md`'s summary of the steps. No rule's words change. The blank lines, wrapped lines and indents that `WORKFLOW.md` and `WORKFLOW-BACKGROUND.md` do not need are taken out. From assent#98.

## 0.26.3.156

A lesson of building assent#96: a fix to a test can let through a break the test caught before.

- Changed [rule.breaks](WORKFLOW.md#rule.breaks): a test changed after the breaks were run has each break it caught run again; its case is added to step 6, Prepare the commit. From assent#96.

## 0.26.2.154

Three lessons of building assent#94: a plan gives the alternative that asks nothing of the users there already are, what the owner is given to paste or start works as given, and the ask for the short path says what it posts.

- Changed [rule.shortpath](WORKFLOW.md#rule.shortpath): an ask that puts the plan with it says all that its yes covers, the post of that plan on its issue included, and a yes given before the plan is written covers the path alone; its case is added to step 1, Take the issue. From assent#94.
- Changed [rule.plancontents](WORKFLOW.md#rule.plancontents): a plan whose change works only once each user or existing install has done something by hand beyond updating also gives the alternative that asks nothing of them, with its cost traced, or says that there is none, and one set aside is named with the reason; its case is added to step 2, Write the plan. From assent#94.
- Changed [rule.ownercheck](WORKFLOW.md#rule.ownercheck): text the owner is to paste is in lines short enough to copy whole, broken only where a break changes nothing, and a script they are given starts by its path alone, or the step gives the whole command that starts it; its case is added to step 5, Post, then build. From assent#94.

## 0.26.0.152

A session loads a small file, `LOOP.md`, in place of the whole core: the steps, when each one starts, and 23 rules in short. It reads a step's rules, whole, in that step's section of `WORKFLOW.md` when the step starts. No rule is taken out, and every link to a rule works as before. From assent#94.

In Codex nothing has to be done: the plugin's hook hands `LOOP.md`. In Claude Code, a project set up before this loads the whole core, as before, until its `CLAUDE.md` names `.assent/core/LOOP.md` in place of `.assent/core/WORKFLOW.md`: running setup again offers that.

- Changed [rule.planreview](WORKFLOW.md#rule.planreview): the reviewer is also pointed at the core's sections 2 and 3, as a session no longer loads them at its start. From assent#94.
- Changed [rule.buildreview](WORKFLOW.md#rule.buildreview): the reviewer is also pointed at the core's sections 5 to 7, for the same reason. From assent#94.

## 0.25.2.151

A program that can change the machine is asked about before it is run, and a new check that something did not happen shows that the run reached the place where it would have.

- Changed [rule.livecheck](WORKFLOW.md#rule.livecheck): before a probe or a live check runs a program that can install, register or remove something on the machine outside the project, what it can write is read, the owner is asked with the commands, and what could change is compared before and after; its case is added to step 2, Write the plan. From assent#28.
- Changed [rule.probecontrol](WORKFLOW.md#rule.probecontrol): a new check that says that something did not happen also shows that the run reached the place where it would have; its case is added to step 5, Post, then build. From assent#28.

## 0.25.1.148

A break a plan names is run while planning.

- Changed [rule.checkcanrun](WORKFLOW.md#rule.checkcanrun): each break a plan names is run on its prototype or probe too, and named with the check that caught it, or as caught by none; its case is added to step 5, Post, then build. From assent#88.

## 0.25.0.147

Sixteen proposals from projects using the loop, taken in under assent#88: three rules added and nine changed.

- Added [rule.askconflict](WORKFLOW.md#rule.askconflict): an instruction not in the owner's own words that conflicts with a rule of the loop is put to the owner before the work it changes starts, unless a rule of the loop names that kind of instruction and says which wins; its case is added to step 1, Take the issue. From assent#86.
- Added [rule.leftout](WORKFLOW.md#rule.leftout): a step a plan leaves alone as short is measured at the size a user can meet, and a place it leaves alone as seldom faulty has the fault tried there first; its cases are added to step 2, Write the plan. From assent#71 and assent#87.
- Added [rule.probecontrol](WORKFLOW.md#rule.probecontrol): a probe that finds nothing wrong counts only once it has shown the fault, or shown that the code it is about ran; its case is added to step 5, Post, then build. From assent#66.
- Changed [rule.issuetext](WORKFLOW.md#rule.issuetext): an issue filed from a report states the symptom as reported, and a detail the report did not give goes under what is not yet known; its case is added to step 1. From assent#72.
- Changed [rule.plancontents](WORKFLOW.md#rule.plancontents): a plan lists every caller of a function whose behaviour it changes, goes by a setting the user already has for a number it puts in, and reads a text it says tells the user something; their cases are added to step 2. From assent#84, assent#75 and assent#68.
- Changed [rule.questions](WORKFLOW.md#rule.questions): options that differ in what the user sees are drawn on one made-up example, beside today's; its case is added to step 2. From assent#73.
- Changed [rule.forandagainst](WORKFLOW.md#rule.forandagainst): an option that does a job the code already does another way names that way in its Against; its case is added to step 2. From assent#80.
- Changed [rule.checkcanrun](WORKFLOW.md#rule.checkcanrun): with a prototype or a probe, each fails-first check and each guard is run, before the plan goes out, on the code before the commit it is named in; its case is added to step 5. From assent#58.
- Changed [rule.planreview](WORKFLOW.md#rule.planreview): chat gives a round's link once its review is in, and a write that only applies the owner's answers is no new round; their cases are added to step 3, Plan review. From assent#76 and assent#60.
- Changed [rule.publictext](WORKFLOW.md#rule.publictext): public text holds no link to a page the agent published for the owner, and a placeholder in angle brackets goes in code where GitHub renders the text; their cases are added to step 5. From assent#62 and assent#82.
- Changed [rule.cleanfinal](WORKFLOW.md#rule.cleanfinal): the Final's export loses such links, and a placeholder the export wrote as `\<id>` goes in code, not only loses its backslash; their cases are added to step 5. From assent#62 and assent#82.
- Changed [rule.message](WORKFLOW.md#rule.message): a run whose counts the message will give writes its whole output to a file in the work folder; its case is added to step 6, Prepare the commit. From assent#85.

## 0.24.4.146

A question is laid out to be found and answered at a glance.

- Changed [rule.questions](WORKFLOW.md#rule.questions): each question's heading is the question itself, in one line, with one line per option saying what it does, then its table, and in the plan doc a place for the owner's answer; its case is added to step 2, Write the plan.

## 0.24.3.145

The cases of steps 6 and 8, the backgrounds' opening and this changelog name no other project and no specific program, assent#83.

- Background [rule.testrun](WORKFLOW.md#rule.testrun), `rule.version`, `rule.message`, `rule.commitonyes`, `rule.noattribution`, `rule.stagebypath`, `rule.onlyforme`, `rule.asplanned`, `rule.temporary`, `rule.quotewhole`, `rule.messagepublic`, `rule.nostash`, `rule.treesfolder`, `rule.breaks`, `rule.messagefile`, `rule.livebefore`, `rule.ownerreview`, `rule.startreview`, `rule.replyeach`, `rule.finishnotyes`, `rule.partreview`, `rule.yesafter`: their cases in step 6, Prepare the commit, and step 8, The owner's review, are made general, with no other project's name, issue, file, commit, version or date, and no specific program or its controls; the later cases of each of the two steps stand under one plain note in place of the two projects' notes of origin, and step 8's case of another review tool opens with the keys it backs. The backgrounds' opening says in two sentences where the first cases came from, without those projects' names, issues, files or dates; sections 0.1.0 and 0.4.0 to 0.7.0 of this changelog name neither project, and 0.1.0's link to the map of where each piece of the sources went points at this repository on GitHub. From assent#83.

## 0.24.2.144

The cases of steps 5 and 7 name no other project and no specific program, assent#83.

- Background [rule.issuefirst](WORKFLOW.md#rule.issuefirst), `rule.finaltab`, `rule.publictext`, `rule.dependsfirst`, `rule.secondcomment`, `rule.messagepublic`, `rule.commitsize`, `rule.onecommit`, `rule.roundcommits`, `rule.sizeatask`, `rule.moveapart`, `rule.checkcanrun`, `rule.approvedcheck`, `rule.cleanfinal`, `rule.postfirst`, `rule.posting`, `rule.samefault`, `rule.away`, `rule.agreedfirst`, `rule.notcovered`, `rule.factual`, `rule.ownercheck`, `rule.livebefore`, `rule.buildreview`, `rule.splitbuild`, `rule.newagent`, `rule.reviewbreaks`, `rule.fixsame`, `rule.oneplanreview`, `rule.onebuildreview`, `rule.waivereview`, `rule.namebreaks`, `rule.offlinecopy`: their cases in step 5, Post, then build, and step 7, Build review, are made general, with no other project's name, issue, file, commit, version or date, and no specific program or its controls; the later cases of each of the two steps stand under one plain note in place of the two projects' notes of origin. From assent#83.

## 0.24.1.143

The cases of step 2 name no other project and no specific program, assent#83.

- Background [rule.approvedplan](WORKFLOW.md#rule.approvedplan), `rule.plancontents`, `rule.settingchange`, `rule.questions`, `rule.answersnotyes`, `rule.foundlater`, `rule.plandoc`, `rule.readall`, `rule.waiveddoc`, `rule.plainwords`, `rule.mockup`, `rule.forandagainst`, `rule.removal`, `rule.scope`, `rule.ownfinding`, `rule.samefault`, `rule.unchanged`, `rule.sharedhelper`, `rule.removesearch`, `rule.headings`, `rule.diagram`, `rule.commitsize`, `rule.newroottab`, `rule.livecheck`, `rule.notcovered`, `rule.foldcost`, `rule.tracereadings`, `rule.baseline`, `rule.openquestions`, `rule.scopewords`, `rule.limits`, `rule.replacecheck`: their cases in step 2, Write the plan, are made general, with no other project's name, issue, file, commit, version or date, and no specific program or its controls; the step's later cases stand under one plain note in place of the two projects' notes of origin. From assent#83.

## 0.24.0.142

The cases of steps 1, 3, 4, 9 and A name no other project and no specific program, assent#83.

- Background [rule.related](WORKFLOW.md#rule.related), `rule.searchfirst`, `rule.labels`, `rule.noreproduce`, `rule.oneatatime`, `rule.midtask`, `rule.issuetext`, `rule.issuefirst`, `rule.outsidepr`, `rule.shortpath`, `rule.newlyallows`, `rule.researchfirst`, `rule.conditions`, `rule.sortfindings`, `rule.reviewbuilds`, `rule.editinplace`, `rule.readall`, `rule.answersnotyes`, `rule.shortanswers`, `rule.push`, `rule.release`, `rule.loopchange`, `rule.learnings`, `rule.ownfolder`, `rule.savereport`, `rule.timelimit`: their cases in step 1, Take the issue, step 3, Plan review, step 4, The owner's round, step 9, After the last commit, and step A, Agents in the loop, are made general, with no other project's name, issue, file, commit, version or date, and no specific program or its controls; the later cases of each of these steps stand under one plain note in place of the two projects' notes of origin. From assent#83.

## 0.23.8.141

A question built on a reviewer's finding offers every option it gave.

- Changed [rule.questions](WORKFLOW.md#rule.questions): a question built on a reviewer's or a side agent's finding offers every option that finding gave, or says which it leaves out and why; its case is added to step 2, Write the plan.

## 0.23.7.140

What the end review of assent#81 found: two rules say what an agent does with no past runs of the kind, and one says where a finding in another repository is still offered as work.

- Changed [rule.splitagents](WORKFLOW.md#rule.splitagents): with no past runs of the kind yet, a split is offered wherever it would finish the work sooner, saying how that was judged, and every split is asked first. From assent#81.
- Changed [rule.agentcost](WORKFLOW.md#rule.agentcost): with no agents of the kind run yet, the ask says there is nothing to project from. From assent#81.
- Changed [rule.ownfinding](WORKFLOW.md#rule.ownfinding): a finding that belongs to another repository is offered as work where a rule of the loop asks for it, as rule.proposecore does for a lesson of the loop. From assent#81.
- Background [rule.agentcost](WORKFLOW.md#rule.agentcost), `rule.ownfinding`, `rule.splitagents`: rule.agentcost's case in step A, Agents in the loop, again says what the analysis its later cases name was, without its cost; rule.ownfinding's newest case in step 2, Write the plan, moves into the group it came from; rule.splitagents' case in step A reads more plainly. From assent#81.

## 0.23.6.139

Agent times and token costs, which depend on the model, leave the core, assent#81.

- Changed [rule.splitagents](WORKFLOW.md#rule.splitagents): one agent's time is judged from the project's own past runs of the kind; its backgrounds no longer give times measured elsewhere, and its first case names no other repository's issue. From assent#81.
- Background [rule.related](WORKFLOW.md#rule.related), `rule.checksize`, `rule.planreview`, `rule.splitreview`, `rule.surveyfindings`, `rule.researchfirst`, `rule.buildreview`, `rule.splitbuild`, `rule.newagent`, `rule.reviewbreaks`, `rule.fixsame`, `rule.waivereview`, `rule.agentcost`, `rule.defensive`: their cases in step 1, Take the issue, step 2, Write the plan, step 3, Plan review, step 7, Build review, and step A, Agents in the loop, no longer give an agent's time or token count, nor the issue numbers, names, versions, dates or paths of the repositories they came from. From assent#81.

## 0.23.5.138

A finding that belongs to another repository stays there.

- Changed [rule.ownfinding](WORKFLOW.md#rule.ownfinding): a finding that belongs to another repository is named in one line, with that repository, and not offered as work; its case is added to step 2, Write the plan.

## 0.23.4.137

Two of the sentences 0.23.3.135 added say their case more exactly, assent#78.

- Changed [rule.issuefirst](WORKFLOW.md#rule.issuefirst): a security fix stays private in a public repository, nothing of it is posted until it is released, and a push that would publish its commits first is named as such. From assent#78.
- Changed [rule.runclaim](WORKFLOW.md#rule.runclaim): a claim no run can check, such as one about wording, is read at its source. From assent#78.

## 0.23.3.135

Three more rules each gain the case they left out, assent#78.

- Changed [rule.runclaim](WORKFLOW.md#rule.runclaim): a claim that nothing can run is read at its source; one about what code does is still run. From assent#78.
- Changed [rule.ownfolder](WORKFLOW.md#rule.ownfolder): agents at once also get a port, a database or a server of their own where their runs use one. From assent#78.
- Changed [rule.issuefirst](WORKFLOW.md#rule.issuefirst): a security weakness keeps its issue and plan private until its fix is released. From assent#78.

## 0.23.2.134

Nine rules each gain the case they left out, assent#77.

- Changed [rule.finishnotyes](WORKFLOW.md#rule.finishnotyes): a change made after the finish is shown to the owner, and the commit waits for their word on it. From assent#77.
- Changed [rule.sortfindings](WORKFLOW.md#rule.sortfindings): a rare fault that loses data or exposes what should stay private goes to the owner as a question. From assent#77.
- Changed [rule.publictext](WORKFLOW.md#rule.publictext): a file of a public repository is public text, and says nothing about a person it does not need; the names, emails and accounts a project's credit asks for are the exception. From assent#77.
- Changed [rule.livebefore](WORKFLOW.md#rule.livebefore): a check of an installed or built copy reads that the copy is the changed one. From assent#77.
- Changed [rule.samesession](WORKFLOW.md#rule.samesession): a session that ends before the plan is built is the one exception: the next goes on from what is saved. From assent#77.
- Changed [rule.fixsame](WORKFLOW.md#rule.fixsame): a finding beyond the plan goes to the owner first. From assent#77.
- Changed [rule.waiveddoc](WORKFLOW.md#rule.waiveddoc): the plan as agreed in chat is written to a file and posted, cleaned as a Final, where it has an issue; the build review reads that file. From assent#77.
- Changed [rule.noreproduce](WORKFLOW.md#rule.noreproduce): a failure seen under shared load is looped under load; a missing runtime version is said. From assent#77 and assent#70.
- Changed [rule.learnings](WORKFLOW.md#rule.learnings): in a public repository each file item is read as public text. From assent#77.

## 0.23.1.132

Five cases in the backgrounds are shortened.

- Background [rule.issuetext](WORKFLOW.md#rule.issuetext), `rule.editinplace`, `rule.readall`, `rule.publictext`, `rule.ownercheck`: their cases in step 1, Take the issue, step 4, The owner's round, and step 5, Post, then build, are shortened.

## 0.23.0.122

What the owner is asked to decide on is checked as a commit message is, assent#61.

- Changed [rule.message](WORKFLOW.md#rule.message): a count, or a claim that something is already covered, already checked or safe to drop, is read from its source before the owner is asked to decide on it, and how far that source reaches is said. From assent#61.
- Background [rule.message](WORKFLOW.md#rule.message): a new case in step 6, Prepare the commit. From assent#61.

## 0.22.0.121

What belongs in the core is a rule of its own, checked before a rule is proposed for it, assent#65.

- Added [rule.corefit](WORKFLOW.md#rule.corefit): what belongs in the core and what is a project's own. From assent#65.
- Changed [rule.proposecore](WORKFLOW.md#rule.proposecore): a rule can be proposed whenever the owner asks, not only in the learnings proposal; it is checked against `rule.corefit` first, and offered as a local rule alone where it fails; the issue says why it passes and what it costs, and is shown before it is filed, mid-task too. From assent#65.

## 0.21.0.120

The rule on breaks is cut to what is broken and when a break is caught, and a number in a rule is a default, assent#63.

- Changed [rule.breaks](WORKFLOW.md#rule.breaks): a break is caught when the assertion it aims at fails; how a break script is written is in its background. From assent#63.
- Background [rule.breaks](WORKFLOW.md#rule.breaks): a new entry in step 6, Prepare the commit, on how a break script is written. From assent#63.
- Background [rule.loopchange](WORKFLOW.md#rule.loopchange): the opening says that a number in a rule is a default, which the local workflow may set otherwise. From assent#63.

## 0.20.0.119

Issue labels, the git identity and the tone of public comments are the project's own, assent#63.

- Retired [rule.labels](WORKFLOW.md#rule.labels): a project that wants labels, or sub-issues under one parent, says so in its local workflow. From assent#63.
- Retired [setting.labels](WORKFLOW.md#setting.labels): a line a project wrote for it can stay as a rule of its own. From assent#63.
- Retired [rule.factual](WORKFLOW.md#rule.factual): that public text holds no personal information stays, in `rule.publictext`. From assent#63.
- Changed [rule.noreproduce](WORKFLOW.md#rule.noreproduce): the issue gets its comment, and no labels. From assent#63.
- Changed [rule.identity](WORKFLOW.md#rule.identity): the identity is the project's own to set; a hook that refuses any other is still never bypassed. From assent#63.

## 0.19.0.118

Text only about assent, or about how one tool works, leaves the core, assent#63.

- Changed [rule.learnings](WORKFLOW.md#rule.learnings): a lesson goes into the local workflow, `AGENTS.md`, memory or nowhere. From assent#63.
- Changed [rule.loopchange](WORKFLOW.md#rule.loopchange): a change to the loop goes into the local workflow. From assent#63.
- Changed [rule.proposecore](WORKFLOW.md#rule.proposecore): names assent's own lessons no longer. From assent#63.
- Changed [rule.removesearch](WORKFLOW.md#rule.removesearch): searches the local workflow, not the core. From assent#63.
- Changed [rule.movesearch](WORKFLOW.md#rule.movesearch): searches the local workflow, not the core. From assent#63.
- Changed [rule.planreview](WORKFLOW.md#rule.planreview): points at the local workflow, not the core. From assent#63.
- Changed [rule.commitsize](WORKFLOW.md#rule.commitsize): gives no share of tests. From assent#63.
- Changed [rule.savereport](WORKFLOW.md#rule.savereport): how Claude Code holds a report is in the plan doc adapters. From assent#63.
- Changed [rule.timelimit](WORKFLOW.md#rule.timelimit): says nothing of tmux servers. From assent#63.
- Background [rule.loopchange](WORKFLOW.md#rule.loopchange): where the loop came from is told in the backgrounds' opening. From assent#63.

## 0.18.0.117

A commit's version, and whether there is a changelog, are the project's own, assent#63.

- Retired [rule.version](WORKFLOW.md#rule.version): a project that versions its commits says so in its local workflow. The loop's steps 6 and 8 no longer name a version or a tag. From assent#63.
- Retired [setting.versioning](WORKFLOW.md#setting.versioning): a line a project wrote for it can stay as a rule of its own. From assent#63.
- Changed [rule.commitonyes](WORKFLOW.md#rule.commitonyes): names no tag. From assent#63.
- Changed [rule.plancontents](WORKFLOW.md#rule.plancontents): names no version. From assent#63.
- Changed [rule.headings](WORKFLOW.md#rule.headings): names no version. From assent#63.
- Changed [rule.commitsize](WORKFLOW.md#rule.commitsize): names no version. From assent#63.
- Changed [rule.buildreview](WORKFLOW.md#rule.buildreview): names no version or changelog beside the staged diff. From assent#63.
- Changed [setting.branches](WORKFLOW.md#setting.branches): names no tags. From assent#63.
- Changed [rule.message](WORKFLOW.md#rule.message): a changelog line only where the project keeps one. From assent#63.
- Changed [rule.messagepublic](WORKFLOW.md#rule.messagepublic): a changelog line only where the project keeps one. From assent#63.

## 0.17.0.116

Attribution, how a commit names its issue and how an outside pull request is taken in leave the core, as each is a project's own, assent#61. A project that wants one of them writes it as a rule of its local workflow.

- Retired [rule.noattribution](WORKFLOW.md#rule.noattribution): the core no longer refuses an attribution in a commit, a tag or a pull request. From assent#61.
- Retired [rule.outsidepr](WORKFLOW.md#rule.outsidepr): the core no longer says how an outside pull request is merged. From assent#61.
- Changed [rule.messagepublic](WORKFLOW.md#rule.messagepublic): a commit message and a changelog line still follow `rule.publictext`; "refs #N" and "fixes #N", and what closes an issue, are no longer the core's. From assent#61.
- Changed [setting.branches](WORKFLOW.md#setting.branches): no longer names the branch an outside pull request's base is changed to. From assent#61.

## 0.16.0.115

Three rules leave to the project what is its own: its commit size, its machine's git setup and its versions, assent#61.

- Changed [rule.sizeatask](WORKFLOW.md#rule.sizeatask): the size past which an ask says so and why is the largest `setting.commitsize` names, no longer about 600 lines for every project. From assent#61.
- Changed [rule.identity](WORKFLOW.md#rule.identity): no longer says whose the machine's global git identity is. From assent#61.
- Background [rule.identity](WORKFLOW.md#rule.identity): its case in step 6, Prepare the commit, no longer says it either. From assent#61.
- Changed [rule.version](WORKFLOW.md#rule.version): no longer says when a prepared commit's version is set again; that is for the project's versioning rule to say. From assent#61.

## 0.15.0.114

How a project commits the raise of its `Core:` line is the project's own, assent#61.

- Changed [rule.coreupdate](WORKFLOW.md#rule.coreupdate): the local workflow's `Core:` line is raised on the owner's yes, and no longer in a commit of its own. From assent#61.

## 0.14.0.110

A posted comment's numbers and claims about checks are held to a commit message's, assent#61.

- Changed [rule.message](WORKFLOW.md#rule.message): a comment posted on an issue after building - a second comment, a report of the build - is held to the same: each number printed by a command in the turn that writes it, each claim about a check read against that check's run log. From assent#61.
- Background [rule.message](WORKFLOW.md#rule.message): a new case in step 6, Prepare the commit. From assent#61.

## 0.13.0

What other projects using the loop proposed for the core, assent#42, #43, #45 and #50 to #57: a failing check read before it is blamed, a replaced check that still catches what the old one caught, a move that searches like a removal, breaks each run and judged by the assertion that failed, lettered options, the plan's own removed guard, a check split across commits, a quote printed from its file, a local rule's number, and work with no issue.

- Added [rule.failingcheck](WORKFLOW.md#rule.failingcheck): a check that fails on the change is read before it is blamed - the rule it enforces and why it was written - and a change to it is proposed only after that. From assent#45.
- Added [rule.replacecheck](WORKFLOW.md#rule.replacecheck): a plan that replaces a check runs a fault the old check caught as a break against the new one before it goes out, on the short path too. From assent#51.
- Added [rule.movesearch](WORKFLOW.md#rule.movesearch): a plan that moves something searches the suites for it by every name a check can use, and the files `rule.removesearch` searches, for what the move leaves stale. From assent#55.
- Changed [rule.issuefirst](WORKFLOW.md#rule.issuefirst): work with no issue has no Final tab, no post and no issue comment; where a rule asks for one, the plan doc as answered stands in. From assent#43.
- Changed [rule.keys](WORKFLOW.md#rule.keys): a local rule's number is one more than the highest number the project has given, a deleted rule's included, never its step. From assent#42.
- Changed [rule.questions](WORKFLOW.md#rule.questions): a question that offers options letters each, the recommended one marked; one with no options is asked as yes or no. From assent#52.
- Changed [rule.commitsize](WORKFLOW.md#rule.commitsize): a check whose halves land in different commits fails first only in the commit that ships the code it reads, and is a guard in a later one. From assent#54.
- Changed [rule.newlyallows](WORKFLOW.md#rule.newlyallows): the plan's own removal of a clear, a hide or a disable is read for what it newly allows, before the plan goes out, on the short path too. From assent#53.
- Changed [rule.quotewhole](WORKFLOW.md#rule.quotewhole): text that will be committed or posted from a file is printed from that file and quoted as printed, never retyped. From assent#56.
- Changed [rule.breaks](WORKFLOW.md#rule.breaks): every break a plan names is run, each on its own; a break aimed at one assertion of a case that holds several is judged by the assertion that failed. From assent#57 and assent#50.
- Changed [rule.namebreaks](WORKFLOW.md#rule.namebreaks): a break the plan names that was not run is said not run, never counted as caught with another. From assent#57.
- Background [rule.keys](WORKFLOW.md#rule.keys), `rule.replacecheck`, `rule.questions`, `rule.commitsize`, `rule.movesearch`: new cases in step 2, Write the plan. From assent#42, #51, #52, #54 and #55.
- Background [rule.newlyallows](WORKFLOW.md#rule.newlyallows): a new case in step 3, Plan review. From assent#53.
- Background [rule.issuefirst](WORKFLOW.md#rule.issuefirst), `rule.failingcheck`: new cases in step 5, Post, then build. From assent#43 and #45.
- Background [rule.breaks](WORKFLOW.md#rule.breaks), `rule.quotewhole`: new cases in step 6, Prepare the commit. From assent#50, #56 and #57.

## 0.12.0

What assent#39 and assent#49 taught: an extra the author's own tracing turns up is asked like a reviewer's, and a failure seen once is run many times before it is said not to reproduce.

- Changed [rule.ownfinding](WORKFLOW.md#rule.ownfinding): anything beyond a plan's own finding that the author's own tracing of the code turns up goes to the owner as a question, with its cost, as a reviewer's or a side agent's does. From assent#39.
- Changed [rule.noreproduce](WORKFLOW.md#rule.noreproduce): a failure seen once is run again in a loop, fifty runs or more, and under another version of its runtime, before it is said not to reproduce. From assent#49.
- Background [rule.noreproduce](WORKFLOW.md#rule.noreproduce), `rule.ownfinding`: new cases in step 1, Take the issue, and step 2, Write the plan. From assent#49 and assent#39.

## 0.11.0

A local rule can be deleted, its key with it (assent#39).

- Changed [rule.keys](WORKFLOW.md#rule.keys): a removed local rule is deleted, its key and every link to it with it; a removed rule, setting or adapter of the core still keeps its key, marked retired; the key check no longer refuses a deleted local rule. From assent#39.
- Background [rule.keys](WORKFLOW.md#rule.keys): its first case, in step 2, Write the plan. From assent#39.

## 0.10.0

What building assent#34 taught: an emptied folder when commits are cut from trees, and when the owner's own live check is asked.

- Changed [rule.cuttrees](WORKFLOW.md#rule.cuttrees): a folder left empty by a removed file is removed too, as the hooks and the full test run read the working tree. From assent#34.
- Changed [rule.livebefore](WORKFLOW.md#rule.livebefore): a live check the owner runs is asked in a message of its own, and the review is started once its result is in. From assent#34.
- Background [rule.livebefore](WORKFLOW.md#rule.livebefore), `rule.cuttrees`: new cases in step 5, Post, then build, and step 6, Prepare the commit. From assent#34.

## 0.9.0

No permission enforcement and no permission instructions: the plugin installs no guard, and the loop no longer asks for a yes before a commit or a post, nor describes an agent's permission check. A commit follows the owner's finished review; the Final is posted once the owner says to start building.

- Changed [rule.answersnotyes](WORKFLOW.md#rule.answersnotyes): once the answers are applied, one message asks to start building; the Final is posted as building starts, with no yes of its own. From assent#34.
- Changed [rule.finaltab](WORKFLOW.md#rule.finaltab): the Final is posted once the owner says to start building. From assent#34.
- Changed [rule.postfirst](WORKFLOW.md#rule.postfirst): no yes to post is asked, so a yes to build no longer has one to skip. From assent#34.
- Changed [rule.outsidepr](WORKFLOW.md#rule.outsidepr): an outside pull request is merged on GitHub once its plan in chat is agreed, with no yes of its own. From assent#34.
- Changed [rule.onecommit](WORKFLOW.md#rule.onecommit): a commit is made once its owner's review has finished. From assent#34.
- Changed [rule.groupreviews](WORKFLOW.md#rule.groupreviews): a group's commits are made once the group's owner's review has finished. From assent#34.
- Changed [rule.commitonyes](WORKFLOW.md#rule.commitonyes): committed once the owner's review has finished, not on a yes after it. From assent#34.
- Changed [rule.yesafter](WORKFLOW.md#rule.yesafter): no commit before the owner's review has finished; a word to commit before it waits. From assent#34.
- Changed [rule.finishnotyes](WORKFLOW.md#rule.finishnotyes): a finished review ends step 8, with or without comments; what Claude Code's auto-mode check refuses is no longer described. From assent#34.
- Changed [rule.startreview](WORKFLOW.md#rule.startreview): the message that starts the review is the commit's ask, naming what other rules say the ask names. From assent#34.
- Changed [rule.replyeach](WORKFLOW.md#rule.replyeach): the reply to a comment names what the fix changed and quotes a changed commit message whole. From assent#34.
- Changed [rule.push](WORKFLOW.md#rule.push): what Claude Code's auto-mode check does to a push is no longer described; a push is still made only when asked, and never forced. From assent#34.
- Changed [rule.quotewhole](WORKFLOW.md#rule.quotewhole): text put to the owner to read is quoted whole, whether or not a yes is asked. From assent#34.
- Changed [rule.messagefile](WORKFLOW.md#rule.messagefile): any text quoted to the owner is kept in the work folder, not only text quoted for a yes. From assent#34.
- Changed [rule.secondcomment](WORKFLOW.md#rule.secondcomment): a second comment's text is written in its tab when offered; no yes to the text is asked. From assent#34.
- Changed [rule.proposecore](WORKFLOW.md#rule.proposecore): an issue for the core is quoted in the learnings proposal and filed once that proposal is approved. From assent#34.
- Retired [setting.gates](WORKFLOW.md#setting.gates): the plugin installs no guard; whether a commit, a push or a post waits at a prompt is the agent's own permission settings'. From assent#34.
- Background [rule.commitonyes](WORKFLOW.md#rule.commitonyes), `rule.answersnotyes`: the loop's summary of steps 4 and 8, whose gates are now the word to start building and the finished review. From assent#34.

## 0.8.1

The changelog's opening: a change to a rule's own words takes a `Changed` line, which the update check reads, even when it asks nothing new; a `Background` line is for a rule's background or its pointer.

- Background [rule.coreupdate](WORKFLOW.md#rule.coreupdate): the changelog's opening says which changes take a `Changed` line, the lines the update check reads. From assent#33.

## 0.8.0

What building assent#27 and #33 taught: committing a group cut from trees, and a hole found in a check.

- Changed [rule.cuttrees](WORKFLOW.md#rule.cuttrees): each tree's files are written into the working tree before its commit, and a file the tree lacks removed, and, before the ask, the commit hooks' checks are run on each tree against the one before it. From assent#33.
- Changed [rule.foundlater](WORKFLOW.md#rule.foundlater): a hole found in a check the work relies on goes to the owner as a numbered question, never mentioned in passing. From assent#33.
- Background [rule.foundlater](WORKFLOW.md#rule.foundlater), `rule.foldcost`: new cases in step 2, Write the plan. From assent#33.
- Background [rule.cuttrees](WORKFLOW.md#rule.cuttrees): its first case, in step 6, Prepare the commit. From assent#33.

## 0.7.0

The changes the two source workflows made to steps 7 to 9 and A since the core was written from them, ported: from one, the end review offered for documentation, one part of a change reviewed alone, and the commit's question asked after the review; from the other, how a reviewer's copy is made, a final comment's yes, a refused push, a tmux server started clean, and more measured reviews.

- Added [rule.partreview](WORKFLOW.md#rule.partreview): one part of a prepared change is shown alone from a side worktree, HEAD and the index untouched. From assent#33.
- Added [rule.yesafter](WORKFLOW.md#rule.yesafter): the commit's question is asked once the review has finished, and a yes before it waits. From assent#33.
- Changed [rule.waivereview](WORKFLOW.md#rule.waivereview): a plan whose commits change documentation alone offers the single end review as a question. From assent#33.
- Changed [rule.offlinecopy](WORKFLOW.md#rule.offlinecopy): how a copy of the staged change is made, and why not with `git apply`. From assent#33.
- Changed [rule.startreview](WORKFLOW.md#rule.startreview): the quoted message makes a yes after the review, in chat or in its final comment, cover a message the owner has read; the commit's question is not asked with the request to review. From assent#33.
- Changed [rule.finishnotyes](WORKFLOW.md#rule.finishnotyes): a final comment that says to commit is the yes, asked again in chat where Claude Code's check refuses it. From assent#33.
- Changed [rule.push](WORKFLOW.md#rule.push): a push refused after the owner's yes goes to the owner to run, with no other way looked for. From assent#33.
- Changed [rule.timelimit](WORKFLOW.md#rule.timelimit): a tmux server an agent starts is started with no configuration and stopped whole. From assent#33.
- Background [rule.offlinecopy](WORKFLOW.md#rule.offlinecopy), `rule.waivereview`: new cases in step 7, Build review. From assent#33.
- Background [rule.startreview](WORKFLOW.md#rule.startreview), `rule.partreview`, `rule.yesafter`, `rule.finishnotyes`: new cases in step 8, The owner's review. From assent#33.
- Background [rule.splitagents](WORKFLOW.md#rule.splitagents), `rule.timelimit`: new cases in step A, Agents in the loop. From assent#33.

## 0.6.0

The changes the two source workflows made to steps 4 to 6 since the core was written from them, ported: from one, the `<` an export escapes, a live check run once its last commit is built, the owner's data read before a step says what it shows, claims about checks read against their logs, the closing lines of an issue's commits, a commit put ahead moving the version, and where a message waits for its yes; from the other, a Final read against its decisions, an older problem's three ways, a second comment written first, live checks under the owner's setup and in a fresh process, test runs one at a time, an unpushed message changed with its trees kept, and more ways to break code.

- Added [rule.messagefile](WORKFLOW.md#rule.messagefile): a commit's message and any text quoted for a yes are kept in the work folder until used, never in the scratchpad. From assent#33.
- Changed [rule.cleanfinal](WORKFLOW.md#rule.cleanfinal): a `<` the export escapes is taken out too, and each line of a Final is read against the Decided list before it is asked for. From assent#33.
- Changed [rule.samefault](WORKFLOW.md#rule.samefault): an older problem is put to the owner with its three ways. From assent#33.
- Changed [rule.secondcomment](WORKFLOW.md#rule.secondcomment): a second comment's text is written in its tab when it is offered. From assent#33.
- Changed [rule.livebefore](WORKFLOW.md#rule.livebefore): a check that depends on the owner's setup is run by the agent under their configuration, and a check of the project's code runs in a process started after the change. From assent#33.
- Changed [rule.notcovered](WORKFLOW.md#rule.notcovered): a planned live check runs once the last commit it covers is built and staged. From assent#33.
- Changed [rule.ownercheck](WORKFLOW.md#rule.ownercheck): what a step on the owner's own data will show is read from that data first. From assent#33.
- Changed [rule.testrun](WORKFLOW.md#rule.testrun): the test runs go one after another, never at once. From assent#33.
- Changed [rule.version](WORKFLOW.md#rule.version): a commit put ahead of a prepared one moves its version. From assent#33.
- Changed [rule.message](WORKFLOW.md#rule.message): a claim about the checks is read against the runs' logs. From assent#33.
- Changed [rule.messagepublic](WORKFLOW.md#rule.messagepublic): every commit for an issue names it, "refs" on all but the last, which says "fixes", and no issue is closed by hand but an outside user's. From assent#33.
- Changed [rule.nostash](WORKFLOW.md#rule.nostash): how an unpushed commit's message is changed, the trees kept and the hooks run. From assent#33.
- Changed [rule.breaks](WORKFLOW.md#rule.breaks): a constant is broken both ways, a shared helper at each call site, a break is read from its test's assertion, and how a break script runs. From assent#33.
- Background [rule.cleanfinal](WORKFLOW.md#rule.cleanfinal), `rule.approvedcheck`, `rule.notcovered`, `rule.ownercheck`, `rule.livebefore`: new cases in step 5, Post, then build. From assent#33.
- Background [rule.message](WORKFLOW.md#rule.message), `rule.messagepublic`, `rule.version`, `rule.messagefile`, `rule.breaks`: new cases in step 6, Prepare the commit. From assent#33.

## 0.5.0

The changes the two source workflows made to step 2 since the core was written from them, ported: from one, a cost against an option traced first, the suites searched when something is removed, a fold offered by all it changes and asked about with its cost, scope words asked before a plan, and limits that bound something new; from the other, a question asked while building put as the user meets it, a baseline on untouched code, an open question answered in the first draft, and checks sized to their change.

- Added [rule.scopewords](WORKFLOW.md#rule.scopewords): a scope word that could cover more than the issue is asked before the plan is drafted, its readings side by side. From assent#33.
- Added [rule.limits](WORKFLOW.md#rule.limits): a limit a plan puts in names what it bounds that nothing else does, and one put in unasked is a question. From assent#33.
- Added [rule.baseline](WORKFLOW.md#rule.baseline): a measurement's baseline is taken on an untouched copy of the code. From assent#33.
- Added [rule.openquestions](WORKFLOW.md#rule.openquestions): an open question the issue lists is answered in the first draft, and a limit the user will see is asked about. From assent#33.
- Added [rule.checksize](WORKFLOW.md#rule.checksize): a plan's checks are sized to its change. From assent#33.
- Changed [rule.forandagainst](WORKFLOW.md#rule.forandagainst): a cost given against an option is traced in the code first, and a consequence it leaves for the user is asked. From assent#33.
- Changed [rule.questions](WORKFLOW.md#rule.questions): a question asked while building leads with what the user does and sees. From assent#33.
- Changed [rule.removesearch](WORKFLOW.md#rule.removesearch): the suites are searched too, every stand-in and check listed among the changed checks. From assent#33.
- Changed [rule.foldcost](WORKFLOW.md#rule.foldcost): a fold is offered by all it changes, and a question about one gives its cost, researched first. From assent#33.
- Background [rule.mockup](WORKFLOW.md#rule.mockup), `rule.forandagainst`, `rule.removesearch`, `rule.foldcost`, `rule.scopewords`, `rule.limits`, `rule.questions`, `rule.baseline`, `rule.openquestions`, `rule.checksize`, `rule.commitsize`: new cases in step 2, Write the plan. From assent#33.

## 0.4.0

The changes two source workflows made to steps 1 and 3 since the core was written from them, ported: from one, a follow-up on the issue just built and an outside pull request taken in as the contributor's; from the other, the search of "Refs #N", an ask checked against the code before it is filed, the short path for a change of a few lines, and a plan review that builds the change. The opening says the plan doc's two forms hold in `WORKFLOW-BACKGROUND.md` too, and `WORKFLOW-BACKGROUND.md` opens with how it is laid out and where a new case goes.

- Added [rule.outsidepr](WORKFLOW.md#rule.outsidepr): an outside pull request that fixes its issue is merged as the contributor's on the owner's yes, on the branch the branches setting names, its plan in chat, and what the local branch needs on top is the project's own. From assent#33.
- Added [rule.shortpath](WORKFLOW.md#rule.shortpath): a change of very low complexity may take the short path, the plan in chat with no plan doc and no plan review, on the owner's yes. From assent#33.
- Added [rule.reviewbuilds](WORKFLOW.md#rule.reviewbuilds): a plan review builds the change in a scratch copy and tries the plan's cases there. From assent#33.
- Changed [rule.issuefirst](WORKFLOW.md#rule.issuefirst): a change asked for on top of the feature just built is a follow-up on that issue, with no new issue. From assent#33.
- Changed [rule.searchfirst](WORKFLOW.md#rule.searchfirst): the history's "Refs #N" is searched as well as its "Fixes #N". From assent#33.
- Changed [rule.midtask](WORKFLOW.md#rule.midtask): an ask that names what the code already has is checked against the code first, and its reading asked when it reads as done. From assent#33.
- Changed [rule.waiveddoc](WORKFLOW.md#rule.waiveddoc): the short path also waives the fresh review. From assent#33.
- Changed [rule.planreview](WORKFLOW.md#rule.planreview): none is asked on the short path. From assent#33.
- Changed [setting.branches](WORKFLOW.md#setting.branches): it names the branch an outside pull request's base is changed to. From assent#33.
- Background [rule.issuefirst](WORKFLOW.md#rule.issuefirst), `rule.outsidepr`, `rule.shortpath`: new cases in step 1, Take the issue. From assent#33.
- Background [rule.reviewbuilds](WORKFLOW.md#rule.reviewbuilds): a new case in step 3, Plan review. From assent#33.

## 0.3.0

Each rule learned from a case now ends with a pointer, `Background: [step N](WORKFLOW-BACKGROUND.md#background.<step>).`, to every step section that holds its backgrounds; the eleven rules with no background have none, and the five "(background: step N)" notes became pointers. The opening says no session loads the backgrounds file, and asks for a rule's background to be read before acting on a case its words leave open, or asking the owner about one.

- Changed [rule.learnings](WORKFLOW.md#rule.learnings): in assent itself, a rule of the loop goes into `WORKFLOW.md` and its case into `WORKFLOW-BACKGROUND.md`, with a pointer from the rule. From assent#27.
- Background [rule.issuefirst](WORKFLOW.md#rule.issuefirst), `rule.searchfirst`, `rule.related`, `rule.oneatatime`, `rule.midtask`, `rule.labels`, `rule.issuetext`, `rule.noreproduce`: the rules of step 1, Take the issue, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.askfirst](WORKFLOW.md#rule.askfirst), `rule.approvedplan`, `rule.plancontents`, `rule.settingchange`, `rule.plandoc`, `rule.plainwords`, `rule.headings`, `rule.diagram`, `rule.mockup`, `rule.forandagainst`, `rule.questions`, `rule.removal`, `rule.scope`, `rule.ownfinding`, `rule.unchanged`, `rule.sharedhelper`, `rule.removesearch`, `rule.commitsize`, `rule.checkcanrun`, `rule.newroottab`, `rule.waiveddoc`, `rule.livecheck`, `rule.foldcost`, `rule.tracereadings`: the rules of step 2, Write the plan, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.planreview](WORKFLOW.md#rule.planreview), `rule.splitreview`, `rule.surveyfindings`, `rule.newlyallows`, `rule.researchfirst`, `rule.conditions`, `rule.oneplanreview`, `rule.sortfindings`: the rules of step 3, Plan review, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.explicityes](WORKFLOW.md#rule.explicityes), `rule.readall`, `rule.editinplace`, `rule.answersnotyes`, `rule.foundlater`, `rule.shortanswers`: the rules of step 4, The owner's round, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.finaltab](WORKFLOW.md#rule.finaltab), `rule.cleanfinal`, `rule.postfirst`, `rule.publictext`, `rule.dependsfirst`, `rule.posting`, `rule.onecommit`, `rule.approvedcheck`, `rule.samefault`, `rule.roundcommits`, `rule.secondcomment`, `rule.away`, `rule.agreedfirst`, `rule.livebefore`, `rule.notcovered`, `rule.factual`, `rule.ownercheck`, `rule.asplanned`: the rules of step 5, Post, then build, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.testrun](WORKFLOW.md#rule.testrun), `rule.version`, `rule.message`, `rule.sizeatask`, `rule.moveapart`, `rule.stagebypath`, `rule.identity`, `rule.noattribution`, `rule.onlyforme`, `rule.temporary`, `rule.quotewhole`, `rule.messagepublic`, `rule.nostash`, `rule.treesfolder`: the rules of step 6, Prepare the commit, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.buildreview](WORKFLOW.md#rule.buildreview), `rule.splitbuild`, `rule.newagent`, `rule.reviewbreaks`, `rule.fixsame`, `rule.onebuildreview`, `rule.waivereview`, `rule.namebreaks`: the rules of step 7, Build review, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.ownerreview](WORKFLOW.md#rule.ownerreview), `rule.startreview`, `rule.replyeach`, `rule.finishnotyes`, `rule.commitonyes`: the rules of step 8, The owner's review, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.push](WORKFLOW.md#rule.push), `rule.release`, `rule.learnings`, `rule.loopchange`: the rules of step 9, After the last commit, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.
- Background [rule.splitagents](WORKFLOW.md#rule.splitagents), `rule.agentcost`, `rule.ownfolder`, `rule.savereport`, `rule.defensive`, `rule.timelimit`: the rules of step A, Agents in the loop, each end with a link to the step sections in `WORKFLOW-BACKGROUND.md` that hold their backgrounds. From assent#27.

## 0.2.1

Each step's backgrounds, its "Where these come from", moved from `WORKFLOW.md` to `WORKFLOW-BACKGROUND.md`, under the same step headings, with the opening's paragraph on where the oldest of them came from. Their text is unchanged but for their links to the core's keys, which now name `WORKFLOW.md`. A session loads the rules; it reads a step's backgrounds from the new file when a rule's edge is unclear.

- Background [rule.issuefirst](WORKFLOW.md#rule.issuefirst), `rule.searchfirst`, `rule.related`, `rule.oneatatime`, `rule.midtask`, `rule.labels`, `rule.issuetext`, `rule.noreproduce`, `rule.onereading`: the backgrounds of step 1, Take the issue, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.askfirst](WORKFLOW.md#rule.askfirst), `rule.approvedplan`, `rule.plancontents`, `rule.settingchange`, `rule.plandoc`, `rule.plainwords`, `rule.headings`, `rule.diagram`, `rule.mockup`, `rule.forandagainst`, `rule.questions`, `rule.removal`, `rule.scope`, `rule.ownfinding`, `rule.unchanged`, `rule.sharedhelper`, `rule.removesearch`, `rule.commitsize`, `rule.checkcanrun`, `rule.newroottab`, `rule.waiveddoc`, `rule.livecheck`, `rule.foldcost`, `rule.tracereadings`, `rule.wholesuite`, `rule.keys`: the backgrounds of step 2, Write the plan, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.planreview](WORKFLOW.md#rule.planreview), `rule.splitreview`, `rule.surveyfindings`, `rule.newlyallows`, `rule.researchfirst`, `rule.conditions`, `rule.oneplanreview`, `rule.sortfindings`: the backgrounds of step 3, Plan review, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.explicityes](WORKFLOW.md#rule.explicityes), `rule.readall`, `rule.editinplace`, `rule.answersnotyes`, `rule.foundlater`, `rule.shortanswers`: the backgrounds of step 4, The owner's round, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.finaltab](WORKFLOW.md#rule.finaltab), `rule.cleanfinal`, `rule.postfirst`, `rule.publictext`, `rule.dependsfirst`, `rule.posting`, `rule.onecommit`, `rule.approvedcheck`, `rule.samefault`, `rule.roundcommits`, `rule.secondcomment`, `rule.away`, `rule.agreedfirst`, `rule.livebefore`, `rule.notcovered`, `rule.factual`, `rule.ownercheck`, `rule.asplanned`, `rule.samesession`: the backgrounds of step 5, Post, then build, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.testrun](WORKFLOW.md#rule.testrun), `rule.version`, `rule.message`, `rule.sizeatask`, `rule.moveapart`, `rule.stagebypath`, `rule.identity`, `rule.noattribution`, `rule.onlyforme`, `rule.temporary`, `rule.quotewhole`, `rule.messagepublic`, `rule.nostash`, `rule.breaks`, `rule.cuttrees`, `rule.treesfolder`: the backgrounds of step 6, Prepare the commit, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.buildreview](WORKFLOW.md#rule.buildreview), `rule.splitbuild`, `rule.newagent`, `rule.reviewbreaks`, `rule.fixsame`, `rule.onebuildreview`, `rule.waivereview`, `rule.namebreaks`, `rule.groupreviews`, `rule.offlinecopy`: the backgrounds of step 7, Build review, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.ownerreview](WORKFLOW.md#rule.ownerreview), `rule.startreview`, `rule.replyeach`, `rule.finishnotyes`, `rule.commitonyes`: the backgrounds of step 8, The owner's review, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.push](WORKFLOW.md#rule.push), `rule.release`, `rule.learnings`, `rule.loopchange`, `rule.proposecore`, `rule.coreupdate`: the backgrounds of step 9, After the last commit, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.
- Background [rule.splitagents](WORKFLOW.md#rule.splitagents), `rule.agentcost`, `rule.ownfolder`, `rule.savereport`, `rule.defensive`, `rule.timelimit`, `rule.runclaim`: the backgrounds of step A, Agents in the loop, moved to `WORKFLOW-BACKGROUND.md`. From assent#27.

## 0.2.0

- Changed [rule.learnings](WORKFLOW.md#rule.learnings): a lesson any project would need is also proposed for the core, and the plugin's learnings skill runs the steps in both agents. From assent#5.
- Added [rule.proposecore](WORKFLOW.md#rule.proposecore): how a lesson is proposed for the core. From assent#5.
- Added [rule.coreupdate](WORKFLOW.md#rule.coreupdate): what the owner is asked after a newer core. From assent#5.

## 0.1.0

The first core, combined under #3 from two projects' workflows. Every rule, setting and adapter is new. Each step's rules are followed by the backgrounds they were learned from. What each project keeps for itself is in its draft local workflow, under `drafts/`. Where each piece of the two sources went is in [docs/sources.md](https://github.com/therestlesscat/assent/blob/main/docs/sources.md).

Rules, by step:

- **1. Take the issue:** [rule.issuefirst](WORKFLOW.md#rule.issuefirst), [rule.searchfirst](WORKFLOW.md#rule.searchfirst), [rule.related](WORKFLOW.md#rule.related), [rule.oneatatime](WORKFLOW.md#rule.oneatatime), [rule.midtask](WORKFLOW.md#rule.midtask), [rule.labels](WORKFLOW.md#rule.labels), [rule.issuetext](WORKFLOW.md#rule.issuetext), [rule.noreproduce](WORKFLOW.md#rule.noreproduce), [rule.onereading](WORKFLOW.md#rule.onereading).
- **2. Write the plan:** [rule.askfirst](WORKFLOW.md#rule.askfirst), [rule.approvedplan](WORKFLOW.md#rule.approvedplan), [rule.plancontents](WORKFLOW.md#rule.plancontents), [rule.settingchange](WORKFLOW.md#rule.settingchange), [rule.plandoc](WORKFLOW.md#rule.plandoc), [rule.plainwords](WORKFLOW.md#rule.plainwords), [rule.headings](WORKFLOW.md#rule.headings), [rule.diagram](WORKFLOW.md#rule.diagram), [rule.mockup](WORKFLOW.md#rule.mockup), [rule.forandagainst](WORKFLOW.md#rule.forandagainst), [rule.questions](WORKFLOW.md#rule.questions), [rule.removal](WORKFLOW.md#rule.removal), [rule.scope](WORKFLOW.md#rule.scope), [rule.ownfinding](WORKFLOW.md#rule.ownfinding), [rule.unchanged](WORKFLOW.md#rule.unchanged), [rule.sharedhelper](WORKFLOW.md#rule.sharedhelper), [rule.removesearch](WORKFLOW.md#rule.removesearch), [rule.commitsize](WORKFLOW.md#rule.commitsize), [rule.checkcanrun](WORKFLOW.md#rule.checkcanrun), [rule.newroottab](WORKFLOW.md#rule.newroottab), [rule.waiveddoc](WORKFLOW.md#rule.waiveddoc), [rule.livecheck](WORKFLOW.md#rule.livecheck), [rule.foldcost](WORKFLOW.md#rule.foldcost), [rule.tracereadings](WORKFLOW.md#rule.tracereadings), [rule.wholesuite](WORKFLOW.md#rule.wholesuite), [rule.keys](WORKFLOW.md#rule.keys).
- **3. Plan review:** [rule.planreview](WORKFLOW.md#rule.planreview), [rule.splitreview](WORKFLOW.md#rule.splitreview), [rule.surveyfindings](WORKFLOW.md#rule.surveyfindings), [rule.newlyallows](WORKFLOW.md#rule.newlyallows), [rule.researchfirst](WORKFLOW.md#rule.researchfirst), [rule.conditions](WORKFLOW.md#rule.conditions), [rule.oneplanreview](WORKFLOW.md#rule.oneplanreview), [rule.sortfindings](WORKFLOW.md#rule.sortfindings).
- **4. The owner's round:** [rule.explicityes](WORKFLOW.md#rule.explicityes), [rule.readall](WORKFLOW.md#rule.readall), [rule.editinplace](WORKFLOW.md#rule.editinplace), [rule.answersnotyes](WORKFLOW.md#rule.answersnotyes), [rule.foundlater](WORKFLOW.md#rule.foundlater), [rule.shortanswers](WORKFLOW.md#rule.shortanswers).
- **5. Post, then build:** [rule.finaltab](WORKFLOW.md#rule.finaltab), [rule.cleanfinal](WORKFLOW.md#rule.cleanfinal), [rule.postfirst](WORKFLOW.md#rule.postfirst), [rule.publictext](WORKFLOW.md#rule.publictext), [rule.dependsfirst](WORKFLOW.md#rule.dependsfirst), [rule.posting](WORKFLOW.md#rule.posting), [rule.onecommit](WORKFLOW.md#rule.onecommit), [rule.approvedcheck](WORKFLOW.md#rule.approvedcheck), [rule.samefault](WORKFLOW.md#rule.samefault), [rule.roundcommits](WORKFLOW.md#rule.roundcommits), [rule.secondcomment](WORKFLOW.md#rule.secondcomment), [rule.away](WORKFLOW.md#rule.away), [rule.agreedfirst](WORKFLOW.md#rule.agreedfirst), [rule.livebefore](WORKFLOW.md#rule.livebefore), [rule.notcovered](WORKFLOW.md#rule.notcovered), [rule.factual](WORKFLOW.md#rule.factual), [rule.ownercheck](WORKFLOW.md#rule.ownercheck), [rule.asplanned](WORKFLOW.md#rule.asplanned), [rule.samesession](WORKFLOW.md#rule.samesession).
- **6. Prepare the commit:** [rule.testrun](WORKFLOW.md#rule.testrun), [rule.version](WORKFLOW.md#rule.version), [rule.message](WORKFLOW.md#rule.message), [rule.sizeatask](WORKFLOW.md#rule.sizeatask), [rule.moveapart](WORKFLOW.md#rule.moveapart), [rule.stagebypath](WORKFLOW.md#rule.stagebypath), [rule.identity](WORKFLOW.md#rule.identity), [rule.noattribution](WORKFLOW.md#rule.noattribution), [rule.onlyforme](WORKFLOW.md#rule.onlyforme), [rule.temporary](WORKFLOW.md#rule.temporary), [rule.quotewhole](WORKFLOW.md#rule.quotewhole), [rule.messagepublic](WORKFLOW.md#rule.messagepublic), [rule.nostash](WORKFLOW.md#rule.nostash), [rule.breaks](WORKFLOW.md#rule.breaks), [rule.cuttrees](WORKFLOW.md#rule.cuttrees), [rule.treesfolder](WORKFLOW.md#rule.treesfolder).
- **7. Build review:** [rule.buildreview](WORKFLOW.md#rule.buildreview), [rule.splitbuild](WORKFLOW.md#rule.splitbuild), [rule.newagent](WORKFLOW.md#rule.newagent), [rule.reviewbreaks](WORKFLOW.md#rule.reviewbreaks), [rule.fixsame](WORKFLOW.md#rule.fixsame), [rule.onebuildreview](WORKFLOW.md#rule.onebuildreview), [rule.waivereview](WORKFLOW.md#rule.waivereview), [rule.namebreaks](WORKFLOW.md#rule.namebreaks), [rule.groupreviews](WORKFLOW.md#rule.groupreviews), [rule.offlinecopy](WORKFLOW.md#rule.offlinecopy).
- **8. The owner's review:** [rule.ownerreview](WORKFLOW.md#rule.ownerreview), [rule.startreview](WORKFLOW.md#rule.startreview), [rule.replyeach](WORKFLOW.md#rule.replyeach), [rule.finishnotyes](WORKFLOW.md#rule.finishnotyes), [rule.commitonyes](WORKFLOW.md#rule.commitonyes).
- **9. After the last commit:** [rule.push](WORKFLOW.md#rule.push), [rule.release](WORKFLOW.md#rule.release), [rule.learnings](WORKFLOW.md#rule.learnings), [rule.loopchange](WORKFLOW.md#rule.loopchange).
- **A. Agents in the loop:** [rule.splitagents](WORKFLOW.md#rule.splitagents), [rule.agentcost](WORKFLOW.md#rule.agentcost), [rule.ownfolder](WORKFLOW.md#rule.ownfolder), [rule.savereport](WORKFLOW.md#rule.savereport), [rule.defensive](WORKFLOW.md#rule.defensive), [rule.timelimit](WORKFLOW.md#rule.timelimit), [rule.runclaim](WORKFLOW.md#rule.runclaim).

Settings and adapters: [adapter.testrun](WORKFLOW.md#adapter.testrun), [adapter.review](WORKFLOW.md#adapter.review), [adapter.livecheck](WORKFLOW.md#adapter.livecheck), [setting.labels](WORKFLOW.md#setting.labels), [setting.platforms](WORKFLOW.md#setting.platforms), [setting.commitsize](WORKFLOW.md#setting.commitsize), [setting.repository](WORKFLOW.md#setting.repository), [setting.commands](WORKFLOW.md#setting.commands), [setting.gates](WORKFLOW.md#setting.gates), [setting.versioning](WORKFLOW.md#setting.versioning), [setting.workfolder](WORKFLOW.md#setting.workfolder), [setting.branches](WORKFLOW.md#setting.branches).

[rule.keys](WORKFLOW.md#rule.keys) has no source rule: it was written from #3's comment "Keys for rules and references".
