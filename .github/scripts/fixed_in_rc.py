"""
Label each issue a commit on rc says it fixes, until the fix reaches main,
and set its Status on the project to STATUS.

GitHub acts on "Fixes #N" only on the default branch, main, where it closes
the issue. rc is where a release is tried first: an issue fixed there is done
but not yet released, and stayed open with nothing to say so. Every commit on
rc not yet on main is read - not only the latest push, so a run missed or
started by hand catches up - and each open issue it names with one of
GitHub's closing words gets LABEL and a comment naming the commits. One that
has the label already, or is closed, is left alone; pull requests too.

Its Status on the project is set to STATUS whenever it is not that already,
so an issue labelled before the Status was set catches up too. The project
belongs to the account, which the workflow's own token cannot reach: the
Status needs PROJECT_TOKEN, a classic token with the project, read:org and
read:discussion scopes - gh's project commands ask for organization and team
fields even on a user's project, and fail without the last two. Without the
token the labels and comments still go on, and the run says the Status was
skipped.

    python .github/scripts/fixed_in_rc.py            # label (needs gh, GH_TOKEN)
    python .github/scripts/fixed_in_rc.py --dry-run  # say what it would label and set
"""
import json
import os
import re
import subprocess
import sys

LABEL = "fixed-in-rc"
RANGE = "origin/main..origin/rc"
# Actions names the repository it runs for; a run by hand falls back to this one.
REPOSITORY = os.environ.get("GITHUB_REPOSITORY") or "therestlesscat/sd-webui-forge-model-manager"
PROJECT_OWNER = "therestlesscat"
PROJECT_NUMBER = "2"
STATUS_FIELD = "Status"
STATUS = "Fixed in RC"

# GitHub's own closing words, any tense, an optional colon, this repository's
# issue: https://docs.github.com/en/issues/tracking-your-work-with-issues/linking-a-pull-request-to-an-issue
CLOSING = re.compile(r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)\b", re.IGNORECASE)


def run(*command, token=None):
    env = None
    if token:
        env = {**os.environ, "GH_TOKEN": token}
    try:
        return subprocess.run(command, check=True, capture_output=True, text=True, encoding="utf-8",
                              env=env).stdout
    except subprocess.CalledProcessError as error:
        # gh says why - an expired token, a missing scope - only on stderr, which is captured.
        print(error.stderr, file=sys.stderr)
        raise


def fixed_on_rc():
    """{issue: [(short sha, subject), ...]}, oldest commit first."""
    named = {}
    log = run("git", "log", "--reverse", "--format=%h%x1f%s%x1f%B%x1e", RANGE)
    for entry in filter(str.strip, log.split("\x1e")):
        sha, subject, body = entry.strip().split("\x1f", 2)
        for number in dict.fromkeys(int(n) for n in CLOSING.findall(body)):
            named.setdefault(number, []).append((sha, subject))
    return named


def open_issues():
    """{number: set of label names}; pull requests are not listed."""
    issues = json.loads(run("gh", "issue", "list", "--repo", REPOSITORY, "--state", "open",
                            "--limit", "1000", "--json", "number,labels"))
    return {issue["number"]: {label["name"] for label in issue["labels"]} for issue in issues}


def project_items(token):
    """{issue number: (item id, status or None)} for this repository's issues on the project."""
    listed = json.loads(run("gh", "project", "item-list", PROJECT_NUMBER, "--owner", PROJECT_OWNER,
                            "--format", "json", "--limit", "10000", token=token))
    items = {}
    for item in listed["items"]:
        content = item.get("content") or {}
        if content.get("type") == "Issue" and content.get("repository") == REPOSITORY:
            # gh names each field's key after the field, in lower case.
            items[content["number"]] = (item["id"], item.get(STATUS_FIELD.lower()))
    return items


def status_option(token):
    """(project id, field id, option id) of STATUS, found by name, so no id is kept here."""
    project = json.loads(run("gh", "project", "view", PROJECT_NUMBER, "--owner", PROJECT_OWNER,
                             "--format", "json", token=token))
    fields = json.loads(run("gh", "project", "field-list", PROJECT_NUMBER, "--owner", PROJECT_OWNER,
                            "--format", "json", token=token))["fields"]
    field = next((f for f in fields if f["name"] == STATUS_FIELD), None)
    option = field and next((o for o in field.get("options", []) if o["name"] == STATUS), None)
    if not option:
        sys.exit(f"::error::Project {PROJECT_NUMBER} has no {STATUS_FIELD} field with the option {STATUS}.")
    return project["id"], field["id"], option["id"]


def to_set(named, opened, items):
    """The named open issues whose Status is not STATUS yet, oldest number first."""
    return [number for number in sorted(named)
            if number in opened and items.get(number, (None, None))[1] != STATUS]


def set_status(numbers, items, token):
    if not numbers:
        return
    project_id, field_id, option_id = status_option(token)
    for number in numbers:
        item_id = items.get(number, (None, None))[0]
        if item_id is None:
            # Not on the project yet: adding it gives its item, as the board would.
            added = json.loads(run("gh", "project", "item-add", PROJECT_NUMBER, "--owner", PROJECT_OWNER,
                                   "--url", f"https://github.com/{REPOSITORY}/issues/{number}",
                                   "--format", "json", token=token))
            item_id = added["id"]
        run("gh", "project", "item-edit", "--id", item_id, "--project-id", project_id,
            "--field-id", field_id, "--single-select-option-id", option_id, token=token)
        print(f"#{number} set to {STATUS}")


def main(dry_run):
    named = fixed_on_rc()
    token = os.environ.get("PROJECT_TOKEN")
    if dry_run:
        for number, commits in sorted(named.items()):
            print(f"#{number}: {', '.join(sha for sha, _ in commits)}")
        print(f"{len(named)} issues named by commits in {RANGE}")
        try:
            numbers = to_set(named, open_issues(), project_items(token))
        except (OSError, subprocess.CalledProcessError) as error:
            print(f"{STATUS_FIELD} not read: {error}")
            return
        print(f"{STATUS_FIELD} would be set to {STATUS} on: "
              f"{', '.join(f'#{n}' for n in numbers) or 'none'}")
        return
    opened = open_issues()
    for number, commits in sorted(named.items()):
        if number not in opened or LABEL in opened[number]:
            continue
        lines = "\n".join(f"- {sha} {subject}" for sha, subject in commits)
        run("gh", "issue", "edit", str(number), "--repo", REPOSITORY, "--add-label", LABEL)
        run("gh", "issue", "comment", str(number), "--repo", REPOSITORY, "--body",
            f"Fixed on `rc`, not yet released:\n\n{lines}\n\nIt closes when this reaches `main`.")
        print(f"#{number} labelled {LABEL}")
    if not token:
        print(f"::warning::PROJECT_TOKEN is not set: {STATUS_FIELD} was not set to {STATUS}.")
        return
    items = project_items(token)
    set_status(to_set(named, opened, items), items, token)


if __name__ == "__main__":
    main("--dry-run" in sys.argv[1:])
