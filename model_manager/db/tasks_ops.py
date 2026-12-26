"""
Internal module for the generation queue: tasks, and task_generations.

A task is one press of Queue (#150): every input Generate would have been
sent, by name, kept to run later. It is written once when queued; after that
only the queue's own record of it changes - its status, when it ran, its
first run's seed, its error - and the generations its run made are linked to
it. See migrations._migrate_to_v34.

What a task runs with - the checkpoint by Forge's name, its VAE / text
encoders, the settings it takes in place of the press's - is a row of
`task_checkpoints` per checkpoint, in the order they run (v49, #400): one row
for a press of Queue, its checkpoint none when Forge had none selected. Every
task read here is handed them, as `checkpoints`.

A task's status:
  pending     queued, not yet run
  running     the queue is running it
  completed   it ran to the end
  stopped     Stop or Interrupt ended it, or a restart did (#152, #155)
  failed      Forge reported an error, or a file it names is missing
  cancelled   taken out of the queue before it ran (#177)

What the queue keeps across a restart (v51, #168): a run's place on its
checkpoint row - its batches done, the seeds its next batch starts at, the
generation its batches go into - Run next's order on the task (`run_next`),
and the queue's own state, a row per install in `task_queue`.

Active is pending and running, in run order; History the rest, newest first.
Every list is one install's: another WebUI sharing the database cannot run
its tasks.

Used by ModelsDatabase facade - do not import directly.
"""
import json
import os
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Tuple

from ..prompt_rules import trimmed_sql

ACTIVE = ("pending", "running", "paused")
HISTORY = ("completed", "stopped", "failed", "cancelled")

# Written when a task is queued; the rest is the queue's record of it.
_QUEUED_COLUMNS = ("install", "forge", "mode", "inputs", "username", "retry_of", "sent_from", "sent_image_id")
_JSON_COLUMNS = {"inputs"}

# A task's checkpoint row as queued; its status and error are the queue's
# record of its run. `modules` and `settings` are JSON, NULL kept apart from
# an empty list: a press with no VAE / text encoders named sent [].
_CHECKPOINT_COLUMNS = ("checkpoint", "modules", "settings")
_CHECKPOINT_JSON = {"modules", "settings"}
# A run's place (#168), forgotten once its row is finished or its task ended.
_NO_PLACE = "done = NULL, next_seed = NULL, next_subseed = NULL, generation_id = NULL"


# What the queue can be, as kept across a restart (#168).
QUEUE_STATES = ("running", "paused", "stopped")


def _seed_text(seed: Optional[int]) -> Optional[str]:
    return None if seed is None else str(int(seed))


def _seed_number(text: Optional[str]) -> Optional[int]:
    return None if text is None else int(text)


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _marks(values) -> str:
    return ", ".join("?" * len(values))


def _read(row) -> Dict[str, Any]:
    task = dict(row)
    for column in _JSON_COLUMNS & task.keys():
        if task[column] is not None:
            try:
                task[column] = json.loads(task[column])
            except (TypeError, ValueError):
                pass
    return task


def _add_checkpoints(cursor, tasks: List[Dict[str, Any]]) -> None:
    """Give each task its checkpoint rows, in the order they run."""
    if not tasks:
        return
    ids = [t["id"] for t in tasks]
    rows: Dict[int, List[Dict[str, Any]]] = {}
    # `done`: a paused run's batches made (#168), for its row on the page.
    cursor.execute(f"SELECT task_id, place, checkpoint, modules, settings, status, error, done "
                   f"FROM task_checkpoints WHERE task_id IN ({_marks(ids)}) ORDER BY task_id, place", ids)
    for found in cursor.fetchall():
        row = dict(found)
        for column in _CHECKPOINT_JSON:
            if row[column] is not None:
                try:
                    row[column] = json.loads(row[column])
                except (TypeError, ValueError):
                    pass
        rows.setdefault(row.pop("task_id"), []).append(row)
    for task in tasks:
        task["checkpoints"] = rows.get(task["id"], [])


