"""
The queue's runner (#151-#155): this install's pending tasks, one at a time,
each through Generate's own function - a job of its own kind in jobs.py.

A task runs as Generate would run it. Generate's own click function
(wrap_gradio_gpu_call around txt2img or img2img) is called with the task's
inputs, rebuilt for the UI as it is now (replay.py), and an id of the
queue's own: task(mmq-<task>-<time>). Forge's lock then runs it and the
person's own Generate one at a time; its progress, selectable scripts (X/Y/Z
plot) and saving all follow.

That id is how the rest of a run knows it is the queue's: while the run
holds Forge's lock it is Forge's progress.current_task, in every hook. A
flag of our own would mislink - set before the call, it would be set while
the person's Generate, holding the lock, still runs. So:
  - the hooks (scripts/model_manager_queue.py) act only on our id: before
    each process the task's checkpoint and modules join the run's override
    settings, which Forge applies inside its lock and restores after (#154) -
    the checkpoint a script picked for the image kept in the task's place
    (#393, on_before_process),
    and a Stop asked for while the task waited ends it at once (#152); after
    each, whether it was interrupted - Generate's wrapper clears it;
  - the recorder links each generation it writes to the task (#150).

A run ends as: Failed, with Forge's text, when Generate's last output is an
error block; Stopped, keeping what it made, when it was interrupted -
Forge's own Interrupt too, after which the queue goes on; else Completed,
with the first run's seed from its generation info (#161). Then the next,
until none is left, and the queue stops by itself.

A task of several checkpoints (#400) is a run per checkpoint row, in order,
each under an id of its own in the same pattern, so the hooks and the
recorder know every one as the task's. A seed of -1 is drawn once before the
first, so every run has the same, and kept on the runs not begun, so a task
carried on after a restart keeps it (#168). Each run takes its row's
settings - its usual settings, Hires fix following them, and for another
family Hires fix's checkpoint "Use same" and the refiner off
(load.for_run). A checkpoint gone from Forge fails its row and the next
runs; Stop or Forge's own Interrupt ends the task Stopped, the rest not
run; the person's own Generate goes first between runs, as before a task.
The task ends Completed when every row did, Failed when any failed, its
error naming each. Pause pressed in a run pauses the task after the batch
being made; pressed as a run ends, before the next run, its place none
done (#168).

Each run that can stop between batches is made one call of Generate's
function a batch (#168), Batch count 1 each, each starting at the seeds
the whole run would have given it - read from the call before's
generation info, as Forge applied them (next_seeds). A task with a script,
on img2img's Batch tab, of one batch, with no Seed control or with prompts
an extension draws from runs whole, one call (runs_whole). Each call has an
id of its own: Forge's progress counts an id it has finished as done.
Forge's own Interrupt, its first press setting only its stop flag, ends
the task Stopped after the batch being made. A run's later calls add their
batches to the generation its first call made (name_generation; the
recorder reads it with generation_for), so a queued run is one generation,
as it was in one call.

Pause (#168) stops a task after the batch being made: the task is Paused,
its place - the batches made, the seeds the next starts at, its generation
- kept in memory (Queue.places) and on the run's row after each call
(write_place), and the queue paused. A task that runs whole finishes
first. Resume carries the Paused tasks on, oldest first, at their place,
then goes on; Run next while paused runs its tasks at once, and Pause
pressed in one pauses it too. Stop ends the Paused tasks Stopped. Resume
asks first about a Paused task whose script is gone (resume_queue).

A run of several calls keeps its task's checkpoint across them (#168,
Question 16): Forge would put the selection back after each call and the
next call's override would switch again, moving every model off the
graphics card and back. So the call's own process turns Forge's put-back
off, and the extension puts the selection back itself once the calls stop -
after the last, at a failure, a Stop, the thread's end, or before a press
of the person's own between two calls. Meanwhile the extension's reads of
the selection answer the selection the run found (forge_host.selected,
Question 17): a task queued then takes the person's checkpoint, not the
running task's. The run's record of it follows a change the person makes
during the run - a pick, a Send - which is left in place at the end.

The person's own generations go first (#170): Forge's lock already keeps a
task and the person's Generate apart, but their Generate would wait behind a
long task. So before each task the queue waits while a run that is not the
queue's holds Forge's lock or waits for it, and a moment after, as Generate
forever presses Generate again half a second after each run. A task already
running finishes first.

Run next (#169) puts pending tasks before every other, in the order asked:
the running queue takes them after its task; a paused one runs them and
stays paused; with none running, a queue starts for them alone, and stops
after them - unless Start is pressed meanwhile. Pause holds those asked
before it too. Their order is kept across a restart (below).

The queue's state - running, paused or stopped, and what it was started for
- is kept per install in task_queue at each change (#168): after a restart
a queue kept running or paused comes back Paused, and makes nothing until
Resume (recover). Run next's order is kept on the tasks (run_next), read
back at startup; which of them were asked since the last Pause is not - a
restart is a Pause. With the queue kept running or paused, a task a
restart left with a place is Paused at it, and carried on from it on
Resume; every other left running or paused, and all of them with the queue
kept stopped, is marked stopped at startup (#155).
"""
import contextlib
import copy
import html
import json
import os
import random
import re
import threading
import time
from typing import Any, Dict, List, Optional, Set, Tuple

from .. import forge_host
from ..console import say, say_failure
from ..db import get_models_db
from ..install import INSTALL_KEY
from ..jobs import jobs
from . import capture, load, queue_enabled, replay

KIND = "queue"
# How long after the person's own run the queue waits before its next task:
# Generate forever presses Generate again half a second after each run (#170).
HOLD_GRACE = 2.0
_JOB = re.compile(r"^task\(mmq-(\d+)-\d+\)$")
_ERROR = re.compile(r"<div class='error'>(.*?)</div>", re.S)

# The running queue, or the last one: its progress is what the page polls.
_queue: Optional["Queue"] = None

# Run next's tasks, in the order asked (#169), and those asked since the last
# Pause - which run while the queue is paused. A queue deciding it is done
# looks at them under the same lock as Run next adds to them.
_first: List[int] = []
_go: Set[int] = set()
_first_lock = threading.Lock()

# The queue's state as kept across a restart (#168): each change numbered
# under _first_lock with the change it records, and written after it is let
# go, under a lock only these writes take; a write older than the last one
# written is dropped. A queue numbers its end as Stop is pressed or as it
# decides it is done - before Run next can start another, whose start then
# numbers later - and numbers nothing after it. A write waiting behind a
# compact holds no lock the page's lists, Run next and the queue's thread take.
_state_seq = 0
_state_written = 0
_state_lock = threading.Lock()

# Run next's order as kept across a restart (#168), on the tasks' run_next:
# each change of _first numbered under _first_lock with the list as it then
# stands, and written whole after the lock is let go, under a lock of its own
# - an older list than the last written dropped - for the reason above. A
# task's start and Cancel clear its own place in the same statement.
_order_seq = 0
_order_written = 0
_order_lock = threading.Lock()

# Paused tasks a Stop ends, from the press until its queue's end has ended
# them: no queue Run next starts meanwhile carries them on (#168).
_stopping: Set[int] = set()


def _number() -> int:
    """The next state's number. Call it under _first_lock, with the change it records."""
    global _state_seq
    _state_seq += 1
    return _state_seq


def _write_state(seq: int, write) -> bool:
    """
    Write a numbered state, unless a newer one was written already. Never
    raises. Whether it was written.
    """
    global _state_written
    with _state_lock:
        if seq < _state_written:
            return False
        _state_written = seq
        try:
            write(get_models_db())
            return True
        except Exception as e:
            say_failure(f"Queue: could not keep its state: {type(e).__name__}: {e}")
            return False


