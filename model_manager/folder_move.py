"""
Move (#470): every model file under one root of a type, to another root of
the same type, one file at a time - each with its side files, its subfolders
kept, and its library row, pin and generations' links following it.

On one drive a file's move is a rename (`relocate`). Across drives the model
file is copied here in chunks to `<name>.mm-moving` beside its target, given
the original's times, renamed to its name once whole, and only then is the
original removed: the bar moves inside a large file, Cancel stops mid-file,
and nothing half-copied ever carries a model's name. Nothing is written over;
a file that cannot move stays where it was, with its row.

Run as a job of its own kind ("move", `jobs.py`); what holds while it runs,
what it points at the new place and its dialog come in later commits.
"""
import os
import shutil
import stat
import threading
from typing import Any, Dict, List, Optional, Tuple

from .console import say
from . import folder_walk
from .model_dirs import (MODEL_EXTENSIONS, _move_one, _same, companions, find_model_files, folder_of,
                         put_back, relocate)

TEMPORARY = ".mm-moving"
CHUNK = 8 * 1024 * 1024


class MoveCancelled(Exception):
    """Cancel pressed while a file was being copied."""


class MoveProgress:
    """What the page reads of a move: its phase, both bars, and what became of each file."""

    def __init__(self, source: str, target: str):
        self.source, self.target = source, target
        self.phase = "finding"            # finding, moving, done, cancelled, failed
        self.found = 0
        self.total_files = self.total_bytes = 0
        self.done_files = self.done_bytes = 0
        self.file_name = ""
        self.file_bytes = self.file_done = 0
        self.moved: List[str] = []
        self.left: List[Tuple[str, str]] = []     # (path, why) - left where it was
        self.failed: List[Tuple[str, str]] = []   # (path, why) - could not move
        self.error: Optional[str] = None

    def fail(self, message: str) -> None:
        self.phase, self.error = "failed", message

    def to_dict(self) -> Dict[str, Any]:
        return {"phase": self.phase, "source": self.source, "target": self.target, "found": self.found,
                "total_files": self.total_files, "total_bytes": self.total_bytes,
                "done_files": self.done_files, "done_bytes": self.done_bytes,
                "file_name": self.file_name, "file_bytes": self.file_bytes, "file_done": self.file_done,
                "moved": list(self.moved), "left": [list(x) for x in self.left],
                "failed": [list(x) for x in self.failed], "error": self.error}


def across_drives(source: str, target: str) -> bool:
    """Whether a file moved from one folder to the other is copied, not renamed."""
    try:
        return os.stat(source).st_dev != os.stat(target).st_dev
    except OSError:
        return os.path.splitdrive(os.path.abspath(source))[0].lower() != \
            os.path.splitdrive(os.path.abspath(target))[0].lower()


