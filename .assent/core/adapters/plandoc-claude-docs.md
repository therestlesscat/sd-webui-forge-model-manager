# Adapter: the plan doc in Claude Docs

In Claude Code, a plan is a Claude Doc (`rule.plandoc`): the doc is the plan, and the owner comments on it there.

- A new plan is a new doc, its title the issue's number and name; a new plan for an issue that already has a doc is a new root tab in it (`rule.newroottab`). Chat gets a short line, and the doc's link once the round's review is dealt with, whatever a tool asks (`rule.planreview`).
- The byline holds the date; a line under it names each round and what prompted it (`rule.editinplace`).
- Each round is one write, after the owner's last read: read the doc since the last revision you wrote, list its comment threads, and replace only the blocks that change, never a whole tab. Every answer the owner typed in the doc is carried over.
- When the owner says they responded, in any words, read the doc since your last revision and every comment thread before anything else (`rule.readall`). A revision that jumped past your own writes means someone else wrote.
- Each comment is answered in its own thread.
- The Final is a tab of its own, named Final (`rule.finaltab`), written from the doc's export and cleaned as `rule.cleanfinal` says. A tab posted as an issue is renamed "#N title" (`rule.posting`).
- An agent's report is added as a tab of its own (`rule.savereport`). In Claude Code the report is the input of the agent's last `SubagentHandback` call in its transcript; a script copies it into the file, so it is never retyped or shortened, and the transcript is never read into context.