def _order() -> Tuple[int, List[int]]:
    """Run next's order, numbered. Call it under _first_lock, with the change it records."""
    global _order_seq
    _order_seq += 1
    return _order_seq, list(_first)


def _write_order(numbered: Optional[Tuple[int, List[int]]]) -> None:
    """Keep a numbered Run next order, unless a newer one was kept already. Never raises."""
    global _order_written
    if numbered is None:
        return
    seq, task_ids = numbered
    with _order_lock:
        if seq < _order_written:
            return
        _order_written = seq
        try:
            get_models_db().set_run_next(INSTALL_KEY, task_ids)
        except Exception as e:
            say_failure(f"Queue: could not keep Run next's order: {type(e).__name__}: {e}")


class Progress(object):
    """The queue's state, and the task it is on."""

    def __init__(self):
        self.state = "running"          # running, pausing, paused, stopping, stopped
        self.task_id: Optional[int] = None
        self.job: Optional[str] = None  # Forge's id for the run: its progress is asked by it
        self.run = 0                    # which of the task's runs, from 1, of `runs` (#400)
        self.runs = 0
        self.completed = 0
        self.failed = 0
        self.stopped = 0
        self.notes: List[str] = []      # the running task's inputs that took their default
        self.error: Optional[str] = None
        self.holding = False            # waiting for the person's own generation (#170)
        self.batch = 0                  # which of the run's calls, from 1, of `batches` (#168)
        self.batches = 0
        self.run_pausing = False        # the running task pauses after the batch being made (#168)
        self.whole: Optional[str] = None  # why the run under way is made in one call (runs_whole), for the page

    def fail(self, message: str) -> None:
        self.error = message
        self.state = "stopped"

    def to_dict(self) -> Dict[str, Any]:
        return dict(vars(self))


