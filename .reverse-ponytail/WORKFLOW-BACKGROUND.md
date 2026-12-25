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
- **[setting.commitsize](core/WORKFLOW.md#setting.commitsize): planned sizes against built ones.** #501's new suite was 297 lines, #502's two 436 and 406. Planned and built, in lines: #501 200 and 419; #502 380 and 628, 480 and 679; #221 190 and 315, 570 and 718, 190 and 414.

<a id="background.takeissue"></a>

## 1. Take the issue

### Where these come from

- **[localrule.2.librarycases](WORKFLOW.md#localrule.2.librarycases): a library's cases and its ids.** model-manager's rule 1.7 asked an issue for how many cases one library has, and had its draft searched for ids, as an issue names no image, model or version from the owner's library. Both are this project's; the core's [rule.issuetext](core/WORKFLOW.md#rule.issuetext) keeps the rest of that rule for any project.

*Brought from the core's backgrounds as they stood in 0.12.0, word for word but for the key each opens with, 2026-12-15; the core retired these rules, or cut this part of them, between 0.16.0.115 and 0.20.0.119:*

- **[localrule.32.labels](WORKFLOW.md#localrule.32.labels): The backlog is GitHub's open issues, each with a type (`bug`, `enhancement` or `code-refactor`) and an area.** `next` marks the work planned for the next release, about ten issues mixing bug fixes with changes a user sees; `backlog` the shortlist for the weeks after; an open issue with neither waits for later. Issues planned together are sub-issues of one parent issue. A new issue gets a type and an area, and `next` or `backlog` only when the owner places it: until 2026-11-26 `backlog` went on every issue the owner opened, 92 of 114 open issues carried it, and it said nothing. An issue that does not reproduce, or works again with no commit shown to fix it, is not closed: it gets a comment - what was tested, on which version, what would settle it - and the labels `investigate` and `low-priority`.
- **[localrule.32.labels](WORKFLOW.md#localrule.32.labels): the project's Status, not the labels.** On 2026-12-18 the owner moved the plan for the next release from the `next` label to the Status field of the GitHub project "sd-webui-forge-model-manager", whose options are Low Priority, Todo, Next, Fixed in RC and Done. All 106 open issues were on the project; 7 were in Next, and only one of them carried `next`, so a pick by the label saw one issue of seven. The owner said `backlog` was not used either: its 16 open issues sat in Todo (13), Next (2) and Low Priority (1). Both labels stayed on GitHub, at the owner's word, and are no longer read. `low-priority` gave way to the Low Priority status, so priority is kept on the project alone.

- **[localrule.33.outsidepr](WORKFLOW.md#localrule.33.outsidepr): an outside pull request goes in as theirs.** PR #469 fixed #468 (Esc reaching the WebUI's own handler) and was opened against `main`, the default branch, 89 commits behind local dev; it conflicted with dev's #444 work in one file, two hunks. The first proposal rebuilt it on dev through the whole loop as the owner's commit. The owner answered that this made the owner do the whole process: the aim is to take the contributor's change in the fairest way when it solves the issue, the owner's naming rules do not apply to a pull request, and the owner cannot take the name on the contributor's commit. The pull request was to be merged into `rc`, local dev then updated from `rc`, and the small fixes it needed added there by the project, as the conflict was not the contributor's doing. It merged into `rc` with no conflict and the 16 Esc suites passed there; it came into dev as 4fa804b, the conflict resolved and `group_place_test` fixed, and 0.92.6 followed as 57fb281 (2026-12-04).

- **[localrule.40.asreported](WORKFLOW.md#localrule.40.asreported): the symptom as it was reported.** #477 was reported as a progress figure that goes to 40-60% and then directly to 100%. The issue, filed a minute later, said that the number "stays there" and that the file was "a model file", a few gigabytes; its title said "stops". Neither was reported. Taking the issue, the session looked for a stall in the server's count, the poll and the dialog, and found none: the page looked once a second, and a 218 MB LoRA can be done in one or two. The report itself, read from the log of the session that filed the issue, led there (2026-12-16).
- **[localrule.41.onecase](WORKFLOW.md#localrule.41.onecase): the faults of one case, one issue.** The owner reported one Send, two chips with the same name under the prompt, one green and one yellow saying "downloaded". Tracing it found two faults: the two chips were never merged, and the yellow one said "downloaded" for a file in a LoRA folder, from which Forge loads no embedding, with nothing fetched. #503 was filed for the first, and the session asked whether to file the second on its own, recommending it. The owner: "file single issue for both. both found in same image, they should be handled together" (2026-12-17). Not proposed for the core, the owner's choice.
- **[localrule.50.offerissue](WORKFLOW.md#localrule.50.offerissue): an issue offered before it is worked on.** On 2026-12-21 the owner asked for the "next issue". The session took #236, the first in the project's Next column and its only bug, and investigated it at once: both Send paths read, the live database counted read-only, the fix sized. Only then did it ask its questions. The owner: "before start working on it, you are supposed to ask me if i need this issue and give me alternatives". The seven Next issues were then offered side by side; the owner asked how far #236's investigation had gone and how big its fix was, and took it.

<a id="background.writeplan"></a>

## 2. Write the plan

### Where these come from

- **[localrule.3.pageui](WORKFLOW.md#localrule.3.pageui): the page.** model-manager's rules 2.6 and 2.9 named its UI as a page and a window, its actions as the page shows them, and asked for mock-ups the owner can press on the WebUI's own stylesheets. The core names UI and actions for any project; the page and its stylesheets are this project's.

- **[localrule.4.livedata](WORKFLOW.md#localrule.4.livedata): the live database.** model-manager's rule 2.3 named the live database among a plan's costs. The core names data already stored, for any project; the live database is this project's.

*Learned on #481, 2026-12-08:*

- **[localrule.11.yesno](WORKFLOW.md#localrule.11.yesno): a yes-or-no question is worded once.** On #481's follow-up 2 (2026-12-08) a question's heading asked "Should the NSFW switch and the level picks also wait for Apply?" and its numbered line "leave them drawing at once?", recommending leaving them. The owner answered "3 no", which meant the opposite under each; it was asked again, and the owner: "no apply for nsfw switches".

*Learned on #485, 2026-12-09:*

- **[localrule.12.boxwidth](WORKFLOW.md#localrule.12.boxwidth): "may be cut" was every choice.** #485's plan put the Uploaded button in the toolbar's 150 px rule and said "'Uploaded (Last ~1.5 years)' may be cut, which the probe measures", and three plan reviews passed it. The probe, run while building commit 4, found 107 px for the text and every choice wider: "Uploaded (Last ~30 days)" 157 px, "(Last ~12 months)" 176, even "(All time)" 120. Order's choices are cut too, all but Shuffled. The owner kept 150 px: "1 A, but open issue to custom widths for buttons based on window width" (#486).

*Learned on #495, 2026-12-13:*

- **[localrule.24.questionblock](WORKFLOW.md#localrule.24.questionblock): one shape for a question, an Answer line last.** #495's first round asked eight questions, each a heading, a paragraph with the case and its counts, lettered options with the recommendation marked, and a for and against table. The owner (2026-12-13): "i like this document question format, save it for future, but with minor fix, end of a question, add "Answer: " to my put my answer, otherwise i have to make space for it." Their answers had gone in as words typed onto the end of a question's last paragraph (" ar", " A") or as a new paragraph made for them.

- **[localrule.28.outsidecalls](WORKFLOW.md#localrule.28.outsidecalls): 4 requests became 1,500, said in a table of costs.** #492 had a large file asked for in pieces of 16 MB, where each connection had asked for one long part. The plan said it in one row of its costs - "A 24 GB checkpoint takes about 1,500 requests where it took 4" - and commit 2's message in half a sentence. The owner approved both, and learned it from a side note once the commit was built (2026-12-15): "wait what? i didnt realize we ask for pieces separately, i thought its still 4 pieces, but downloaded in memoery that way."

- **[localrule.29.othertools](WORKFLOW.md#localrule.29.othertools): is this industry standard.** Told why #492 asks for 16 MB pieces, with the project's own measurements, the owner (2026-12-15): "i need better evidence for this, is this industry standard, what other libs use this, if so, whats their config." Read from their source in one turn: boto3 8 MB, `hf_transfer` 10, Google Cloud Storage 32, s5cmd 50, rclone 64, pget 125, and aria2 the other way, with long ranges. The comparison also showed what the plan had missed: those tools wait longer on a refusal, and #492 then did.

- **[localrule.30.oldway](WORKFLOW.md#localrule.30.oldway): the old way was the way out.** #492's plan removed the code that fetched a file in parts in its fourth commit, and never asked. The owner, with the second commit built (2026-12-15): "we need to fallback to old download method if it keeps failing. we need a way to download file. old one downloaded files even with delay. we need that as fallback for sure." The fourth commit was dropped.

- **[localrule.39.textsays](WORKFLOW.md#localrule.39.textsays): the note did not say it.** #466's plan made Never synced the Sync dialog's first choice, and said under its costs that New version badges would no longer update by default: "The new note says so once." The note's text, quoted whole in the same plan, had no word of the badges. The plan review and the third commit's build review both passed it; a side agent told the owner after that commit (2026-12-16), and the fourth commit added the sentence.
- **[localrule.42.drawnoptions](WORKFLOW.md#localrule.42.drawnoptions): the options, drawn.** #479's plan asked where the gallery's own model goes in the Resources dialog: A, in the image's own order, recommended, or B, first under Other resources, with a for and against table. The owner: "its not clear where new row appear based on A". The next answer drew one made-up list as it is today, under A and under B, and counted where A puts the row over about 303,000 gallery images: alone 16%, first of several 19%, in the middle 38%, last 26%. The owner chose B (2026-12-17).
- **[localrule.43.usersetting](WORKFLOW.md#localrule.43.usersetting): the number was the user's already.** #502's first plan had Load more from Civitai fetch up to 100 images of each version. The Model Manager's Load More Images already went by a setting, Civitai images per page (5 to 200), which the plan did not name, and its fresh review did not either. The owner, in a comment on the plan (2026-12-17): "this is already configured by user, has to use that number". The plan then read that setting, its text and its tabs changed with it, and Civitai was asked whether it takes fewer than 100.
- **[localrule.45.samemechanism](WORKFLOW.md#localrule.45.samemechanism): another way than the page's.** #228's first answer weighed two designs: A, the on-site check in the server's filter loop, and B, hiding marked cards in the page, and recommended B on cost alone. Every other "Checked here, after the search" box runs in that loop; B would have hidden cards after drawing them, left pages short with no refill, and stayed out of the status line's counts. The owner: "isn't B just going out of way how things are done in that page?" The recommendation changed to A, which the owner took (2026-12-17).
- **[localrule.47.callers](WORKFLOW.md#localrule.47.callers): the chips reached it too.** #504's plan pressed Forge's refreshes in `finishResourceDownload` for a download from the Resources dialog that landed while another ran. A chip's Download under the prompt reaches the same function (`chips.mjs` calls `downloadResource`); neither the plan nor its fresh review named it. The build review found it from the code, and the owner was asked after the build whether to keep it, and kept it (2026-12-18).
- **[localrule.49.costsnotquestions](WORKFLOW.md#localrule.49.costsnotquestions): a consequence asked as a question.** #168's plan (2026-12-06) asked, with three options, about one call per batch showing a queued task as four tiles in the Generations tab, where every tile still opened and sent; the owner: "i feel like we are just making more issues than fixing them and i'm disliking spewing out new issues more. this feels more like making issue sake of making one". #202's plan (2026-12-20), with every LoRA tag decided to go back as the image wrote it, asked whether the tags Forge cannot read - which make Forge unload every LoRA of that prompt, read in its code - should get an issue of their own; the owner: "why this is an issue of this extension, we should just put lora as provided to prompt, we cant fix whqat we dont know. also, how putting this as is not part of this issue? we are not fixing anything, we are putting what we got as is. it doesnt need new issue, nor new plan. it should have been covered by previous plan." The first lesson sat in one machine's memory until then ([rule.loopchange](core/WORKFLOW.md#rule.loopchange)).
- **[localrule.51.statedchecks](WORKFLOW.md#localrule.51.statedchecks): a stated behaviour with no check.** #505's plan said the popup covered a generation's plan "the second ask after Forge's checkpoint refresh included", and its tests checked the first ask alone. The build review moved the second ask out of the popup, in each of the two functions that make it, and both breaks passed all four suites (8 passed, 0 failed each). The plan had gone out on the short path, with no plan review; two checks were added before the commit (2026-12-22). And a decision with no check: #506's first question chose that a version's gallery images always count, not only when fewer than 5 images name the version, and its check used 2 naming images, on which both rules answer 8. The build review built the option not chosen, and nine suites passed it. Three behaviours the change stated had no check either: an image in two versions' galleries, `sgm_uniform`, and the image's own column. Its plan had been through a plan review; the checks were added before the commit (2026-12-22).
- **[localrule.52.listsize](WORKFLOW.md#localrule.52.listsize): 12 rows drawn, 200 counted.** #507's plan counted 200 samplers for its settings table in Neo with the extra samplers extension. Its mock-up drew 12, in a panel at most 980 px wide, with no sort and no search. The plan review said nothing of the row count, sorting or searching, and listed the mock-up's widths as not checked. In the real window on a 1920 px screen, a name's menu stood up to about 980 px from the name. The owner, on the built table (2026-12-23): "they are too wide for context", "theres need a way to switch between sort by name and sort by image count", then "ability to search lists". Two more commits followed, 0.111.6 and 0.111.8: 544 lines added, 51 removed.

<a id="background.planreview"></a>

## 3. Plan review

### Where these come from

*Learned on #495, 2026-12-13:*

- **[localrule.25.answerswrite](WORKFLOW.md#localrule.25.answerswrite): a write of answers is no round.** #495's first round asked its questions; the owner answered them, and asked in chat for Hires fix and ADetailer drawn as tables. The agent announced the write as a second round, with a fresh review. The owner (2026-12-13): "why second round, i just answered questions, nothing else in plan changed." The answers needed none: each picked an option the first review had read. The tables were the one change outside the questions, about 40 lines already measured in the mock-up; asked, with the cost of the first review (279,150 tokens, 13 min 53 s), the owner chose to skip a review for them, and commit 1's build review read them against the Final. Proposed for core: reverse-ponytail#60.
- **[localrule.44.linkafterreview](WORKFLOW.md#localrule.44.linkafterreview): answered before the review was in.** #502's first plan went to its reviewer, and the same message gave the owner the doc's link and said nothing was needed yet (2026-12-17). The owner answered question 1 and commented while the review ran, and questions 3 to 6 before its findings could be given. Two of the 12 bore on them: a press in an opened group fetches for every version searched (question 6), and loading the groups again exists already (question 3). The doc was being typed in, so they went into chat first.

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

*Brought from the core's backgrounds as they stood in 0.12.0, word for word but for the key each opens with, 2026-12-15; the core retired these rules, or cut this part of them, between 0.16.0.115 and 0.20.0.119:*

- **[localrule.34.factual](WORKFLOW.md#localrule.34.factual): public comments stay factual.** The draft summary for sd-webui-forge-model-manager#214 opened with a line thanking the reporter; the owner had that line removed and the rest of the summary reworded to match (2026-10-11).

*Learned on #501's follow-up, 2026-12-18:*

- **[localrule.46.placeholders](WORKFLOW.md#localrule.46.placeholders): a changelog line's placeholders dropped on GitHub.** #501's follow-up (0.109.3, 2026-12-18): the changelog line wrote `Show <kind> <name> in Civitai Images` outside code (backticks added here), and the build review said GitHub would drop both; they were put in backticks before the commit. GitHub's markdown endpoint (`gh api markdown`, gfm) rendered `Download to <name>.partial` as "Download to .partial": 0.20.9's line, written so in 4231549 (2026-09-27), read that way on GitHub until it was put in code on 2026-12-18.

<a id="background.preparecommit"></a>

## 6. Prepare the commit

### Where these come from

*Learned on #480 and #488, 2026-12-09:*

- **[localrule.14.fixeslast](WORKFLOW.md#localrule.14.fixeslast): "fixes" on the last line.** Both commits were prepared with "fixes #N" ending the first line, as 32 earlier commits since 2026-11-17 had it. The owner: "we usually put fixes as last line". 269 commits carry it as a line of their own. 039ade5 was reworded to 160b345 on the same tree, its tag moved, nothing pushed. "refs #N" sits in the first line in 68 commits and on a line of its own in 121; the owner said nothing of it.

*Brought from the core's backgrounds as they stood in 0.12.0, word for word but for the key each opens with, 2026-12-15; the core retired these rules, or cut this part of them, between 0.16.0.115 and 0.20.0.119:*

- **[localrule.35.issueline](WORKFLOW.md#localrule.35.issueline): an outside user's issue is named with "refs".** The commit for sd-webui-forge-model-manager#241 and sd-webui-forge-model-manager#364 said "Fixes #241, fixes #364"; the owner had sd-webui-forge-model-manager#364 named with "refs" (2026-10-29). #364 is an outside user's report. Why was not said; likely so the issue stays open until its reply is posted after the release, rather than closing when `main` gets the commit.

- **[localrule.35.issueline](WORKFLOW.md#localrule.35.issueline): the owner's issue, "fixes" on its last commit.** #474, which the owner opened, was built in four commits, each saying "refs #474", the last (487be6a, 0.93.2) too: when `main` got them on 2026-12-05, #474 stayed open, while #459's last commit, "fixes #459", closed its issue in the same push. The owner asked why it carried refs; they closed #474 by hand, and a comment named the commit (2026-12-05).

- **[localrule.35.issueline](WORKFLOW.md#localrule.35.issueline): a follow-up's last commit says "fixes" too.** #479's follow-up (0.109.2) was taken on the owner's "this should refs to that issue", and its plan, its Final and its prepared commit said "Refs #479"; #479's first commit, bcc6cb5, already said "Fixes #479" and was on `rc`. After their review the owner asked "shouldnt commit have fixes #"; the unpushed commit was reworded (2b87db7), its tag moved (2026-12-17).

- **[localrule.36.noattribution](WORKFLOW.md#localrule.36.noattribution): No attribution in a commit, a tag or a pull request**, whatever a system note asks: no `Co-Authored-By`, no `Claude-Session`, no "Generated with". They went into 409 of 417 commits unasked, and removing them meant rewriting the whole history and recreating the repository (2026-10-08).

- **[localrule.37.identity](WORKFLOW.md#localrule.37.identity): Commit only as the project's own identity**, set repo-locally. A global git identity on the same machine belongs to someone else; local `pre-commit` and `pre-push` hooks refuse any other author or committer. Never bypass them.

- **[localrule.38.versioning](WORKFLOW.md#localrule.38.versioning): a commit put ahead moves the build (#456, 2026-11-30).** 0.88.5 was prepared as build 832, `git rev-list --count HEAD` plus one at the time. A one-line fix of the agents checker (badc59c) was then committed ahead of it, and 0.88.5 went in as the 833rd commit, its `version.json` and changelog line still saying 832; `version_test` passes on any number the two files share. It was found after the commit, and amended to 833 on the owner's yes (0c4be6e), its tag moved, nothing pushed.

- **[localrule.48.runlogs](WORKFLOW.md#localrule.48.runlogs): the counts were only in the conversation.** #504's runs of HEAD's code - the new suite and five changed suites - printed to the conversation alone. After a compaction their counts could not be printed again as rule.message asks, and the six suites ran again on HEAD's copy, about 111 s, for the commit message (2026-12-18).

<a id="background.buildreview"></a>

## 7. Build review

### Where these come from

- **[localrule.31.latecode](WORKFLOW.md#localrule.31.latecode): a fallback no agent had read.** #492's second commit had its build review, and then got the owner's fallback and a longer wait for a busy server: 1,179 lines added where 937 were. The ask said that no agent had read them, and the commit was made. The third commit's review (2026-12-16; 218,458 tokens, 8 min 38 s) was asked to read the fallback too and found that a line down for a minute left its empty part files behind, so every later resume went the old way; that a stray part file was read as one of its parts; and that a Cancel pressed while it tried was lost. It also found a wrong file marked Complete, in code the second commit's own review had read.
- **[localrule.53.unreadparts](WORKFLOW.md#localrule.53.unreadparts): parts no agent had read.** #221's second commit was changed after its build review, by the review's fixes and by one addition the owner folded in. The third commit's reviewer was handed those parts by name. It found three faults in them, and beside them an older one that could end a download as complete with a wrong file (2026-12-24).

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

- **[localrule.10.agenttimes](WORKFLOW.md#localrule.10.agenttimes): times of past runs.** model-manager's rule A.1 gave its own runs' times for judging one agent's time. The core judges it from past runs of the kind; its backgrounds held this project's measurements until core 0.23.6.139 (reverse-ponytail#81) took them out, as they depend on the model, and the core now judges from the project's own runs. Those the core held, from 2026-11: an agent's own time is about 76 s to start, 3.7 s a turn and 6.5 s per 1,000 tokens it writes, thinking included, its tools about a tenth of it (115 runs of 108 agents, fit R² 0.86, 2026-11-10; scripts and data in git-ignored `tests/work/agent-timing/`). Of 15 batches run side by side, the 10 whose one agent was estimated at over 7.5 minutes waited 1.3 to 2.6 times less; of the 5 at 7.5 minutes or under, two short commit reviews waited longer than one agent would have (0.7 and 0.9 times), and the rest 1.0 to 1.8 times less. #406's plan review, split in two, took 4 min 20 s and 5 min 53 s (144,551 and 174,344 tokens); agents that read one suite each took 131 to 238 k tokens, and a read-only analysis by xhigh agents, one path of 7 to 25 files each, 270 to 480 k. The token range of the rule's reviews, one agent each, measured from 2026-11-10 to 2026-12-21, runs from 107,650 (#471's build review of a move) to 395,864 (#202's plan review). #495's four reviews (2026-12-13), one agent each, ran past the 8 minutes the rule then said: its plan review 13 min 53 s (279,150 tokens, 84 tool calls), round 3's plan review 7 min 1 s (268,303, 50), commit 1's build review 9 min 52 s (235,774, 38), and commit 2's 10 min 24 s (214,713, 33); the rule became 4 to 14 minutes. #492's four (2026-12-15 and 16), one agent each: its plan review took 23 min (about 235,000 tokens), and its build reviews 9 min (185,000), 17 min (223,000) and 8 min 38 s (218,458); the rule became 4 to 23. #202's plan review (2026-12-20), one agent, which built the change in a copy and probed it, took 32 min 47 s (395,864 tokens, 118 tool calls), and its build reviews 6 min 56 s (188,603, 44) and 12 min 35 s (251,231, 48); the rule became 4 to 33.
- **[localrule.19.agentcopy](WORKFLOW.md#localrule.19.agentcopy): a copy that runs suites lives under `tests/work/`.** A build review on 2026-12-12 was briefed, as [rule.ownfolder](core/WORKFLOW.md#rule.ownfolder) says, to make its copy under the session's scratchpad in WSL's `/tmp`. Windows' `node.exe` started there, from `\\wsl.localhost\...`, and the suite threw `ERR_INVALID_FILE_URL_PATH` at its first `fileURLToPath(import.meta.url)`; the reviewer timed the suites with WSL's own node instead, whose times are not comparable with the runner's. Windows' Python was already known to fail the same way (`tests/AGENTS.md`).