def _write_checkpoints(cursor, task_id: int, checkpoints: List[Dict[str, Any]]) -> None:
    """A queued task's checkpoint rows; one with none when it names none."""
    for place, row in enumerate(checkpoints or [{}]):
        values = [json.dumps(row.get(c), ensure_ascii=False)
                  if c in _CHECKPOINT_JSON and row.get(c) is not None else row.get(c)
                  for c in _CHECKPOINT_COLUMNS]
        cursor.execute(f"INSERT INTO task_checkpoints (task_id, place, {', '.join(_CHECKPOINT_COLUMNS)}) "
                       f"VALUES (?, ?, {_marks(_CHECKPOINT_COLUMNS)})", [task_id, place, *values])


def _add_links(cursor, tasks: List[Dict[str, Any]]) -> None:
    """Give each task the generations its run made, and the id of its copy."""
    if not tasks:
        return
    ids = [t["id"] for t in tasks]
    made: Dict[int, List[int]] = {}
    cursor.execute(f"SELECT task_id, generation_id FROM task_generations "
                   f"WHERE task_id IN ({_marks(ids)}) ORDER BY generation_id", ids)
    for task_id, generation_id in cursor.fetchall():
        made.setdefault(task_id, []).append(generation_id)
    copies: Dict[int, int] = {}
    cursor.execute(f"SELECT retry_of, MAX(id) FROM tasks WHERE retry_of IN ({_marks(ids)}) "
                   f"GROUP BY retry_of", ids)
    for original, copy in cursor.fetchall():
        copies[original] = copy
    for task in tasks:
        task["generations"] = made.get(task["id"], [])
        task["retried_as"] = copies.get(task["id"])