class Queue(object):
    """A run of the queue: jobs.py's service for it."""

    def __init__(self, only: bool = False, alone: Optional[List[int]] = None, paused: bool = False):
        self.progress = Progress()
        self.run_now: Optional[Dict[str, Any]] = None
        # Started by Run next: only its tasks, then stop - until Start.
        self.only = only
        # Started by Generate for N checkpoints (#400): only the tasks Run next
        # asks for from its start - its own, and any asked while it runs - not
        # those an earlier Run next left listed first, in a queue stopped
        # before them. None: every task Run next lists.
        self.alone: Optional[Set[int]] = set(alone) if alone is not None else None
        self._stop = threading.Event()
        self._wake = threading.Event()
        # Brought back after a restart, a queue starts paused (#168).
        self._paused = paused
        self.progress.state = "paused" if paused else "running"
        # Never started: its pending tasks' scripts are asked about at its first Resume.
        self.unchecked = paused
        self._ending = False
        self._end_seq: Optional[int] = None
        self._person_seen = 0.0
        # Each paused task's place, by its id (#168): the batches made, the
        # seeds the next starts at, the run's generation, the first seed.
        self.places: Dict[int, Dict[str, Any]] = {}
        # Pause presses counted: one that lands while a task is being started,
        # before its run is published, still pauses that task.
        self._pauses = 0
        self._stop_ids: Set[int] = set()

    def cancel(self) -> None:
        self.stop()

    def _numbered(self, state: str) -> Optional[Tuple[int, str, bool, Optional[List[int]]]]:
        """
        This queue's state, numbered: call it under _first_lock. None once
        Stop was pressed or the queue decided it is done: its end is the last word.
        """
        if self._end_seq is not None:
            return None
        return _number(), state, self.only, sorted(self.alone) if self.alone is not None else None

    def _write(self, numbered: Optional[Tuple[int, str, bool, Optional[List[int]]]]) -> None:
        """Keep a numbered state of this queue's across a restart (#168)."""
        if numbered is not None:
            seq, state, only, alone = numbered
            _write_state(seq, lambda db: db.save_queue_state(INSTALL_KEY, state, only, alone))

    def stop(self) -> None:
        """
        Start no other task, and end the running one. Interrupted only while
        it is the generation Forge runs: still waiting for Forge's lock, the
        person's own Generate holds it, and an Interrupt would stop that.
        The hook ends ours as it starts instead. Its end is numbered now, so
        nothing pressed after it is kept over it (#168).
        """
        with _first_lock:
            if self._end_seq is None:
                self._end_seq = _number()
        try:
            # The paused tasks Stop ends: this queue's, and those it found at
            # startup (#168) - taken now, before Run next can start another.
            found = set(get_models_db().paused_tasks(INSTALL_KEY))
            with _first_lock:
                self._stop_ids = set(self.places) | found
                _stopping.update(self._stop_ids)
        except Exception as e:
            say_failure(f"Queue: could not read its paused tasks: {type(e).__name__}: {e}")
        self._stop.set()
        self._wake.set()
        run = self.run_now
        if run is not None:
            run["stop"] = True
            self.progress.state = "stopping"
            if forge_host.current_job() == run["job"]:
                forge_host.interrupt()

    def pause(self) -> None:
        """
        Stop after the batch being made - a task that runs whole, after its
        end - then start no other until resumed (#153, #168), nor one Run next
        asked for before. Pressed while a task Run next asked for runs under a
        paused queue, it pauses that task.
        """
        with _first_lock:
            _go.clear()
            self._paused = True
            numbered = self._numbered("paused")
        self._write(numbered)
        self._pauses += 1
        run = self.run_now
        if run is not None:
            run["pause"] = True
            self.progress.run_pausing = True
        self.progress.state = "pausing" if run else "paused"

    def resume(self) -> None:
        """Carry the paused tasks on, oldest first, then go on; pressed while pausing, the run goes on."""
        with _first_lock:
            self._paused = False
            numbered = self._numbered("running")
        run = self.run_now
        if run is not None:
            run["pause"] = False
        self.progress.run_pausing = False
        self._wake.set()
        if self.progress.state in ("pausing", "paused"):
            self.progress.state = "running"
        # Written last: behind a compact, the write waits, not the queue (#168).
        self._write(numbered)

    def again(self) -> bool:
        """
        Run next, while this queue runs (jobs.start's `again`): True when it
        will take the tasks asked for - woken, if it is paused - and False
        when it has just decided it is done, or Stop ended it while it was
        paused; jobs.py then starts another.
        """
        with _first_lock:
            if self._ending or self._stop.is_set():
                return False
        self._wake.set()
        return True

    def run(self) -> None:
        db = get_models_db()
        with _first_lock:
            numbered = self._numbered("paused" if self._paused else "running")
        self._write(numbered)
        try:
            self._loop(db)
        finally:
            self._kept_end()

    def _kept_end(self) -> None:
        """
        The queue's end, kept (#168) - in a finally, so a thread that raises
        does not leave it reading running. Stop ends the paused tasks too,
        keeping what they made, in the same transaction as the state.
        """
        with _first_lock:
            if self._end_seq is None:
                self._end_seq = _number()
            seq, only = self._end_seq, self.only
            alone = sorted(self.alone) if self.alone is not None else None
        stopped = self._stop.is_set()
        with _first_lock:
            held = sorted(set(self.places) | self._stop_ids)
        ended: List[int] = []
        if stopped:
            # Stop ends the tasks this queue paused, and those it found paused
            # at startup, by their ids, keeping what they made, in the state's
            # transaction. No queue Run next starts meanwhile takes them
            # (_stopping).
            _write_state(seq, lambda db: ended.append(db.stop_queue(INSTALL_KEY, only, alone, held)))
            if held and not ended:
                # A newer queue's state was written first: these are still this queue's to end.
                try:
                    ended.append(get_models_db().stop_queue_tasks(held))
                except Exception as e:
                    say_failure(f"Queue: could not stop its paused tasks: {type(e).__name__}: {e}")
            with _first_lock:
                _stopping.difference_update(held)
            self.places.clear()
            self.progress.stopped += sum(ended)
            if sum(ended):
                say(f"Queue: {sum(ended)} paused task(s) stopped")
        else:
            _write_state(seq, lambda db: db.save_queue_state(INSTALL_KEY, "stopped", only, alone))
            with _first_lock:
                # A Stop pressed as the queue ended by itself.
                _stopping.difference_update(self._stop_ids)
        self.progress.holding = False
        self.progress.state = "stopped"

    def _loop(self, db) -> None:
        while not self._stop.is_set():
            if jobs.running("move"):
                # A move of a folder's models runs (#470): no task starts until it ends - paused or not, as
                # Run next hands a paused queue its tasks; a task's files could be moving.
                self._wake.wait(0.5)
                self._wake.clear()
                continue
            if not self._paused and self._hold():
                continue
            pauses = self._pauses
            task = self._next(db)
            if task is not None:
                self._run_task(db, task, pauses)
            elif self._paused:
                self.progress.state = "paused"
                self._wake.wait(0.5)
                self._wake.clear()
            elif self._end():
                break

    def _hold(self) -> bool:
        """
        Whether to wait before the next task: a run not the queue's holds
        Forge's lock or waits for it, or did within HOLD_GRACE (#170).
        """
        if person_busy():
            self._person_seen = time.time()
        self.progress.holding = time.time() - self._person_seen < HOLD_GRACE
        if self.progress.holding:
            self._wake.wait(0.5)
            self._wake.clear()
        return self.progress.holding

    def _next(self, db) -> Optional[Dict[str, Any]]:
        """
        The task to run now: once resumed, the paused tasks, oldest first
        (#168); Run next's, a paused queue only those asked since the Pause;
        then, unless paused or started for Run next alone, the oldest
        pending one.
        """
        if not self._paused:
            for task_id in db.paused_tasks(INSTALL_KEY):
                with _first_lock:
                    if task_id in _stopping:
                        continue      # a Stop's, ending
                task = db.get_task(task_id)
                if task is not None and task.get("status") == "paused":
                    return task
        with _first_lock:
            for task_id in list(_first):
                task = db.get_task(task_id)
                if task is None or task["status"] != "pending" or task.get("install") != INSTALL_KEY:
                    # Its kept place went with its start, Cancel or Delete (#168).
                    _first.remove(task_id)
                    _go.discard(task_id)
                elif (not self._paused or task_id in _go) and (self.alone is None or task_id in self.alone):
                    return task
        if self._paused or self.only:
            return None
        return db.next_pending_task(INSTALL_KEY)

    def _end(self) -> bool:
        """Whether the queue is done: not if Run next asked for a task meanwhile that it takes."""
        with _first_lock:
            self._ending = not [t for t in _first if self.alone is None or t in self.alone]
            if self._ending and self._end_seq is None:
                # Numbered as it decides: nothing pressed after it is kept over it (#168).
                self._end_seq = _number()
            return self._ending

    def _run_task(self, db, task: Dict[str, Any], pauses: Optional[int] = None) -> None:
        task_id = task["id"]
        place = None
        if task.get("status") == "paused":
            # Its place as this queue kept it, else as the database keeps it:
            # paused before a restart (#168).
            with _first_lock:
                place = self.places.pop(task_id, None)
            place = place or kept_place(db, task)
        if not (db.resume_task(task_id) if task.get("status") == "paused" else db.start_task(task_id)):
            return
        if task.get("status") == "paused" and place is None:
            # Paused by a queue that is gone: nothing to carry it on from.
            db.finish_task(task_id, "stopped")
            return
        rows = task.get("checkpoints") or [{}]
        # Carried on (#168): at the run its place names; the runs before it are done.
        start = min((place or {}).get("row", 0), len(rows) - 1)
        # Its first run's id is set before the run is published: the hook and
        # Stop match Forge's current id against it, and none would match
        # Forge's idle None (#400).
        run = {"task": task, "row": rows[start],
               "job": run_id(task_id, start, len(rows), (place or {}).get("done", 0)),
               "stop": False, "interrupted": False, "place": start, "runs": len(rows), "pause": False,
               "resume": place}
        self.progress.run_pausing = False
        self.run_now = run
        if pauses is not None and self._pauses != pauses:
            # Pause pressed as the task was being started: it pauses this task.
            run["pause"] = self.progress.run_pausing = True
        if self._paused:
            # A task Run next asked for while paused: the queue pauses again after it.
            self.progress.state = "pausing"
        self.progress.task_id, self.progress.notes = task_id, []
        self.progress.run, self.progress.runs = start, len(rows)
        say(f"Queue: task {task_id} ({task['mode']}) "
            + (f"carried on after {place['done']} batches" + (f" of run {start + 1}" if len(rows) > 1 else "")
               if place else "starting")
            + (f", {len(rows)} checkpoints" if len(rows) > 1 else ""))
        # The runs a Pause came after, as they ended: the task's end counts them.
        ended: List[Tuple[Dict[str, Any], str, Optional[str], Optional[int]]] = [
            (row, row.get("status"), row.get("error"), None) for row in rows[:start] if row.get("status")]
        try:
            inputs = task["inputs"]
            if len(rows) > 1:
                kept = kept_draw(db, task_id)
                inputs = fixed_seeds(task["mode"], inputs, kept)
                if kept is None:
                    keep_draw(db, task_id, drawn_of(task["mode"], inputs))
            for place, row in enumerate(rows):
                if place < start:
                    continue
                if place > start:
                    # The person's own Generate goes first between runs too (#170).
                    while not run["stop"] and not run.get("pause") and self._hold():
                        pass
                    if run.get("pause") and not run["stop"]:
                        # Paused between two runs (#168): the next run's place,
                        # none of its batches done, at the seeds drawn.
                        seed, subseed = drawn_of(task["mode"], inputs)
                        first = next((s for _, _, _, s in ended if s is not None), task.get("first_seed"))
                        n_iter = _count(((inputs.get("fixed") or {}).get("n_iter")))
                        with _first_lock:
                            self.places[task_id] = {"done": 0, "batches": n_iter, "seed": seed,
                                                    "subseed": subseed, "generation": None, "first_seed": first,
                                                    "rest_whole": False, "row": place}
                        write_place(task_id, row.get("place", place), 0, seed, subseed, None, first)
                        break
                if run["stop"]:
                    break
                if place > start:
                    run["row"], run["job"], run["place"] = row, run_id(task_id, place, len(rows)), place
                self.progress.job, self.progress.run = run["job"], place + 1
                try:
                    status, error, seed = self._generate(task, row, inputs, run)
                    if status == "paused":
                        break
                except replay.TaskError as e:
                    status, error, seed = "failed", str(e), None
                except Exception as e:
                    say_failure(f"Queue: task {task_id} failed: {type(e).__name__}: {e}")
                    status, error, seed = "failed", f"{type(e).__name__}: {e}", None
                try:
                    db.finish_checkpoint(task_id, row.get("place", place), status, error)
                except Exception as e:
                    # The row's status is the task's record of it; the task still ends.
                    say_failure(f"Queue: task {task_id}: could not record run {place + 1}: {e}")
                ended.append((row, status, error, seed))
                if status == "stopped":
                    break
        except Exception as e:
            say_failure(f"Queue: task {task_id} failed: {type(e).__name__}: {e}")
            ended.append(({}, "failed", f"{type(e).__name__}: {e}", None))
        finally:
            self.run_now = None
        # The run's Pause mark goes with the state's change below, not before
        # it: read between, a task just paused would read as one Run next runs
        # under a paused queue (#168).
        if task_id in self.places:
            # Paused between two batches (#168): its place is kept until Resume
            # or Stop; its first seed, which Retry offers, written now.
            db.pause_task(task_id, self.places[task_id].get("first_seed"))
            self.progress.task_id = self.progress.job = None
            self.progress.run = self.progress.runs = 0
            self.progress.batch = self.progress.batches = 0
            self.progress.whole = None
            self.progress.notes = []
            self.progress.run_pausing = False
            if self.progress.state == "pausing":
                self.progress.state = "paused"
            kept = self.places[task_id]
            of_run = f" of run {kept.get('row', 0) + 1} of {len(rows)}" if len(rows) > 1 else ""
            say(f"Queue: task {task_id} paused after {kept['done']} of {kept['batches']} batches{of_run}")
            return
        # Stopped between two runs - while one waits for the person's Generate -
        # the rest never ran: the task is Stopped, not Completed.
        if run["stop"] and len(ended) < len(rows) and not any(s == "stopped" for _, s, _, _ in ended):
            ended.append(({}, "stopped", None, None))
        status, error, seed = task_end(ended, len(rows))
        db.finish_task(task_id, status, error, seed)
        setattr(self.progress, status, getattr(self.progress, status) + 1)
        self.progress.task_id = self.progress.job = None
        self.progress.run = self.progress.runs = 0
        self.progress.batch = self.progress.batches = 0
        self.progress.whole = None
        self.progress.notes = []
        self.progress.run_pausing = False
        if self.progress.state == "pausing":
            self.progress.state = "paused"
        say(f"Queue: task {task_id} {status}" + (f": {error}" if error else ""))

    def _generate(self, task: Dict[str, Any], row: Dict[str, Any], inputs: Dict[str, Any],
                  run: Dict[str, Any]) -> Tuple[str, Optional[str], Optional[int]]:
        # The place it is carried on from is this run's alone: taken first, so
        # a run that fails before its first call leaves none to the next (#168).
        start = run.pop("resume", None)
        problem = files_problem(row)
        if problem:
            return "failed", problem, None
        own = capture.generate_click(task["mode"])
        if own is None:
            raise replay.TaskError(f"{task['mode']}'s Generate was not found")
        tab = task["mode"]
        named = load.for_run(tab, inputs, row.get("settings"))
        # Each run of a task of several checkpoints, too, a batch a call (#168).
        self.progress.whole = runs_whole(tab, named)
        whole = self.progress.whole is not None
        calls = 1 if whole else _count((named.get("fixed") or {}).get("n_iter"))
        if not whole:
            named = fixed_seeds(tab, named)
        run.update(calls=calls, handed_back=False, generation=None)
        self.progress.batch, self.progress.batches = 0, calls
        first_seed: Optional[int] = None
        seed, subseed = _seed_values(tab, named)
        call = 0
        if start and not whole:
            # Carried on at its place (#168): the next batch, with its seeds.
            call, seed, subseed = start["done"], start["seed"], start["subseed"]
            run["generation"], first_seed = start.get("generation"), start.get("first_seed")
            run["rest_whole"] = start.get("rest_whole", False)
        first_call = call
        import gradio as gr
        try:
            while call < calls:
                if call > first_call:
                    # The person's own Generate goes first between batches too (#170).
                    while not run["stop"] and not run.get("pause") and self._hold():
                        pass
                    if run.get("pause") and not run["stop"]:
                        # Paused between two batches (#168): its place, kept for Resume.
                        with _first_lock:
                            self.places[task["id"]] = {"done": call, "batches": calls, "seed": seed,
                                                       "subseed": subseed, "generation": run.get("generation"),
                                                       "first_seed": first_seed,
                                                       "rest_whole": run.get("rest_whole", False),
                                                       "row": run.get("place", 0)}
                        return "paused", None, first_seed
                    run["job"] = run_id(task["id"], run.get("place", 0), run.get("runs", 1), call)
                    self.progress.job = run["job"]
                if run["stop"]:
                    return "stopped", None, first_seed
                last = whole or call == calls - 1 or run.get("rest_whole", False)
                sent = named if whole else one_call(tab, named, calls - call if last else 1, seed, subseed)
                values, notes = replay.rebuild(tab, list(own.inputs), sent)
                if call == first_call:
                    self.progress.notes = notes
                    for note in notes:
                        say(f"Queue: task {task['id']}: {note}")
                self.progress.batch = call + 1
                run.update(p=None, depth=0, made=0, kept=False, stopping=False, left=False)
                if call:
                    # Its batch goes into the run's generation (Part 8), placed
                    # after the batches made before it.
                    name_generation(run["job"], run.get("generation"), call)
                try:
                    outputs = own.fn(run["job"], gr.Request(username=task.get("username")), *values[1:])
                finally:
                    made = take_made(run["job"])
                    if made is not None:
                        # The run's first, or one made for a generation gone.
                        run["generation"] = made
                if not run["kept"]:
                    # Forge put its own copy back: what is left to put back is a
                    # key a later call of a run handed back set (put_back's rule).
                    put_back()
                status, error, found = read_result(own, outputs, run)
                first_seed = found if first_seed is None else first_seed
                if status != "completed" or last:
                    return status, error, first_seed
                if run["stopping"]:
                    # Forge's own Interrupt, its first press: no batch after this one (Question 3).
                    return "stopped", None, first_seed
                how, seed, subseed = next_seeds(generation_info(own, outputs), seed)
                if how == "end":
                    # An extension made more than one batch in the call: the run is done.
                    return status, error, first_seed
                if how == "whole":
                    say(f"Queue: task {task['id']}: an extension changed the seeds; the rest is made in one call")
                    run["rest_whole"] = True
                    self.progress.batches = call + 2
                write_place(task["id"], row.get("place", run.get("place", 0)), call + 1, seed, subseed,
                            run.get("generation"), first_seed)
                call += 1
            return "completed", None, first_seed
        finally:
            run.pop("rest_whole", None)
            put_back()