class FolderMove:
    """One move of a root's files to another root. `across` forces the copy path (tests); None asks the disk."""

    def __init__(self, db, source: str, target: str, across: Optional[bool] = None, chunk: int = CHUNK):
        self.db = db
        self.source, self.target = os.path.abspath(source), os.path.abspath(target)
        self.across = across
        self.chunk = chunk
        self.progress = MoveProgress(self.source, self.target)
        self._cancelled = threading.Event()

    def cancel(self) -> None:
        self._cancelled.set()

    # ------------------------------------------------------------- the run
    def run(self) -> MoveProgress:
        p = self.progress
        files = self._files()
        if self._cancelled.is_set():
            p.phase = "cancelled"
            return p
        self._remove_leftovers(self.target)
        p.total_files = len(files)
        p.total_bytes = sum(size for _, size in files)
        copied = sum(size for path, size in files if self._across(path))
        if copied:
            free = shutil.disk_usage(self.target).free
            if copied > free:
                p.fail(f"Not enough room on the drive of {self.target}: the files need "
                       f"{copied} bytes, {free} are free.")
                say(f"Move not started: {p.error}")
                return p
        p.phase = "moving"
        for path, size in files:
            if self._cancelled.is_set():
                break
            p.file_name, p.file_bytes, p.file_done = os.path.basename(path), size, 0
            start = p.done_bytes
            if self._one(path, size):
                p.done_files += 1
                p.done_bytes = start + size        # counted once, whatever became of the file
            else:
                p.done_bytes = start               # cancelled mid-file: nothing of it is done
        p.file_name, p.file_bytes, p.file_done = "", 0, 0
        p.phase = "cancelled" if self._cancelled.is_set() else "done"
        say(f"Move from {self.source} to {self.target}: {len(p.moved)} moved, {len(p.left)} left where they were, "
            f"{len(p.failed)} could not move" + (" - cancelled" if p.phase == "cancelled" else ""))
        return p

    def _across(self, path: str) -> bool:
        """Whether this file is copied: asked of its own folder, as a junction inside the root can lead elsewhere."""
        if self.across is not None:
            return self.across
        return across_drives(os.path.dirname(path), self.target)

    def _files(self) -> List[Tuple[str, int]]:
        """
        Each model file whose innermost root is this one, with its size, counted
        as the walk finds them; a root nested inside keeps its own. Temporary
        copies a move cut short left in this root are removed on the way.
        """
        found = []
        for folder, _, names in folder_walk.walk([self.source]):
            if self._cancelled.is_set():
                break
            for name in sorted(names):
                path = os.path.join(folder, name)
                if name.endswith(TEMPORARY):
                    _remove_quietly(path)
                    continue
                if os.path.splitext(name)[1].lower() not in MODEL_EXTENSIONS:
                    continue
                _, root = folder_of(path)
                if root is None or not _same(root, self.source):
                    continue
                try:
                    found.append((path, os.path.getsize(path)))
                except OSError:
                    continue
                self.progress.found = len(found)
        return found

    @staticmethod
    def _remove_leftovers(root: str) -> None:
        """Temporary copies a move cut short left in the target root, removed before any file comes."""
        for folder, _, names in folder_walk.walk([root]):
            for name in names:
                if name.endswith(TEMPORARY):
                    _remove_quietly(os.path.join(folder, name))

    def _one(self, path: str, size: int) -> bool:
        """One file moved, left or failed - True; False when Cancel stopped it mid-file."""
        p = self.progress
        to = os.path.join(self.target, os.path.relpath(path, self.source))
        across = self._across(path)
        try:
            moves, in_the_way = self._copy_across(path, to) if across else relocate(path, to)
        except MoveCancelled:
            return False
        except Exception as e:
            p.failed.append((path, str(e)))
            say(f"Could not move {path}: {e}")
            return True
        if moves is None:
            p.left.append((path, f"{in_the_way} is already there"))
            say(f"Not moved: {path} - {in_the_way} is already there")
            return True
        try:
            self.db.move_version(path, to)
        except Exception as e:
            # Its row could not follow - the database locked by the other WebUI: the file goes back,
            # or the next walk would forget its row and take it for a new file.
            left = put_back(moves)
            why = f"its library row could not follow: {e}" + (f"; left at {', '.join(left)}" if left else "")
            p.failed.append((path, why))
            say(f"Could not move {path}: {why}")
            return True
        p.moved.append(path)
        p.file_done = size
        return True

    def _copy_across(self, path: str, to: str):
        """
        The model file copied in chunks under a temporary name, then its side
        files moved, then the copy renamed and the original removed - all or
        none. Answers (moves made, None), or (None, the path in the way).
        """
        own = companions(path).own
        stem, new_stem = os.path.splitext(path)[0], os.path.splitext(to)[0]
        side = [(c, new_stem + c[len(stem):]) for c in own]
        for _, destination in [(path, to)] + side:
            if os.path.exists(destination):
                return None, destination
        folder = os.path.dirname(to)
        created = _missing_folders(folder)
        os.makedirs(folder, exist_ok=True)
        temporary = to + TEMPORARY
        moved_side = []
        try:
            with open(path, "rb") as source, open(temporary, "xb") as copy:
                while True:
                    if self._cancelled.is_set():
                        raise MoveCancelled()
                    block = source.read(self.chunk)
                    if not block:
                        break
                    copy.write(block)
                    self.progress.file_done += len(block)
                    self.progress.done_bytes += len(block)
            shutil.copystat(path, temporary)
            for source_path, destination in side:
                _move_one(source_path, destination)
                moved_side.append((source_path, destination))
            # Checked again at the rename: a file put there meanwhile is never written over (a POSIX rename would).
            if os.path.exists(to):
                raise FileExistsError(f"{to} is already there")
            os.rename(temporary, to)
        except BaseException:
            _remove_quietly(temporary)
            _take_back(moved_side)
            _remove_empty(created)
            raise
        try:
            _make_writable(path)
            os.remove(path)
        except OSError as e:
            # The original cannot go - held by another program: the copy goes and the side files go back,
            # never the model in both places. A copy that cannot go either is named.
            _take_back(side)
            if not _remove_quietly(to):
                raise OSError(f"the original could not be removed ({e}), and a copy is left at {to}") from e
            _remove_empty(created)
            raise OSError(f"the original could not be removed: {e}") from e
        return [(path, to)] + side, None


def _missing_folders(folder: str) -> List[str]:
    """The folders a makedirs of this one would make, deepest first."""
    made, probe = [], folder
    while probe and not os.path.exists(probe):
        made.append(probe)
        parent = os.path.dirname(probe)
        if parent == probe:
            break
        probe = parent
    return made


def _remove_empty(folders: List[str]) -> None:
    for folder in folders:
        try:
            os.rmdir(folder)
        except OSError:
            break


def _make_writable(path: str) -> None:
    """A read-only file - its bit copied with its times - made removable (Windows refuses to remove one)."""
    try:
        mode = os.stat(path).st_mode
        if not mode & stat.S_IWRITE:
            os.chmod(path, mode | stat.S_IWRITE)
    except OSError:
        pass


def _remove_quietly(path: str) -> bool:
    """Removed, or not there: True. One that cannot go is said, and False."""
    try:
        if os.path.exists(path):
            _make_writable(path)
            os.remove(path)
        return True
    except OSError as e:
        say(f"Could not remove {path}: {e}")
        return False


def _take_back(moves: List[Tuple[str, str]]) -> None:
    """Side files moved back where they were, last first; one that cannot go back is said."""
    for source_path, destination in reversed(moves):
        try:
            _move_one(destination, source_path)
        except Exception as e:
            say(f"Could not move {destination} back to {source_path}: {e}")