class TasksOps:
    """
    Operations for the tasks tables.

    Receives a cursor factory from the parent facade.
    """

    def __init__(self, cursor_factory: Callable):
        self._cursor = cursor_factory

    def add_task(self, task: Dict[str, Any]) -> int:
        """
        Queue a task. `task` holds its queued columns by name; `install`,
        `mode` and `inputs` are required. `checkpoints`, a list of
        {checkpoint, modules, settings} in the order they run, is written a
        row each - one row with none when it is missing or empty. It starts
        pending.

        Returns:
            The task's id, which is also its place in the queue.
        """
        stale = {"checkpoint", "modules"} & task.keys()
        if stale:
            # Since v49 they are rows of their own: dropped here, they would be lost without a word.
            raise ValueError(f"a task's {', '.join(sorted(stale))} go in `checkpoints` (#400)")
        columns = [c for c in _QUEUED_COLUMNS if c in task]
        values = [json.dumps(task[c], ensure_ascii=False)
                  if c in _JSON_COLUMNS and task[c] is not None else task[c]
                  for c in columns]
        with self._cursor() as cursor:
            cursor.execute(
                f"INSERT INTO tasks ({', '.join(columns)}, status, created_at) "
                f"VALUES ({_marks(columns)}, 'pending', ?)", values + [_now()])
            task_id = cursor.lastrowid
            _write_checkpoints(cursor, task_id, task.get("checkpoints"))
            return task_id

    def get_task(self, task_id: int) -> Optional[Dict[str, Any]]:
        """
        A task, with the generations its run made (`generations`, oldest
        first) and the id of its copy if it was retried (`retried_as`).
        """
        with self._cursor() as cursor:
            cursor.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
            row = cursor.fetchone()
            if not row:
                return None
            task = _read(row)
            _add_checkpoints(cursor, [task])
            _add_links(cursor, [task])
            return task

    def next_pending(self, install: str) -> Optional[Dict[str, Any]]:
        """This install's next task to run: its oldest pending one."""
        with self._cursor() as cursor:
            cursor.execute("SELECT * FROM tasks WHERE install = ? AND status = 'pending' "
                           "ORDER BY id LIMIT 1", (install,))
            row = cursor.fetchone()
            if not row:
                return None
            task = _read(row)
            _add_checkpoints(cursor, [task])
            return task

    def start_task(self, task_id: int) -> bool:
        """Mark a pending task running, its place in Run next's order gone (#168). False if it was not pending."""
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET status = 'running', started_at = ?, run_next = NULL "
                           "WHERE id = ? AND status = 'pending'", (_now(), task_id))
            return cursor.rowcount == 1

    def pause_task(self, task_id: int, first_seed: Optional[int] = None) -> bool:
        """
        A running task paused between two of its batches (#168), its first
        seed kept once, as finish_task() keeps it. False if it was not running.
        """
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET status = 'paused', first_seed = COALESCE(first_seed, ?) "
                           "WHERE id = ? AND status = 'running'", (first_seed, task_id))
            return cursor.rowcount == 1

    def resume_task(self, task_id: int) -> bool:
        """A paused task carried on (#168). False if it was not paused."""
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET status = 'running' WHERE id = ? AND status = 'paused'", (task_id,))
            return cursor.rowcount == 1

    def repoint_modules(self, old: str, new: str, install: str) -> int:
        """
        A queued task's VAE / text encoder paths naming a moved file, pointed at its new path (#470): this
        install's tasks waiting or paused (the plan's Question 9) - a finished task keeps what it ran with, as
        a recorded generation does; none runs during a move; the other WebUI's are its own. The rows changed.
        """
        def same(p):
            return isinstance(p, str) and os.path.normcase(os.path.abspath(p)) == os.path.normcase(os.path.abspath(old))
        changed = 0
        with self._cursor() as cursor:
            cursor.execute("SELECT tc.task_id, tc.place, tc.modules FROM task_checkpoints tc JOIN tasks t "
                           "ON t.id = tc.task_id WHERE t.install = ? AND t.status IN ('pending', 'paused') "
                           "AND tc.modules IS NOT NULL", (install,))
            for task_id, place, text in cursor.fetchall():
                try:
                    modules = json.loads(text)
                except (TypeError, ValueError):
                    continue
                if not isinstance(modules, list) or not any(same(p) for p in modules):
                    continue
                modules = [new if same(p) else p for p in modules]
                cursor.execute("UPDATE task_checkpoints SET modules = ? WHERE task_id = ? AND place = ?",
                               (json.dumps(modules, ensure_ascii=False), task_id, place))
                changed += 1
        return changed

    def paused_tasks(self, install: str) -> List[int]:
        """This install's paused tasks, oldest first: the order Resume carries them on in (#168)."""
        with self._cursor() as cursor:
            cursor.execute("SELECT id FROM tasks WHERE install = ? AND status = 'paused' ORDER BY id", (install,))
            return [r[0] for r in cursor.fetchall()]

    def finish_task(self, task_id: int, status: str, error: Optional[str] = None,
                    first_seed: Optional[int] = None) -> None:
        """
        Record how a task ended. Its first run's seed is kept once and never
        replaced: a retry is a new task, made from this one (#161).
        """
        if status not in HISTORY:
            raise ValueError(f"a task cannot finish as {status!r}")
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET status = ?, error = ?, finished_at = ?, "
                           "first_seed = COALESCE(first_seed, ?) WHERE id = ?",
                           (status, error, _now(), first_seed, task_id))
            # A run never reached keeps no seeds drawn for it (#168).
            cursor.execute(f"UPDATE task_checkpoints SET {_NO_PLACE} WHERE task_id = ? AND status IS NULL",
                           (task_id,))

    def finish_checkpoint(self, task_id: int, place: int, status: str, error: Optional[str] = None) -> None:
        """
        How one checkpoint's run of a task ended (#400): completed, failed or
        stopped. Its place goes with it (#168).
        """
        if status not in ("completed", "failed", "stopped"):
            raise ValueError(f"a checkpoint's run cannot end as {status!r}")
        with self._cursor() as cursor:
            cursor.execute("UPDATE task_checkpoints SET status = ?, error = ?, done = NULL, next_seed = NULL, "
                           "next_subseed = NULL, generation_id = NULL WHERE task_id = ? AND place = ?",
                           (status, error, task_id, place))

    def cancel(self, install: str, task_id: int) -> bool:
        """
        Take a pending task of this install's out of the queue: it ends as
        cancelled, and stays in History (#177). False if it was not pending -
        the queue may have started it meanwhile, and then Stop ends it. Its
        place in Run next's order goes with it (#168).
        """
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET status = 'cancelled', finished_at = ?, run_next = NULL "
                           "WHERE id = ? AND install = ? AND status = 'pending'",
                           (_now(), task_id, install))
            return cursor.rowcount == 1

    def recover(self, install: str, keep_places: bool) -> Tuple[int, int]:
        """
        At startup (#155, #168): with the queue kept running or paused, each of
        this install's Running or Paused tasks with a place becomes, or stays,
        Paused at it; every other becomes Stopped - one that runs whole, one
        whose first call had not ended. With the queue kept stopped, every one
        becomes Stopped, as a Stop a crash cut short asked. In one transaction.

        Returns:
            (how many are Paused, how many Stopped)
        """
        placed = "id IN (SELECT task_id FROM task_checkpoints WHERE status IS NULL AND done IS NOT NULL)"
        paused = 0
        with self._cursor() as cursor:
            if keep_places:
                cursor.execute(f"UPDATE tasks SET status = 'paused' WHERE install = ? "
                               f"AND status IN ('running', 'paused') AND {placed}", (install,))
                paused = cursor.rowcount
            left = f" AND NOT {placed}" if keep_places else ""
            stopping = f"install = ? AND status IN ('running', 'paused'){left}"
            # A Stopped task keeps no place: nothing carries it on (#168).
            cursor.execute(f"UPDATE task_checkpoints SET {_NO_PLACE} WHERE status IS NULL "
                           f"AND task_id IN (SELECT id FROM tasks WHERE {stopping})", (install,))
            cursor.execute(f"UPDATE tasks SET status = 'stopped', finished_at = ? WHERE {stopping}",
                           (_now(), install))
            return paused, cursor.rowcount

    def link_generation(self, task_id: int, generation_id: int) -> None:
        """Note that a generation was made by this task's run."""
        with self._cursor() as cursor:
            cursor.execute("INSERT OR IGNORE INTO task_generations (task_id, generation_id) "
                           "VALUES (?, ?)", (task_id, generation_id))

    def list_tasks(self, install: str, which: str, offset: int = 0, limit: Optional[int] = None,
                   first: Optional[List[int]] = None, hidden: bool = False) -> Tuple[List[Dict[str, Any]], int]:
        """
        A page of this install's Active or History list, and how many the
        whole list holds. Active is in run order: the running task, the
        paused ones oldest first (#168), then
        `first` - Run next's, in the order asked (#169), as the queue holds
        it, kept on `run_next` (#168) - then the rest as queued. History newest first, by
        when each ended and then by id - two can end in the same second.
        Hidden tasks are in neither (#164) - but in History, with `hidden`,
        among the rest in their place (#178).
        """
        first = list(first or [])
        if which == "active":
            statuses = ACTIVE
            asked = " ".join(f"WHEN ? THEN {n}" for n in range(len(first)))
            order = ("CASE status WHEN 'running' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END"
                     + (f", CASE id {asked} ELSE {len(first)} END" if first else "") + ", id")
        elif which == "history":
            statuses, order, first = HISTORY, "finished_at DESC, id DESC", []
        else:
            raise ValueError(f"no list {which!r}")
        shown = "" if hidden and which == "history" else "hidden = 0 AND "
        where = f"install = ? AND {shown}status IN ({_marks(statuses)})"
        args = [install, *statuses]
        with self._cursor() as cursor:
            cursor.execute(f"SELECT COUNT(*) FROM tasks WHERE {where}", args)
            total = cursor.fetchone()[0]
            page = f" LIMIT {int(limit)} OFFSET {int(offset)}" if limit is not None else ""
            cursor.execute(f"SELECT * FROM tasks WHERE {where} ORDER BY {order}{page}", args + first)
            tasks = [_read(r) for r in cursor.fetchall()]
            _add_checkpoints(cursor, tasks)
            _add_links(cursor, tasks)
            return tasks, total

    def count_tasks(self, install: str) -> Dict[str, int]:
        """
        How many of this install's tasks have each status, hidden ones left
        out - and how many are hidden (`hidden`), for History to offer (#178).
        """
        counts = {status: 0 for status in ACTIVE + HISTORY}
        with self._cursor() as cursor:
            cursor.execute("SELECT status, COUNT(*) FROM tasks WHERE install = ? AND hidden = 0 "
                           "GROUP BY status", (install,))
            counts.update({status: count for status, count in cursor.fetchall()})
            cursor.execute("SELECT COUNT(*) FROM tasks WHERE install = ? AND hidden = 1", (install,))
            counts["hidden"] = cursor.fetchone()[0]
        return counts

    def hide_history(self, install: str) -> int:
        """
        Hide every task in this install's History. Nothing is deleted: the
        tasks, their generations and their files stay (#164).

        Returns:
            How many were hidden.
        """
        with self._cursor() as cursor:
            cursor.execute(f"UPDATE tasks SET hidden = 1 WHERE install = ? AND hidden = 0 "
                           f"AND status IN ({_marks(HISTORY)})", (install, *HISTORY))
            return cursor.rowcount

    def unhide(self, install: str, task_id: int) -> bool:
        """Show a task Clear history hid in History again (#178). False if it was not hidden."""
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET hidden = 0 WHERE id = ? AND install = ? AND hidden = 1",
                           (task_id, install))
            return cursor.rowcount == 1

    def images_of(self, task_ids: List[int]) -> Dict[int, List[Dict[str, Any]]]:
        """
        The images each task's run made, by task: its generations oldest
        first, each image in its place - with what the Generations tab's
        switches read: its level, the user's rating when set, and how long
        its prompt is.
        """
        if not task_ids:
            return {}
        found: Dict[int, List[Dict[str, Any]]] = {}
        with self._cursor() as cursor:
            cursor.execute(f"""
                SELECT tg.task_id, gi.id, gi.generation_id, gi.position,
                       COALESCE(gi.user_nsfw_level, gi.prompt_nsfw_level) AS level,
                       LENGTH({trimmed_sql('p.text')}) AS prompt_length
                FROM task_generations tg
                JOIN generation_images gi ON gi.generation_id = tg.generation_id
                LEFT JOIN generation_prompts p ON p.id = gi.prompt_id
                WHERE tg.task_id IN ({_marks(task_ids)})
                ORDER BY tg.task_id, gi.generation_id, gi.position
            """, list(task_ids))
            for row in cursor.fetchall():
                image = dict(row)
                found.setdefault(image.pop("task_id"), []).append(image)
        return found

    def several_runs(self) -> bool:
        """
        Whether any task holds two or more checkpoints and made two or more
        generations: whether a level of the Generations tab can hold a task's
        tile at all (#401). Asked once a request before the level is read, so
        a library with no such task reads its levels as it always has.
        """
        with self._cursor() as cursor:
            cursor.execute("""SELECT EXISTS (
                SELECT 1 FROM (SELECT task_id FROM task_checkpoints GROUP BY task_id HAVING COUNT(*) > 1) c
                JOIN (SELECT task_id FROM task_generations GROUP BY task_id HAVING COUNT(*) > 1) g
                     ON g.task_id = c.task_id)""")
            return bool(cursor.fetchone()[0])

    def checkpoint_counts(self, task_ids: List[int]) -> Dict[int, int]:
        """How many checkpoints each task holds, run or not: a task tile's name (#401)."""
        if not task_ids:
            return {}
        with self._cursor() as cursor:
            cursor.execute(f"SELECT task_id, COUNT(*) FROM task_checkpoints WHERE task_id IN ({_marks(task_ids)}) "
                           f"GROUP BY task_id", list(task_ids))
            return {row[0]: row[1] for row in cursor.fetchall()}

    # -------------------------------------------- kept across a restart (#168)

    def keep_place(self, task_id: int, place: int, done: int, seed: Optional[int],
                   subseed: Optional[int], generation_id: Optional[int] = None,
                   first_seed: Optional[int] = None) -> None:
        """
        Where a task's run stands, on its checkpoint row: its batches done,
        the seed and variation seed its next batch starts at, and the
        generation its batches are recorded into. The seeds kept as text, so
        a seed of 2^63 or more is kept whole. The task's first seed with it,
        kept once (finish_task), so Retry has it whatever ends the task (#168).
        """
        with self._cursor() as cursor:
            cursor.execute("UPDATE task_checkpoints SET done = ?, next_seed = ?, next_subseed = ?, "
                           "generation_id = ? WHERE task_id = ? AND place = ?",
                           (done, _seed_text(seed), _seed_text(subseed), generation_id, task_id, place))
            if first_seed is not None:
                cursor.execute("UPDATE tasks SET first_seed = COALESCE(first_seed, ?) WHERE id = ?",
                               (first_seed, task_id))

    def place_of(self, task_id: int) -> Optional[Dict[str, Any]]:
        """
        The place of a task's first run not yet finished that has one:
        {place, done, seed, subseed, generation_id}; None when no run has one.
        """
        with self._cursor() as cursor:
            cursor.execute("SELECT place, done, next_seed, next_subseed, generation_id FROM task_checkpoints "
                           "WHERE task_id = ? AND status IS NULL AND done IS NOT NULL ORDER BY place LIMIT 1",
                           (task_id,))
            row = cursor.fetchone()
        if row is None:
            return None
        return {"place": row[0], "done": row[1], "seed": _seed_number(row[2]), "subseed": _seed_number(row[3]),
                "generation_id": row[4]}

    def keep_drawn_seeds(self, task_id: int, seed: Optional[int], subseed: Optional[int]) -> None:
        """
        A task of several checkpoints' seeds, as drawn once as it starts, on
        each of its runs not begun - none done - so the runs left keep the one
        draw across a restart (#400, #168). One statement: every row or none.
        """
        with self._cursor() as cursor:
            cursor.execute("UPDATE task_checkpoints SET next_seed = ?, next_subseed = ? "
                           "WHERE task_id = ? AND status IS NULL AND done IS NULL",
                           (_seed_text(seed), _seed_text(subseed), task_id))

    def drawn_seeds(self, task_id: int) -> Optional[Tuple[Optional[int], Optional[int]]]:
        """
        The seeds a task of several checkpoints drew as it first started -
        (seed, variation seed) - from a run not begun, or one paused before
        its first batch; None when none is kept.
        """
        with self._cursor() as cursor:
            cursor.execute("SELECT next_seed, next_subseed FROM task_checkpoints WHERE task_id = ? "
                           "AND status IS NULL AND (done IS NULL OR done = 0) AND next_seed IS NOT NULL "
                           "ORDER BY place LIMIT 1", (task_id,))
            row = cursor.fetchone()
        return None if row is None else (_seed_number(row[0]), _seed_number(row[1]))

    def clear_place(self, task_id: int, place: int) -> None:
        """Forget a run's place: its row is finished, or its task ended."""
        with self._cursor() as cursor:
            cursor.execute("UPDATE task_checkpoints SET done = NULL, next_seed = NULL, next_subseed = NULL, "
                           "generation_id = NULL WHERE task_id = ? AND place = ?", (task_id, place))

    def set_run_next(self, install: str, task_ids: List[int]) -> None:
        """
        Run next's order, whole (#169): these of this install's tasks first,
        in this order, 1 first, and no other of its tasks named. Written as a
        whole, so it cannot keep a task the order has dropped; only a pending
        task takes a place, so an order taken before a task started, written
        after, does not name it again (#168).
        """
        with self._cursor() as cursor:
            cursor.execute("UPDATE tasks SET run_next = NULL WHERE install = ? AND run_next IS NOT NULL", (install,))
            cursor.executemany("UPDATE tasks SET run_next = ? WHERE id = ? AND install = ? AND status = 'pending'",
                               [(n, task_id, install) for n, task_id in enumerate(task_ids, start=1)])

    def run_next_order(self, install: str) -> List[int]:
        """Run next's order as kept: this install's pending tasks it names, first first."""
        with self._cursor() as cursor:
            cursor.execute("SELECT id FROM tasks WHERE install = ? AND status = 'pending' AND run_next IS NOT NULL "
                           "ORDER BY run_next, id", (install,))
            return [row[0] for row in cursor.fetchall()]

    def save_queue_state(self, install: str, state: str, only: bool = False,
                         alone: Optional[List[int]] = None) -> None:
        """This install's queue as it stands: running, paused or stopped, and what it was started for."""
        if state not in QUEUE_STATES:
            raise ValueError(f"a queue cannot be {state!r}")
        with self._cursor() as cursor:
            cursor.execute("INSERT OR REPLACE INTO task_queue (install, state, only, alone, updated_at) "
                           "VALUES (?, ?, ?, ?, ?)",
                           (install, state, 1 if only else 0,
                            json.dumps(sorted(alone)) if alone is not None else None, _now()))

    def stop_queue(self, install: str, only: bool = False, alone: Optional[List[int]] = None,
                   task_ids: Optional[List[int]] = None) -> int:
        """
        Stop, kept (#168): this install's queue written stopped and the paused
        tasks it held ended Stopped, in one transaction - a crash between them
        cannot leave a paused task under a stopped queue. Returns how many it ended.
        """
        with self._cursor() as cursor:
            cursor.execute("INSERT OR REPLACE INTO task_queue (install, state, only, alone, updated_at) "
                           "VALUES (?, 'stopped', ?, ?, ?)",
                           (install, 1 if only else 0, json.dumps(sorted(alone)) if alone is not None else None,
                            _now()))
            return self._stop_paused(cursor, task_ids or [])

    def stop_tasks(self, task_ids: List[int]) -> int:
        """These paused tasks ended Stopped, their paused runs with them (#168). Returns how many."""
        with self._cursor() as cursor:
            return self._stop_paused(cursor, task_ids)

    @staticmethod
    def _stop_paused(cursor, task_ids: List[int]) -> int:
        if not task_ids:
            return 0
        marks = _marks(task_ids)
        cursor.execute(f"UPDATE task_checkpoints SET status = 'stopped', {_NO_PLACE} WHERE status IS NULL "
                       f"AND task_id IN (SELECT id FROM tasks WHERE status = 'paused' AND id IN ({marks}))",
                       list(task_ids))
        cursor.execute(f"UPDATE tasks SET status = 'stopped', finished_at = ? WHERE status = 'paused' "
                       f"AND id IN ({marks})", [_now(), *task_ids])
        return cursor.rowcount

    def queue_state(self, install: str) -> Optional[Dict[str, Any]]:
        """This install's queue as last kept - {state, only, alone} - or None when none was."""
        with self._cursor() as cursor:
            cursor.execute("SELECT state, only, alone FROM task_queue WHERE install = ?", (install,))
            row = cursor.fetchone()
        if row is None:
            return None
        return {"state": row[0], "only": bool(row[1]), "alone": json.loads(row[2]) if row[2] is not None else None}

    def files_in_use(self, paths: List[str]) -> List[str]:
        """
        Which of these files a task still names in its inputs. A retry's copy
        names its original's files, which outlive the original (#161).
        """
        used = []
        with self._cursor() as cursor:
            for path in paths:
                # As add_task wrote it: a JSON string, quotes and all.
                cursor.execute("SELECT 1 FROM tasks WHERE instr(inputs, ?) > 0 LIMIT 1",
                               (json.dumps(path, ensure_ascii=False),))
                if cursor.fetchone():
                    used.append(path)
        return used

    def generations_of(self, cursor, task_id: int) -> List[int]:
        """The generations a task's run made, oldest first, inside a caller's transaction."""
        cursor.execute("SELECT generation_id FROM task_generations WHERE task_id = ? "
                       "ORDER BY generation_id", (task_id,))
        return [r[0] for r in cursor.fetchall()]

    def remove(self, cursor, task_id: int) -> Optional[Dict[str, Any]]:
        """
        Delete a task and its links, inside a caller's transaction. A running
        task is not deleted: the queue is running it (#162); nor a paused one,
        which the queue carries on (#168).

        Returns:
            The task as it was, or None if there was none, or it was running or paused.
        """
        cursor.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
        row = cursor.fetchone()
        if not row or row["status"] in ("running", "paused"):
            return None
        task = _read(row)
        _add_checkpoints(cursor, [task])
        cursor.execute("DELETE FROM task_generations WHERE task_id = ?", (task_id,))
        cursor.execute("DELETE FROM task_checkpoints WHERE task_id = ?", (task_id,))
        cursor.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        return task
