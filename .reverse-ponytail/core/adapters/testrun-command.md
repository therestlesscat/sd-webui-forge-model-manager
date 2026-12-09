# Adapter: the full test run, by a command

The project's full test run (`adapter.testrun`) is one command, named in the settings.

- The command is `adapters.testrun.command` in `.reverse-ponytail/settings.json`, run from the project's top folder, and its time limit in seconds is `adapters.testrun.timeout`.
- It runs in its own call, under that limit, never chained to another command (`rule.testrun`): as `timeout <seconds> <command>` where the shell has `timeout`, and in the background where the agent's own call is capped below the limit. A run cut off by the limit has failed.
- Its exit code is its result: 0 passed, anything else failed. The result is read before the commit is asked for.
- A failing run is reported with the lines that name what failed, and the commit is not asked for until it passes.