# ------------------------------------------------- a task's place (#168)

def write_place(task_id: int, place: int, done: int, seed: Optional[int], subseed: Optional[int],
                generation_id: Optional[int], first_seed: Optional[int]) -> None:
    """
    Keep where a run stands, after each call another follows, with the
    task's first seed. A write that fails is said and the queue goes on: the
    place stays at the last one written, and after a restart every batch
    since that write is made again.
    """
    try:
        get_models_db().keep_task_place(task_id, place, done, seed, subseed, generation_id, first_seed)
    except Exception as e:
        say_failure(f"Queue: task {task_id}: could not keep its place after {done} batches: "
                    f"{type(e).__name__}: {e}")


def kept_draw(db, task_id: int) -> Optional[Tuple[Optional[int], Optional[int]]]:
    """
    A task of several checkpoints' draw: as kept from its first start, else
    None - after the draw, it is kept on its runs not begun (#168).
    """
    try:
        return db.drawn_seeds(task_id)
    except Exception as e:
        say_failure(f"Queue: task {task_id}: could not read its drawn seeds: {type(e).__name__}: {e}")
        return None


def keep_draw(db, task_id: int, seeds: Tuple[Optional[int], Optional[int]]) -> None:
    """Keep a task of several checkpoints' draw on its runs not begun; a failure is said, and the task goes on."""
    if seeds[0] is None:
        return
    try:
        db.keep_drawn_seeds(task_id, seeds[0], seeds[1])
    except Exception as e:
        say_failure(f"Queue: task {task_id}: could not keep its drawn seeds: {type(e).__name__}: {e}")


