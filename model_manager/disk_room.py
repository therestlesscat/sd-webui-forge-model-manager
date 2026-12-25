"""
The room on the disk a download is written to (#221): asked before its first
byte, a disk that fills while it is written told from any other failure, and
sizes as text, for whatever says how much room there is.
"""
import errno
import os
import shutil
from typing import NamedTuple, Optional


class Disk(NamedTuple):
    """A disk as asked just now: which one (`st_dev`), its name to a person, its free bytes."""
    id: int
    name: str
    free: int


def disk_of(folder: str) -> Optional[Disk]:
    """
    The disk a file in this folder would be written to: asked of the nearest
    folder there, as a download makes its own only once Civitai sends the
    file (#436). None when it does not say - then nothing is refused - and
    for one that gives its whole size as 0.
    """
    at = os.path.abspath(folder)
    while not os.path.isdir(at):
        above = os.path.dirname(at)
        if above == at:
            return None
        at = above
    try:
        usage = shutil.disk_usage(at)
        device = os.stat(at).st_dev
    except OSError:
        return None
    return Disk(device, _name(at, device), usage.free) if usage.total else None


def _name(folder: str, device: int) -> str:
    """The drive to make room on: the path's own, or the one a linked folder leads to; else the folder."""
    for path in (folder, os.path.realpath(folder)):
        drive = os.path.splitdrive(path)[0]
        try:
            if drive and os.stat(drive + os.path.sep).st_dev == device:
                return drive
        except OSError:
            continue
    return folder


def is_full(error: BaseException) -> bool:
    """Whether a write was refused because its disk is full."""
    return isinstance(error, OSError) and error.errno == errno.ENOSPC


def size_text(count: int) -> str:
    """Bytes as the page shows them (formatBytes in core.mjs): "1.79 GB"."""
    if count >= 1073741824:
        return f"{count / 1073741824:.2f} GB"
    if count >= 1048576:
        return f"{count / 1048576:.2f} MB"
    if count >= 1024:
        return f"{count / 1024:.2f} KB"
    return f"{count} B"
