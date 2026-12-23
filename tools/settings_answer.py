"""
The settings window's stand-in answer for the browser suites (#320).

The window draws every setting from what the server says - its group, name,
tab heading, tags, badges and the switch it sits under - so a suite that
makes up that answer by hand tests a window no server would draw. This
writes the real one, at every default: every setting registered as Forge
registers it (ui/settings.on_ui_settings, against stand-ins for Forge's
option types, as settings_api_test does), then api.settings.described().

Run by hand, with the WebUI's Python, after a setting is added or changed:

    python tools/settings_answer.py

It writes tests/js/settings_answer.json, and docs/settings.md - the settings
page the README links to - from the same answer (#471): the README's own
tables were written by hand, and 8 settings never got a row.
tests/py/settings_registry_test.py fails while either file says something
else.
"""
import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TESTS = os.path.join(ROOT, "tests")
OUT = os.path.join(TESTS, "js", "settings_answer.json")
PAGE = os.path.join(ROOT, "docs", "settings.md")


class OptionInfo(object):
    def __init__(self, default=None, label="", component=None, component_args=None, onchange=None,
                 section=None, refresh=None, comment_before="", comment_after="", infotext=None,
                 restrict_api=False, category_id=None):
        self.default, self.label, self.component = default, label, component
        self.component_args, self.onchange, self.section = component_args, onchange, section
        self.category_id, self.do_not_save = category_id, False
        self.comment_before, self.comment_after = comment_before, comment_after

    def info(self, info):
        self.comment_after += "<span class='info'>(%s)</span>" % info
        return self


class OptionHTML(OptionInfo):
    def __init__(self, text):
        super().__init__(str(text).strip(), label="")
        self.do_not_save = True


class Options(object):
    def __init__(self):
        object.__setattr__(self, "data", {})
        object.__setattr__(self, "data_labels", {})

    def __getattr__(self, key):
        if key in self.data:
            return self.data[key]
        if key in self.data_labels:
            return self.data_labels[key].default
        raise AttributeError(key)

    def add_option(self, key, info):
        self.data_labels[key] = info
        if key not in self.data and not info.do_not_save:
            self.data[key] = info.default


def build():
    """The answer, as the server would give it with every setting at its default."""
    for path in (ROOT, TESTS):
        if path not in sys.path:
            sys.path.insert(0, path)
    import webui_stub
    webui_stub.install()
    from modules import shared
    shared.opts, shared.OptionInfo, shared.OptionHTML = Options(), OptionInfo, OptionHTML
    from model_manager.ui import settings as ui_settings
    from model_manager.api import settings as api_settings
    ui_settings.on_ui_settings()
    return api_settings.described()


def text(answer):
    return json.dumps(answer, indent=1, ensure_ascii=False, sort_keys=False) + "\n"


# ------------------------------------------------------------ the settings page
_LINK = re.compile(r"<a href='([^']*)'[^>]*>(.*?)</a>")
_TAG = re.compile(r"<[^>]+>")
# GitHub reads <lora:x:0.8> as a link and drops it, and a | ends a table cell.
_MARKDOWN = re.compile(r"([\\<>|*])")


def _escaped(markup):
    return _MARKDOWN.sub(r"\\\1", html.unescape(_TAG.sub("", markup))).replace("\n", " ")


def _description(markup):
    """What Forge's page shows under a setting, as Markdown: its links kept -
    the presets' downloads - where the answer's `info` drops them."""
    parts, at = [], 0
    for link in _LINK.finditer(markup):
        parts.append(_escaped(markup[at:link.start()]))
        parts.append("[%s](%s)" % (_escaped(link.group(2)), html.unescape(link.group(1))))
        at = link.end()
    parts.append(_escaped(markup[at:]))
    words = "".join(parts).strip()
    # Forge wraps a description in brackets (OptionInfo.info), as _plain says.
    if words.startswith("(") and words.endswith(")"):
        words = words[1:-1].strip()
    return words


def _default(s):
    value = s["default"]
    if s["kind"] == "bool":
        return "on" if value else "off"
    if s.get("switch"):
        return "on" if value == s["switch"][0] else "off"
    if s["kind"] == "choice":
        return _escaped(next((label for label, v in s["choices"] if v == value), str(value)))
    if s["kind"] in ("text", "secret"):
        # A | splits a table cell even inside a code span.
        return "`%s`" % str(value).replace("|", "\\|") if value else "empty"
    return _escaped(str(value)) or "empty"


def _applies(s, settings):
    """The window's own words for a setting under another (idleBecause, settings.mjs)."""
    if not s.get("under") or s["under"][0] not in settings:
        return ""
    key, value = s["under"]
    parent = settings[key]
    if parent["kind"] == "secret":
        return "Applies once an API key is set."
    name = _escaped(parent.get("name") or parent["label"])
    if value is True:
        return "Applies while “%s” is on." % name
    words = next((label for label, v in parent.get("choices", []) if v == value), str(value))
    return "Applies while “%s” is %s." % (name, _escaped(words))


def page(answer):
    """docs/settings.md, from the answer build() just made: each group's
    settings as the window lists them. The descriptions are read from Forge's
    page as build() registered it, for their links."""
    from modules import shared
    labels = shared.opts.data_labels
    settings, badges = answer["settings"], answer["badge_labels"]
    lines = ["# Settings", "",
             "<!-- Written by tools/settings_answer.py from the settings themselves: "
             "run it after a setting changes, rather than editing this file. -->", "",
             "Every setting of the extension, in the groups the settings window lists it in. "
             "How the window works: the README's [Settings](../README.md#settings).", ""]
    for group in answer["groups"]:
        keys = [k for k in answer["order"] if settings[k]["group"] == group["id"]]
        if not keys:
            continue
        tabbed = group["id"] != "tabs"
        lines += ["## " + group["label"], "",
                  "| Setting |%s Default | What it does |" % (" Tab |" if tabbed else ""),
                  "|---------|%s---------|--------------|" % ("-----|" if tabbed else "")]
        for key in keys:
            s = settings[key]
            name = _escaped(s.get("name") or s["label"])
            name += "".join(" *%s*" % badges[b] for b in s.get("badges") or [])
            markup = getattr(labels.get(key), "comment_after", "") or s["info"]
            words = " ".join(w for w in (_description(markup), _applies(s, settings)) if w)
            cells = [name] + ([_escaped(s["heading"])] if tabbed else []) + [_default(s), words]
            lines.append("| " + " | ".join(cells) + " |")
        lines.append("")
    return "\n".join(lines)


if __name__ == "__main__":
    answer = build()
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(text(answer))
    print("wrote", OUT)
    with open(PAGE, "w", encoding="utf-8", newline="\n") as f:
        f.write(page(answer))
    print("wrote", PAGE)