def kept_place(db, task: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """A paused task's place as the database keeps it, in the shape Queue.places holds; None if none."""
    try:
        found = db.task_place(task["id"])
    except Exception as e:
        say_failure(f"Queue: task {task['id']}: could not read its place: {type(e).__name__}: {e}")
        return None
    if found is None:
        return None
    return {"done": found["done"], "batches": _count(((task.get("inputs") or {}).get("fixed") or {}).get("n_iter")),
            "seed": found["seed"], "subseed": found["subseed"], "generation": found.get("generation_id"),
            "first_seed": task.get("first_seed"), "rest_whole": False, "row": found["place"]}


# ------------------------------- a run's generation, handed over (#168)

# By the queue's id for a call: the run's generation its batch goes into, and
# the batches made before it; and the generation the recorder made under the
# id. The recorder reads and writes it from Forge's thread for the call;
# the runner names before a call and reads after it. The runner imports no
# recorder: the recorder imports this module already (queued_task).
_handover: Dict[str, Dict[str, Any]] = {}
_handover_lock = threading.Lock()


def name_generation(job: str, generation_id: Optional[int], done: int) -> None:
    """
    Before a run's later call: the generation its batch goes into - None for
    a new one, its first calls having recorded nothing - after `done` batches.
    """
    with _handover_lock:
        _handover[job] = {"into": generation_id, "done": done}


def generation_for(job: Optional[str]) -> Optional[Tuple[Optional[int], int]]:
    """
    The generation a call's batch goes into - None for a new one - and the
    batches made before it; None for a run's first call or a call not named.
    """
    with _handover_lock:
        entry = _handover.get(job or "")
        return (entry.get("into"), entry["done"]) if entry and "done" in entry else None


def note_made(job: Optional[str], generation_id: int) -> None:
    """The recorder made a new generation under a call's id."""
    if queued_task(job) is None:
        return
    with _handover_lock:
        _handover.setdefault(job, {})["made"] = generation_id


def take_made(job: str) -> Optional[int]:
    """After a call: the new generation the recorder made under its id, if any; the entry goes."""
    with _handover_lock:
        entry = _handover.pop(job, None)
    return entry.get("made") if entry else None


def files_problem(row: Dict[str, Any]) -> Optional[str]:
    """
    Why a task's run cannot run in this WebUI, if a file its checkpoint row
    names is not here: it fails, rather than run on whatever Forge has loaded
    (#154).
    """
    checkpoint = row.get("checkpoint")
    if checkpoint and not forge_host.checkpoint_listed(checkpoint):
        return f"The checkpoint is not in this WebUI: {checkpoint}"
    offered = {os.path.normcase(os.path.abspath(path)) for path in forge_host.installed_modules().values()}
    for path in row.get("modules") or []:
        if os.path.normcase(os.path.abspath(path)) not in offered:
            return f"A VAE or text encoder is not in this WebUI: {path}"
    return None


# The Seed script's controls, by the tab: the same ids in both WebUIs
# (processing_scripts/seed.py).
_SEED, _SUBSEED, _STRENGTH = "{}_seed", "{}_subseed", "{}_subseed_strength"


def _random_seed(value: Any) -> bool:
    """Whether Forge would draw a seed for this value: -1, empty, or text that is no number."""
    if value in (None, ""):
        return True
    try:
        return int(value) == -1
    except (TypeError, ValueError):
        return True


def fixed_seeds(tab: str, inputs: Dict[str, Any],
                kept: Optional[Tuple[Optional[int], Optional[int]]] = None) -> Dict[str, Any]:
    """
    A task's inputs with a seed of -1 drawn once, as Forge draws one
    (processing.get_fixed_seed), so each run of a task of several
    checkpoints has the same (#400); a variation seed too, when its strength
    is above 0. `kept`, the (seed, variation seed) drawn as the task first
    started, takes the place of a new draw: a task carried on after a
    restart keeps its draw (#168). Written in the control's own type: Neo's
    Seed can be a textbox, which sends text. The task's own inputs are left
    as queued, so a Retry with a random seed draws again.
    """
    inputs = copy.deepcopy(inputs)
    entries = {entry.get("id"): entry for controls in (inputs.get("scripts") or {}).values() for entry in controls}
    strength = (entries.get(_STRENGTH.format(tab)) or {}).get("value") or 0
    names = [_SEED.format(tab)] + ([_SUBSEED.format(tab)] if _positive(strength) else [])
    for which, name in enumerate(names):
        entry = entries.get(name)
        if entry is not None and _random_seed(entry.get("value")):
            found = kept[which] if kept is not None else None
            drawn = int(found) if found is not None else int(random.randrange(4294967294))
            entry["value"] = str(drawn) if isinstance(entry.get("value"), str) else drawn
    return inputs


def drawn_of(tab: str, inputs: Dict[str, Any]) -> Tuple[Optional[int], Optional[int]]:
    """The seed and variation seed fixed_seeds left a task's inputs, as numbers; None where Forge would draw."""
    seed, subseed = _seed_values(tab, inputs)
    return (None if seed is None or _random_seed(seed) else seed,
            None if subseed is None or _random_seed(subseed) else subseed)


def _positive(value: Any) -> bool:
    try:
        return float(value) > 0
    except (TypeError, ValueError):
        return False


def run_id(task_id: int, place: int, runs: int, call: int = 0) -> str:
    """
    Forge's id for a call of a task: the queue's pattern, its time, and for a
    task of several checkpoints the run's place too - two runs can start in
    one millisecond (#400) - and for a run's later calls its place among
    them (#168): Forge's progress counts an id it has finished as done. A
    task of one checkpoint's first call's as ever.
    """
    stamp = f"{int(time.time() * 1000)}{place if runs > 1 else ''}{call if call else ''}"
    return f"task(mmq-{task_id}-{stamp})"


# ------------------------------------------------- a batch a call (#168)

# Prompt syntax an extension draws from - Dynamic Prompts' variants and
# wildcards: its combinatorial mode makes every combination in one call,
# whatever the Batch count, so a run split into calls would make them again
# in each.
_DRAWN = re.compile(r"\{[^{}]*\|[^{}]*\}|__[^_\s]\S*?__")


def _count(value: Any) -> int:
    try:
        return max(1, int(value))
    except (TypeError, ValueError):
        return 1


def _entry(named: Dict[str, Any], control_id: str) -> Optional[Dict[str, Any]]:
    for controls in (named.get("scripts") or {}).values():
        for entry in controls:
            if entry.get("id") == control_id:
                return entry
    return None


def runs_whole(tab: str, named: Dict[str, Any]) -> Optional[str]:
    """
    Why a task's run is made in one call, as before #168 - None when it can
    be made a batch a call: a script chosen (X/Y/Z, Prompts from file,
    Loopback: Forge's stop flag ends them for good), img2img's Batch tab,
    a single batch, no Seed control to carry the seeds on, or prompts an
    extension draws from (_DRAWN). Pause waits for such a run's end.
    """
    fixed = named.get("fixed") or {}
    if named.get("script"):
        return "script"
    if tab == "img2img":
        try:
            if int(fixed.get("mode")) == 5:   # the Batch tab, in both WebUIs (img2img.py: is_batch)
                return "batch tab"
        except (TypeError, ValueError):
            pass
    if _count(fixed.get("n_iter")) <= 1:
        return "one batch"
    if _entry(named, _SEED.format(tab)) is None:
        return "no seed"
    if any(isinstance(text, str) and _DRAWN.search(text)
           for text in (fixed.get("prompt"), fixed.get("negative_prompt"))):
        return "drawn prompt"
    return None


def _seed_values(tab: str, named: Dict[str, Any]) -> Tuple[Optional[int], Optional[int]]:
    """The seed and variation seed a task's first call starts at, as numbers."""
    found = []
    for name in (_SEED.format(tab), _SUBSEED.format(tab)):
        try:
            found.append(int((_entry(named, name) or {}).get("value")))
        except (TypeError, ValueError):
            found.append(None)
    return found[0], found[1]


def one_call(tab: str, named: Dict[str, Any], batches: int, seed: Optional[int],
             subseed: Optional[int]) -> Dict[str, Any]:
    """
    A task's inputs for one call: Batch count `batches`, starting at `seed`
    and `subseed`, each written in its control's own type - Neo's Seed can be
    a textbox, which sends text. The task's own inputs are left as queued.
    """
    named = copy.deepcopy(named)
    named.setdefault("fixed", {})["n_iter"] = batches
    for name, value in ((_SEED.format(tab), seed), (_SUBSEED.format(tab), subseed)):
        entry = _entry(named, name)
        if entry is not None and value is not None:
            entry["value"] = str(value) if isinstance(entry.get("value"), str) else value
    return named


def _ints(value: Any) -> Optional[List[int]]:
    if not isinstance(value, list) or not value:
        return None
    if any(not isinstance(v, int) or isinstance(v, bool) for v in value):
        return None
    return value


def next_seeds(info: Optional[Dict[str, Any]], sent: Optional[int]) -> Tuple[str, Optional[int], Optional[int]]:
    """
    Where a run's next call starts, from what the call applied - its
    generation info's seed lists and variation strength (Processed.js, the
    same in both WebUIs): ("next", seed, variation seed). Forge builds a
    call's seeds from its seed, each image one on, or the same for all with
    a variation strength above 0, the variation seeds one on
    (processing.process_images_inner). ("end", ...) when the call made more
    than one batch - an extension changed its Batch count: the run is done.
    ("whole", seed, variation seed) when the lists are not those Forge builds
    from the seed sent - an extension rewrote them, as Dynamic Prompts' Fixed
    seed does: the rest of the run is one call, from this call's first seed.
    """
    info = info or {}
    seeds, subseeds = _ints(info.get("all_seeds")), _ints(info.get("all_subseeds"))
    if not seeds:
        return "whole", sent, None
    size = info.get("batch_size")
    if isinstance(size, int) and not isinstance(size, bool) and 0 < size < len(seeds):
        return "end", None, None
    varied = _positive(info.get("subseed_strength") or 0)
    built = [seeds[0] + (0 if varied else at) for at in range(len(seeds))]
    built_sub = [subseeds[0] + at for at in range(len(subseeds))] if subseeds else None
    if seeds != built or (sent is not None and seeds[0] != sent) or subseeds != built_sub:
        return "whole", seeds[0], subseeds[0] if subseeds else None
    return "next", seeds[-1] + (0 if varied else 1), (subseeds[-1] + 1) if subseeds else None


def generation_info(own, outputs: Any) -> Optional[Dict[str, Any]]:
    """What a call's Generate gave back as its generation info, read."""
    outputs = list(outputs) if isinstance(outputs, (list, tuple)) else [outputs]
    for component, output in zip(own.outputs or [], outputs):
        if str(getattr(component, "elem_id", "") or "").startswith("generation_info") and isinstance(output, str):
            try:
                found = json.loads(output)
            except ValueError:
                return None
            return found if isinstance(found, dict) else None
    return None


def task_end(ended: List[Tuple[Dict[str, Any], str, Optional[str], Optional[int]]],
             rows: int) -> Tuple[str, Optional[str], Optional[int]]:
    """
    How a task ended, from each run's (row, status, error, seed): Stopped
    when a run was, Failed when any failed - a task of one checkpoint with
    Forge's text as ever, one of several naming each - else Completed. Its
    first seed is the first run's that has one.
    """
    seed = next((s for _, _, _, s in ended if s is not None), None)
    if any(status == "stopped" for _, status, _, _ in ended):
        return "stopped", None, seed
    failed = [(row, error) for row, status, error, _ in ended if status == "failed"]
    if not failed:
        return ("completed" if ended else "stopped"), None, seed
    if rows == 1:
        return "failed", failed[0][1], seed
    named = "; ".join(_named_error(row, error) for row, error in failed)
    return "failed", f"{len(failed)} of {rows} failed: {named}", seed


def _named_error(row: Dict[str, Any], error: Optional[str]) -> str:
    """A failed run's error, its checkpoint named first unless the error names it already."""
    name = row.get("checkpoint") or "no checkpoint"
    return error if error and name in error else f"{name}: {error}"


def read_result(own, outputs: Any, run: Dict[str, Any]) -> Tuple[str, Optional[str], Optional[int]]:
    """How a run ended, from what Generate's function gave back: (status, error, first seed)."""
    outputs = list(outputs) if isinstance(outputs, (list, tuple)) else [outputs]
    for output in outputs:
        found = _ERROR.search(output) if isinstance(output, str) else None
        if found:
            return "failed", html.unescape(found.group(1)).strip() or forge_host.last_error(), None
    seed = None
    for component, output in zip(own.outputs or [], outputs):
        if str(getattr(component, "elem_id", "") or "").startswith("generation_info") and isinstance(output, str):
            try:
                seed = json.loads(output).get("seed")
            except (ValueError, AttributeError):
                seed = None
            seed = seed if isinstance(seed, int) and not isinstance(seed, bool) else None
    if run["stop"] or run["interrupted"] or (run.get("stopping") and run.get("left")):
        return "stopped", None, seed
    return "completed", None, seed


# ------------------------------------------------------------------ hooks

def _run_of_now() -> Optional[Dict[str, Any]]:
    """The queue's run, if it is the generation Forge is running now."""
    queue = _queue
    run = queue.run_now if queue is not None else None
    if run is None or forge_host.current_job() != run["job"]:
        return None
    return run


def on_before_process(p) -> None:
    """
    Before each process of a queue's run: its checkpoint row's files, or its Stop.

    The checkpoint is the one this image is about to use, as Generate would
    draw it (#393). In a task of one checkpoint:
      1. one the override names already, if Forge lists it by that name -
         a script's, as Prompts from file or textbox and the original
         Forge's X/Y/Z plot write it, or a paste in Override settings;
      2. else one a script set Forge's loading parameters to since the run
         began, as Neo's X/Y/Z plot does (forge_host.script_checkpoint) -
         the selected checkpoint too when the run's script is an X/Y/Z
         plot with a Checkpoint name axis, noted as the run began: Neo's
         X/Y/Z leaves no other mark, and naming the selection its loading
         parameters look as Forge's own put-back after an image leaves them;
      3. else the task's own.
    A task of several checkpoints gives each run its row's, whatever a
    script chose: its modules and settings were picked for that row's model
    family (#400). The modules are always the row's.

    Forge then loads what was chosen. An override naming the selected
    checkpoint changes nothing in Forge, so where the loading parameters
    name another file - a script's, or left from before - Forge is asked to
    rebuild them (forge_host.load_next).

    It writes into an override of the image's own. X/Y/Z and Prompts from
    textbox make each image from a shallow copy of one setup, all sharing
    one override, and a checkpoint written there for one image would read as
    a script's at the next. Neo drops a VAE override (sd_vae) as it
    applies it - from that shared one under Generate, so it reaches the
    first image only - and the same drop is made here in Neo, so the queue
    draws what Generate draws. The original Forge keeps it for every image.
    """
    run = _run_of_now()
    if run is None:
        # A press of the person's own between two calls of a run: it is made
        # with their selection, which Forge then puts back after it (#168).
        if forge_host.run_record() is not None:
            put_back(take_forge_lock=False)
        return
    if run["stop"]:
        forge_host.stop_this_run()
        return
    # The call's own process, not one a script makes inside it under the same
    # job - ADetailer's face pass - which keeps Forge's own put-back.
    top = run.get("depth", 0) == 0
    run["depth"] = run.get("depth", 0) + 1
    row = run["row"]
    shared = getattr(p, "override_settings", None)
    if shared is None:
        shared = {}
    overrides = dict(shared)
    if forge_host.is_neo():
        shared.pop("sd_vae", None)
    chosen = None
    if len(run["task"].get("checkpoints") or [{}]) == 1:
        chosen = overrides.get("sd_model_checkpoint")
        if not forge_host.checkpoint_listed(chosen):
            chosen = forge_host.script_checkpoint(run.get("loading_at_start"), run.get("checkpoint_axis", False))
    chosen = chosen or row.get("checkpoint")
    if chosen:
        overrides["sd_model_checkpoint"] = chosen
        forge_host.load_next(chosen)
    overrides["forge_additional_modules"] = list(row.get("modules") or [])
    p.override_settings = overrides
    if top:
        run["p"], run["made"], run["keys"] = p, 0, set(overrides)
        take_record(overrides)
        if run.get("calls", 1) > 1 and not run.get("handed_back"):
            # Forge leaves the task's values in place after the call: the
            # next call's override then changes nothing, and nothing is
            # unloaded (Question 16). The extension puts them back (put_back).
            p.override_settings_restore_afterwards = False
            run["kept"] = True


def take_record(overrides: Dict[str, Any]) -> None:
    """
    The run's record of the selection (#168), at a call's own process: for
    each key the override names that Forge's settings hold, what Forge holds
    now - unless it still holds what the run set, the selection already
    recorded - and the value the override sets. A key Forge holds otherwise
    than the run set was changed meanwhile - a pick in the dropdown, a Send,
    a Settings save: that is the selection now.
    """
    held = forge_host.run_record() or {}
    record = dict(held)
    for key, now in forge_host.option_values(list(overrides)).items():
        if key in held and forge_host.same_option(key, now, held[key][1]):
            record[key] = (held[key][0], overrides[key])
        else:
            record[key] = (now, overrides[key])
    forge_host.set_run_record(record)


# One put-back at a time: the queue's thread's and a press's hook's (#168).
_put_lock = threading.Lock()


def _forge_lock():
    try:
        return forge_host.forge_lock()
    except Exception:
        return contextlib.nullcontext()


def put_back(take_forge_lock: bool = True) -> None:
    """
    Put back the selection a queued run recorded, then drop the record: key
    by key, only where Forge still holds what the run set - a key changed
    since is left as it was set. From the queue's thread under Forge's own
    lock, as Forge's put-back runs inside it; from a press's hook, which
    holds it already, without. A key Forge refuses - a recorded checkpoint
    deleted since - is named on the console, and the rest put back.
    """
    record = forge_host.run_record()
    if record is None:
        return
    if take_forge_lock and not _to_put_back(record):
        forge_host.drop_run_record()
        return
    with (_forge_lock() if take_forge_lock else contextlib.nullcontext()):
        with _put_lock:
            record = forge_host.run_record()
            if record is None:
                return
            try:
                for key, selection in _to_put_back(record).items():
                    try:
                        forge_host.put_option_back(key, selection)
                    except Exception as e:
                        say(f"Queue: could not put {key} back to {selection!r}: {type(e).__name__}: {e}")
            finally:
                forge_host.drop_run_record()


def _to_put_back(record: Dict[str, Tuple[Any, Any]]) -> Dict[str, Any]:
    """The recorded selection of each key Forge still holds the run's value for, and differs from it."""
    try:
        now = forge_host.option_values(list(record))
    except Exception:
        return {}
    return {key: selection for key, (selection, set_to) in record.items()
            if key in now and forge_host.same_option(key, now[key], set_to)
            and not forge_host.same_option(key, now[key], selection)}


def on_setup(p) -> None:
    """
    As a queue's run makes its image settings, inside Forge's lock and before
    any script runs: what Forge will load then, and whether the press's
    script is an X/Y/Z plot with a Checkpoint name axis (#393). Loading
    parameters still these at an image were left from before the run - an
    X/Y/Z plot whose run raised outside its images leaves its last cell's;
    one that ends, a failed image's included, puts Forge's back - and are no
    script's choice for it.
    """
    run = _run_of_now()
    if run is not None:
        run["loading_at_start"] = forge_host.loading_parameters()
        run["checkpoint_axis"] = forge_host.checkpoint_axis(p)


def on_postprocess(p, processed) -> None:
    """
    After each process of a queue's run: whether it was interrupted; for the
    call's own process, whether Forge's stop flag was set - Forge's first
    Interrupt with "Don't Interrupt in the middle" on, which only ends its
    loop - and with batches of it left, which ends the task Stopped
    (Question 3); and whether a script's hook after ours added a key to the
    override the run keeps, which hands the run back to Forge's own put-back.
    """
    run = _run_of_now()
    if run is None:
        return
    if forge_host.was_interrupted():
        run["interrupted"] = True
    run["depth"] = max(0, run.get("depth", 0) - 1)
    if p is not run.get("p"):
        return
    if forge_host.stopping():
        run["stopping"] = True
        if run.get("made", 0) < _count(getattr(p, "n_iter", 1)):
            run["left"] = True
    if run.get("kept"):
        if set(getattr(p, "override_settings", None) or {}) - run.get("keys", set()):
            # Forge copied the selection before its first call; from then on
            # it would copy the task's, which put_back corrects after the call.
            p.override_settings_restore_afterwards = True
            run["kept"], run["handed_back"] = False, True


def on_postprocess_batch(p) -> None:
    """After each batch of a queue's call: counted, for Forge's stop flag (on_postprocess)."""
    run = _run_of_now()
    if run is not None and p is run.get("p"):
        run["made"] = run.get("made", 0) + 1


def person_busy() -> bool:
    """Whether Forge runs, or holds for its lock, a generation not the queue's (#170)."""
    return any(queued_task(job) is None for job in forge_host.forge_jobs())


def queued_task(job: Optional[str] = None) -> Optional[int]:
    """The queue's task a generation is a run of: by Forge's id for it, the
    one running now by default. None for the person's own Generate."""
    found = _JOB.match((job if job is not None else forge_host.current_job()) or "")
    return int(found.group(1)) if found else None


# -------------------------------------------------------------- the queue

def missing_extensions() -> List[Dict[str, Any]]:
    """Each pending task that uses a script this WebUI no longer has, and which."""
    tasks, _total = get_models_db().list_tasks(INSTALL_KEY, "active")
    return _missing([task for task in tasks if task["status"] == "pending"])


def _make(only: bool = False, alone: Optional[List[int]] = None, paused: bool = False) -> Queue:
    global _queue
    _queue = Queue(only, alone, paused)
    return _queue


def _missing(tasks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Each of these tasks that uses a script this WebUI no longer has, and which."""
    found = []
    for task in tasks:
        missing = replay.missing_scripts(task["mode"], task["inputs"])
        if missing:
            found.append({"task": task["id"], "prompt": (task["inputs"].get("fixed") or {}).get("prompt"),
                          "missing": missing})
    return found


def start(force: bool = False) -> Dict[str, Any]:
    """
    Start the queue. Unless forced, not while a pending task uses a script
    that is gone: those come back, for the page to ask whether to run them
    without it. Extensions change only with a restart, so one check covers
    the whole run.
    """
    if not queue_enabled():
        return {"started": False, "missing": [], "off": True}
    if not force:
        missing = missing_extensions()
        if missing:
            return {"started": False, "missing": missing}
    queue = _running()
    if queue is not None and queue.only:
        # Started for Run next alone: it goes on with the rest - unless it
        # has just decided it is done, and a new queue starts.
        with _first_lock:
            numbered = None
            if not queue._ending:
                queue.only = False
                queue.alone = None
                numbered = queue._numbered("paused" if queue._paused else "running")
        if numbered is not None:
            queue._write(numbered)
            return {"started": True, "missing": []}
        return {"started": jobs.start(KIND, _make, lambda queue: queue.run(), again=True), "missing": []}
    return {"started": jobs.start(KIND, _make, lambda queue: queue.run()), "missing": []}


def run_next(task_ids: List[int], force: bool = False, alone: bool = False) -> Dict[str, Any]:
    """
    Run these pending tasks before any other, in the order they were queued
    (#169): after the running task, or now - a stopped queue starts for them
    alone, a paused one runs them and stays paused. Not while the queue is
    stopping: it would end before them. Unless forced, not when one uses a
    script that is gone, as Start. With `alone` (Generate for N checkpoints,
    #400), a stopped queue starts for these alone, not for tasks an earlier
    Run next left listed first; those stay listed, for Run next or Start.

    Returns:
        first: the tasks put first; after: the task they wait for, if one is
        running; skipped: each not, and why; missing: as Start's; `off` or
        `stopping` when nothing could be done.
    """
    answer: Dict[str, Any] = {"first": [], "after": None, "skipped": [], "missing": []}
    if not queue_enabled():
        return {**answer, "off": True}
    db = get_models_db()
    pending = []
    for task_id in task_ids:
        task = db.get_task(task_id)
        if task is None or task.get("install") != INSTALL_KEY:
            answer["skipped"].append({"id": task_id, "why": "not found"})
        elif task["status"] != "pending":
            answer["skipped"].append({"id": task_id, "why": f"already {task['status']}"})
        else:
            pending.append(task)
    pending.sort(key=lambda task: task["id"])
    if not force:
        answer["missing"] = _missing(pending)
        if answer["missing"]:
            return answer
    queue = _running()
    if queue is not None and queue.progress.state == "stopping":
        return {**answer, "stopping": True}
    if not pending:
        return answer
    ids = [task["id"] for task in pending]
    with _first_lock:
        _first.extend(task_id for task_id in ids if task_id not in _first)
        _go.update(ids)
        order = _order()
        # A queue started for its own tasks takes these too, asked while it runs.
        numbered = None
        if queue is not None and queue.alone is not None:
            queue.alone.update(ids)
            numbered = queue._numbered("paused" if queue._paused else "running")
    _write_order(order)
    if numbered is not None:
        queue._write(numbered)
    running = queue.run_now if queue is not None else None
    jobs.start(KIND, lambda: _make(only=True, alone=ids if alone else None), lambda queue: queue.run(), again=True)
    return {**answer, "first": ids, "after": running["task"]["id"] if running else None}


def first() -> List[int]:
    """Run next's tasks, in the order they will run: Active lists them so."""
    with _first_lock:
        return list(_first)


def unmoved() -> Set[int]:
    """
    The tasks Run next would not move: those a running queue takes before
    every other already - Run next's, and else the oldest waiting. Paused, a
    queue runs only those asked for since; stopped, Run next runs any task.
    The page disables Run next on them.
    """
    queue = _running()
    if queue is None or queue.progress.state == "stopping":
        return set()
    with _first_lock:
        found = {task_id for task_id in _first if (not queue._paused or task_id in _go)
                 and (queue.alone is None or task_id in queue.alone)}
    if not queue._paused and not queue.only:
        oldest = get_models_db().next_pending_task(INSTALL_KEY)
        if oldest is not None:
            found.add(oldest["id"])
    return found


def _running() -> Optional[Queue]:
    return _queue if jobs.running(KIND) else None


def working() -> bool:
    """
    Whether the queue runs a task or will take the next: a paused one, waiting
    for Resume, is not. A compact of the database waits for one that is (#287).
    """
    queue = _running()
    return queue is not None and queue.progress.state != "paused"


def stop() -> bool:
    queue = _running()
    if queue is not None:
        queue.stop()
    return queue is not None


def pause() -> bool:
    queue = _running()
    if queue is not None:
        queue.pause()
    return queue is not None


def resume() -> bool:
    queue = _running()
    if queue is not None:
        queue.resume()
    return queue is not None


def resume_queue(force: bool = False) -> Dict[str, Any]:
    """
    Resume, as the page asks it (#168): unless forced, not while a Paused task
    uses a script that is gone since a restart - nor, at the first Resume of
    a queue a restart brought back, a pending task it would run - those come
    back, for the page to ask as Start does. `acted` is false with no queue
    running.
    """
    queue = _running()
    if queue is None:
        return {"acted": False, "missing": []}
    if not force:
        db = get_models_db()
        asked = [db.get_task(t) for t in db.paused_tasks(INSTALL_KEY)]
        if queue.unchecked:
            # Brought back after a restart, never started: its pending tasks
            # were never asked about, as Start asks.
            tasks, _total = db.list_tasks(INSTALL_KEY, "active")
            asked += [t for t in tasks if t["status"] == "pending"
                      and (queue.alone is None or t["id"] in queue.alone)]
        missing = _missing([t for t in asked if t is not None])
        if missing:
            return {"acted": False, "missing": missing}
    queue.unchecked = False
    queue.resume()
    return {"acted": True, "missing": []}


def status() -> Dict[str, Any]:
    """The queue's state and progress, and how many tasks have each status."""
    return {"running": jobs.running(KIND),
            "progress": _queue.progress.to_dict() if _queue is not None else None,
            "counts": get_models_db().count_tasks(INSTALL_KEY)}


def recover() -> int:
    """
    At startup: this install's tasks left running or paused by a restart or
    a crash become stopped (#155). A queue kept running or paused comes back
    Paused (#168), with what it was started for: it makes nothing until
    Resume. Not while a queue runs: Settings -> Reload UI starts the page
    again in the same process, with the queue still on. Nor while the queue
    is off: the first start with it on does it.
    """
    if not queue_enabled() or jobs.running(KIND):
        return 0
    db = get_models_db()
    kept = db.queue_state(INSTALL_KEY)
    keep = bool(kept and kept.get("state") in ("running", "paused"))
    # Run next's order as kept (#168), for Active and the queue's next tasks;
    # none asked since a Pause: a restart is one.
    try:
        order = db.run_next_order(INSTALL_KEY)
    except Exception as e:
        say_failure(f"Queue: could not read Run next's order: {type(e).__name__}: {e}")
        order = []
    with _first_lock:
        _first[:] = order + [t for t in _first if t not in order]
        _go.clear()
    # A task with a place is Paused at it; every other is Stopped (#168).
    paused, count = db.recover_tasks(INSTALL_KEY, keep)
    if count:
        say(f"Queue: {count} task(s) left running by a restart are now stopped")
    if paused:
        say(f"Queue: {paused} task(s) a restart left in the middle are Paused at their place")
    if keep:
        alone = kept.get("alone")
        if alone:
            # A Generate for several checkpoints' tasks: Run next's list for them again.
            with _first_lock:
                _first.extend(t for t in alone if t not in _first)
        jobs.start(KIND, lambda: _make(bool(kept.get("only")), alone, paused=True), lambda queue: queue.run())
        say("Queue: brought back paused after a restart; Resume goes on")
    return count
