"""
The database itself: how it is opened, and everything that can be asked of it.

One SQLite file holds the whole library. This module owns the connection and
hands the actual queries to the operation modules beside it - it is the single
door in, so callers never import those directly.

WHAT LIVES WHERE
  migrations.py         schema history; read only when the schema changes
  models_ops.py         models and versions: writing them, reading them back
  query.py              turning a filter bar into one grouped SQL query
  images_ops.py         the image rows belonging to a version
  generations_ops.py    the images you generate, and the model files each used
  tasks_ops.py          the generation queue: tasks, and the generations each made
  downloads_ops.py      the download queue, kept across a restart

Connections are per-thread: scans and syncs run on several threads at once and
SQLite objects cannot cross between them.
"""
import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from datetime import datetime
from typing import Optional, List, Dict, Any, Set, Tuple
from contextlib import contextmanager

from .migrations import run_migrations
from .models_ops import ModelsOps, _stored_spelling
from .query import GridQuery
from .images_ops import ImagesOps, forget_unshown
from .generations_ops import GenerationsOps
from .tasks_ops import TasksOps
from .downloads_ops import DownloadsOps
from .gallery_ops import GalleryOps
from ..comfy_graph import FILLED_KEY, JUDGED_KEY, READER, set_switch_reader, switch_from
from ..forge_host import setting
from ..model_dirs import file_modified
from ..console import say


# The schema this code expects. Bumping it means adding a migration.
SCHEMA_VERSION = 52

# How long a call waits for another's write before "database is locked".
BUSY_SECONDS = 30.0
# How long it waits while the database is compacted (#287): a VACUUM holds
# the database for its whole length, past 30 s on a slow disk, and a write
# that gave up - a generation's record - would be lost. Reads never wait.
COMPACT_WAIT_SECONDS = 3600.0
# Set while upkeep.Compact runs.
compacting = threading.Event()


class ModelsDatabase:
    """
    SQLite database for model metadata and images.

    A facade: it owns the connection and delegates the work to the operation
    modules, so the rest of the extension has one thing to import.
    """

    DB_NAME = "models.db"

    def __init__(self, extension_dir: str, custom_db_path: Optional[str] = None):
        """Initialize the database.

        Args:
            extension_dir: The extension directory (used as fallback for db location)
            custom_db_path: Optional full path to database file (including filename)
        """
        if custom_db_path:
            self.db_path = custom_db_path
            self.db_dir = os.path.dirname(custom_db_path)
        else:
            self.db_dir = extension_dir
            self.db_path = os.path.join(extension_dir, self.DB_NAME)

        self._local = threading.local()
        self._init_db()

        self._models = ModelsOps(self._cursor)
        self._images = ImagesOps(self._cursor)
        self._generations = GenerationsOps(self._cursor)
        self._tasks = TasksOps(self._cursor)
        self._downloads = DownloadsOps(self._cursor)
        self._gallery = GalleryOps(self._cursor)

    def _read_comfy_switch(self) -> Tuple[bool, Optional[int]]:
        """
        Whether stored images are judged by their ComfyUI graphs, and the
        reader Fill last finished with (#232) - for comfy_graph's copy in
        memory, which the rules read; handed to it by get_models_db, for
        the one database the WebUI uses. On a short-lived connection of its
        own, read-only, never through _cursor, whose exit commits. By the
        path as given: a `file:` address of a path on another computer (a share)
        is refused by SQLite. Raises when it cannot read: the copy then keeps
        what it held.
        """
        if not os.path.isfile(self.db_path):
            raise FileNotFoundError(self.db_path)   # connect() would make one
        connection = sqlite3.connect(self.db_path, timeout=2)
        try:
            connection.execute("PRAGMA query_only = ON")
            found = dict(connection.execute("SELECT key, value FROM schema_info WHERE key IN (?, ?)",
                                            (JUDGED_KEY, FILLED_KEY)).fetchall())
        finally:
            connection.close()
        return switch_from(found)

    def _get_connection(self) -> sqlite3.Connection:
        """Get thread-local database connection."""
        if not hasattr(self._local, 'connection') or self._local.connection is None:
            # Wait for locks rather than failing, and use WAL so a read during
            # a long scan does not block.
            self._local.connection = sqlite3.connect(self.db_path, timeout=BUSY_SECONDS)
            self._local.connection.row_factory = sqlite3.Row
            self._local.connection.execute("PRAGMA journal_mode=WAL")
            self._local.waits_compact = False
        return self._local.connection

    @contextmanager
    def _cursor(self):
        """Context manager for database cursor."""
        conn = self._get_connection()
        # While a compact runs, a write waits for it; the first call after it
        # waits as long as ever again. Set only when it changes, so a call
        # inside another keeps what the outer one set.
        waits = compacting.is_set()
        if waits != self._local.waits_compact:
            seconds = COMPACT_WAIT_SECONDS if waits else BUSY_SECONDS
            conn.execute(f"PRAGMA busy_timeout = {int(seconds * 1000)}")
            self._local.waits_compact = waits
        cursor = conn.cursor()
        try:
            yield cursor
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            cursor.close()

    def _init_db(self):
        """Create the version table and run whatever migrations are missing."""
        try:
            self._init_tables()
        except Exception as error:
            # Rolled back to the step before the one that failed: each earlier
            # step is committed with its version, so the next start goes on
            # from the failed one (#391).
            _migration_failed(str(error), getattr(error, "case", None), getattr(error, "newer", None))
            raise
        # Committed: the page's notice goes, and its tabs start.
        _migration_ended()

    def _init_tables(self):
        with self._cursor() as cursor:
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS schema_info (
                    key TEXT PRIMARY KEY,
                    value TEXT
                )
            """)
            current_version = _version_in(cursor)
        self._refuse_newer(current_version)
        if current_version >= SCHEMA_VERSION:
            return
        # Said to the page while it runs (#285), the tabs held until it ends -
        # a library's, not a new file's, which takes no time. Said before the
        # lock is taken: a failure is kept only once the page has a migration
        # to fail.
        if current_version:
            _migration_said(current_version, "")
        # Two WebUIs sharing the database both read the old version; the
        # first lets go of the database's write lock between steps and inside
        # seven of them, so the second ran steps the first was running (#428).
        # The lock file is held for the whole run instead, and the version
        # read again under it, on this connection with no transaction open:
        # it sees every step the other WebUI committed. A new database's
        # first rows wait for the lock too - written before it, their
        # transaction holds the write lock the first WebUI's next step needs,
        # while this one waits for the lock file that WebUI holds.
        with _migrating_alone(self.db_path, current_version):
            with self._cursor() as cursor:
                version = _version_in(cursor)
                self._refuse_newer(version)
                if version >= SCHEMA_VERSION:
                    return               # the other WebUI did it
                if version == 0:
                    # A database made now, by this version: notes for people
                    # updating from before it do not apply (release_notes.py).
                    # Written before the run, so it is committed with its first
                    # step: a first run that fails keeps the steps it finished,
                    # and the next start no longer reads v0 (#391).
                    from ..version import VERSION
                    cursor.execute("INSERT OR IGNORE INTO schema_info (key, value) VALUES ('created_by', ?)",
                                   (VERSION,))
                    # Nothing stored yet is judged without its ComfyUI graph: a
                    # new library is judged filled from the start, and never
                    # offered Fill (#232).
                    cursor.executemany("INSERT OR IGNORE INTO schema_info (key, value) VALUES (?, ?)",
                                       ((JUDGED_KEY, "1"), (FILLED_KEY, str(READER))))
                said = (lambda text: _migration_said(version, text)) if version else None
                if said:
                    said("")
                run_migrations(cursor, version, SCHEMA_VERSION,
                               self.db_path, self.db_dir, progress=said)

    def _refuse_newer(self, version: int) -> None:
        """
        A newer copy of the extension, sharing this database, has changed its
        shape: this one's queries and writes are for the old one. It used to
        run them anyway. Found after waiting for the other WebUI (#428), the
        page says so as it does at a start (#136).
        """
        if version > SCHEMA_VERSION:
            error = MigrationStopped(
                f"[ModelManager] The database {self.db_path} is at schema v{version}, "
                f"newer than this copy of the extension knows (v{SCHEMA_VERSION}). "
                "Update this copy - another WebUI sharing the database has been updated.", "newer")
            error.newer = {"schema": version, "known": SCHEMA_VERSION, "path": self.db_path}
            raise error

    # ==================== Notes to the user ====================

    def get_info(self, key: str) -> Optional[str]:
        """A value kept beside the schema version, in schema_info; None if unset."""
        with self._cursor() as cursor:
            cursor.execute("SELECT value FROM schema_info WHERE key = ?", (key,))
            row = cursor.fetchone()
            return row[0] if row else None

    def set_info(self, key: str, value: Optional[str]) -> None:
        """Keep a value beside the schema version, in schema_info; None forgets it."""
        with self._cursor() as cursor:
            if value is None:
                cursor.execute("DELETE FROM schema_info WHERE key = ?", (key,))
            else:
                cursor.execute("INSERT OR REPLACE INTO schema_info (key, value) VALUES (?, ?)", (key, value))

    # ==================== The Civitai Images tab (#209) ====================

    def gallery_level(self, seed: int, scope):
        """A level of the Civitai Images tab, read once: its counts, a page, its groups. See GalleryOps.level."""
        return self._gallery.level(seed, scope)

    def gallery_models_named(self, text: str, limit: int = 50) -> List[Dict[str, Any]]:
        """The library's models whose name holds `text`, for the Filters menu's box (#444). See GalleryOps."""
        return self._gallery.models_named(text, limit)

    def gallery_filter_lists(self) -> Dict[str, List[str]]:
        """What the Civitai Images tab's Filters menu lists (#444). See GalleryOps.filter_lists."""
        return self._gallery.filter_lists()

    def gallery_searched_versions(self, scope) -> List[Dict[str, Any]]:
        """The library's versions a search of the Civitai Images tab names (#502). See GalleryOps.searched_versions."""
        return self._gallery.searched_versions(scope)

    def gallery_prompt_names(self, keys) -> Dict[int, str]:
        """Prompt groups' names, their texts tidied. See GalleryOps."""
        return self._gallery.prompt_names(keys)

    def gallery_images(self, keys) -> List[Dict[str, Any]]:
        """The Gallery's images by (image id, version id), in order. See GalleryOps."""
        return self._gallery.images(keys)

    def gallery_signature(self, order: str = "shuffled") -> Tuple[Any, ...]:
        """What changes when the Civitai Images tab's images might, in `order`. See GalleryOps."""
        return self._gallery.signature(order)

    # ==================== Models & versions ====================

    def upsert_civitai_model(self, model_data: Dict[str, Any],
                             from_civitai: bool = False):
        """Insert or update a Civitai model record. See db/models_ops.py."""
        self._models.upsert_civitai_model(model_data, from_civitai)

    def set_model_gone(self, model_id: int) -> None:
        """Civitai answered 404 for this model (#262). See db/models_ops.py."""
        self._models.set_model_gone(model_id)

    def store_civitai_versions(self, model_id: int, versions: List[Dict[str, Any]],
                               from_civitai: bool = False) -> bool:
        """Record the versions Civitai lists for a model. See db/models_ops.py."""
        return self._models.store_civitai_versions(model_id, versions, from_civitai)

    def get_civitai_versions(self, model_id: int) -> Tuple[Optional[List[Dict[str, Any]]], Optional[str]]:
        """A model's stored versions, and when Civitai last listed them."""
        return self._models.get_civitai_versions(model_id)

    def civitai_versions_for(self, model_ids) -> Dict[int, Tuple[List[Dict[str, Any]], Optional[str]]]:
        """Many models' stored versions and their times, in one read (#218). See db/models_ops.py."""
        return self._models.civitai_versions_for(model_ids)

    def held_version_ids(self, model_ids) -> Dict[int, Dict[int, Tuple[Optional[str], Optional[str]]]]:
        """{model id: {each of its versions with a file in the library: (base model, published date)}}. See db/models_ops.py."""
        return self._models.held_version_ids(model_ids)

    def store_version_lookups(self, versions: List[Dict[str, Any]]) -> int:
        """What Civitai's lookup by hash said of recorded versions (#229). See db/models_ops.py."""
        return self._models.store_version_lookups(versions)

    def version_lookup_hashes(self, model_ids) -> Dict[int, str]:
        """{version id: SHA-256} of these models' recorded versions, for the lookup by hash (#229)."""
        return self._models.version_lookup_hashes(model_ids)

    def count_listed_versions(self, model_ids) -> int:
        """How many versions these models' stored lists name (#229's lookups, for the sync estimate)."""
        return self._models.count_listed_versions(model_ids)

    def version_usage_controls(self, version_ids) -> Dict[int, str]:
        """{version id: Civitai's usageControl word}, from the stored lookups (#229)."""
        return self._models.version_usage_controls(version_ids)

    def get_civitai_model(self, model_id: int) -> Optional[Dict[str, Any]]:
        """Get a Civitai model by ID."""
        return self._models.get_civitai_model(model_id)

    def set_bookmark(self, model_id: int, bookmarked: bool) -> bool:
        """Set bookmark status for a model."""
        return self._models.set_bookmark(model_id, bookmarked)

    def set_pin(self, model_id: Optional[int], file_path: Optional[str], pinned: bool) -> bool:
        """Pin a card to the front of the grid, or unpin it. See db/models_ops.py."""
        return self._models.set_pin(model_id, file_path, pinned)

    def upsert_version(self, version_data: Dict[str, Any]):
        """Insert or update a model version record."""
        self._models.upsert_version(version_data)

    def upsert_identified(self, model_data: Dict[str, Any], version_data: Dict[str, Any],
                          from_civitai: bool = False):
        """A file identified: its model and its version, in one transaction. See db/models_ops.py."""
        self._models.upsert_identified(model_data, version_data, from_civitai)

    def files_with_types(self) -> List[Dict[str, Any]]:
        """Every file a header has been read for. See ModelsOps.files_with_types()."""
        return self._models.files_with_types()

    def move_version(self, old_path: str, new_path: str) -> None:
        """A file moved on disk; its row follows. See ModelsOps.move_version()."""
        self._models.move_version(old_path, new_path)

    def delete_version(self, file_path: str):
        """Delete a version record by file path."""
        self._models.delete_version(file_path)

    def prune_orphans(self) -> Tuple[int, int]:
        """Forget models with no files left, and images of versions gone."""
        return self._models.prune_orphans()

    def set_lookup_failed(self, file_path: str, failed: bool = True):
        """
        Note whether Civitai knows this file, so a sync can stop retrying.

        Called with False once a lookup succeeds, so a model that turns up on
        Civitai later stops being marked.
        """
        stamp = datetime.now().isoformat() if failed else None
        with self._cursor() as cursor:
            cursor.execute(
                "UPDATE files SET civitai_lookup_failed_at = ? WHERE file_path = ?",
                (stamp, _stored_spelling(cursor, file_path))
            )

    def set_architecture(self, file_path: str, preset: Optional[str],
                         model_class: Optional[str],
                         bundled_text_encoder: bool, bundled_vae: bool,
                         checked: Optional[str], file_type: Optional[str] = None,
                         note: Optional[str] = None, alias: Optional[str] = None):
        """
        Record what a model file's own contents say it is. See file_identity.py.

        `checked` is the file's modified time when it was read, so a walk can
        skip files unchanged since - including ones whose model could not be
        told, which are recorded with preset None rather than read again.
        `alias` is a LoRA's ss_output_name, which Forge loads it by too.
        """
        with self._cursor() as cursor:
            cursor.execute(
                "UPDATE files SET architecture = ?, architecture_class = ?,"
                " bundled_text_encoder = ?, bundled_vae = ?, architecture_checked = ?,"
                " file_type = ?, identified_by = ?, lora_alias = ?"
                " WHERE file_path = ?",
                (preset, model_class, int(bool(bundled_text_encoder)), int(bool(bundled_vae)),
                 checked, file_type, note, alias, _stored_spelling(cursor, file_path))
            )

    def count_lookup_failed(self) -> int:
        """How many files a sync will skip because Civitai did not know them."""
        with self._cursor() as cursor:
            cursor.execute(
                "SELECT COUNT(*) FROM files WHERE civitai_lookup_failed_at IS NOT NULL"
            )
            return cursor.fetchone()[0]

    def set_downloaded_at(self, file_path: str):
        """
        Record when a version was downloaded (called after a Civitai download).

        Uses the file's own modification time, which is when the download
        finished writing. Wall-clock "now" would instead capture when the
        follow-up sync completed - that trails the download by seconds for a
        small file and much longer for a large one, which reorders a batch of
        downloads relative to the order they actually arrived.

        Never overwrites an existing value: re-syncing a model must not rewrite
        the day it was obtained.
        """
        downloaded_at = file_modified(file_path) or datetime.now().isoformat()

        with self._cursor() as cursor:
            cursor.execute("""
                UPDATE files
                SET downloaded_at = ?
                WHERE file_path = ? AND downloaded_at IS NULL
            """, (downloaded_at, _stored_spelling(cursor, file_path)))

    def get_version(self, file_path: str) -> Optional[Dict[str, Any]]:
        """Get a version by file path."""
        return self._models.get_version(file_path)

    def get_versions_for_model(self, model_id: int) -> List[Dict[str, Any]]:
        """Get all local versions for a Civitai model."""
        return self._models.get_versions_for_model(model_id)

    def query_models_grouped(self, grid: GridQuery, counts: Optional[Dict[str, int]] = None
                             ) -> Tuple[List[Dict[str, Any]], int]:
        """The grid's page and how many cards match. See db/query.py."""
        return self._models.query_models_grouped(grid, counts)

    def count_images_by_version(self, version_ids: Optional[List[int]] = None) -> Dict[int, int]:
        """How many images are cached per version. See db/images_ops.py."""
        return self._images.count_by_version(version_ids)

    def get_linked_versions(self, synced_before: Optional[str] = None) -> List[Dict[str, Any]]:
        """Local versions that already resolve to a Civitai model."""
        return self._models.get_linked_versions(synced_before)

    def insert_missing_versions(self, rows: List[Dict[str, Any]]) -> int:
        """Record files not already in the database. See db/models_ops.py."""
        return self._models.insert_missing_versions(rows)

    def refresh_file_stats(self, rows: List[Dict[str, Any]]) -> int:
        """A walk's size and modified time for files already held. See db/models_ops.py."""
        return self._models.refresh_file_stats(rows)

    def store_file_hashes(self, file_path: str, hashes: Dict[str, str], checked: Optional[str]) -> None:
        """A file's hashes read from it, and what it was then. See db/models_ops.py."""
        return self._models.store_file_hashes(file_path, hashes, checked)

    def hashes_checked_by_path(self) -> Dict[str, str]:
        """Files whose hashes were read from them. See db/models_ops.py."""
        return self._models.hashes_checked_by_path()

    def never_asked_paths(self) -> List[str]:
        """Files neither identified nor asked about. See db/models_ops.py."""
        return self._models.never_asked_paths()

    def set_checkpoint_types(self, types: Dict[int, str]) -> int:
        """Record Trained/Merge for these models. See db/models_ops.py."""
        return self._models.set_checkpoint_types(types)

    def checkpoint_model_ids(self) -> List[int]:
        """Civitai ids of checkpoints with a local file. See db/models_ops.py."""
        return self._models.checkpoint_model_ids()

    def count_unidentified(self) -> Dict[str, int]:
        """How many local files have no Civitai data. See db/models_ops.py."""
        return self._models.count_unidentified()

    def resolved_hashes(self, hashes: List[str]) -> Dict[str, Dict[str, Any]]:
        """What we already know about these resource hashes."""
        return self._models.resolved_hashes(hashes)

    def remember_hash(self, hash_value: str, version: Optional[Dict[str, Any]]):
        """Record what a resource hash resolved to, or that it resolved to nothing."""
        return self._models.remember_hash(hash_value, version)

    def versions_named_by(self, version_ids: List[int], hashes: List[str]) -> List[Dict[str, Any]]:
        """Local versions an image's resources name, by hash or version id."""
        return self._models.versions_named_by(version_ids, hashes)

    def local_versions_by_key(self, version_ids: List[int], hashes: List[str], usable=None
                              ) -> Tuple[Dict[int, Dict[str, Any]], Dict[str, Dict[str, Any]]]:
        """The local file each resource names: ({version id: row}, {hash: row})."""
        return self._models.local_versions_by_key(version_ids, hashes, usable)

    def hash_index(self) -> Dict[str, Tuple[str, Optional[str]]]:
        """Every stored hash once: {hash: (file path, file type)}. See ModelsOps.hash_index()."""
        return self._models.hash_index()

    def checkpoints_by_stem(self) -> Dict[str, List[str]]:
        """The library's checkpoints by file name, lower case, without the extension."""
        return self._models.checkpoints_by_stem()

    def normalize_version_paths(self) -> int:
        """Store each file's path as a walk finds it. See ModelsOps.normalize_version_paths()."""
        return self._models.normalize_version_paths()

    def files_under_twin_ids(self) -> List[str]:
        """Files recorded under their twin's Civitai id (#375). See ModelsOps.files_under_twin_ids()."""
        return self._models.files_under_twin_ids()

    def looked_up_file_names(self, version_ids) -> Dict[int, Dict[int, str]]:
        """Each version's files as the lookup by hash named them (#375). See ModelsOps.looked_up_file_names()."""
        return self._models.looked_up_file_names(version_ids)

    def files_described(self) -> List[Dict[str, Any]]:
        """Every library file with its model's and version's names, and what the list's Sort box orders by. See ModelsOps.files_described()."""
        return self._models.files_described()

    def library_files(self, model_ids=None, version_ids=None, file_ids=None) -> List[Dict[str, Any]]:
        """The library's files of these models, versions or Civitai files. See ModelsOps.library_files()."""
        return self._models.library_files(model_ids, version_ids, file_ids)

    def files_without_id(self, version_ids) -> List[Dict[str, Any]]:
        """The library's files of these versions that hold no Civitai file id, with their hashes. See ModelsOps.files_without_id()."""
        return self._models.files_without_id(version_ids)

    def local_versions_by_name(self, names: List[str]) -> Dict[str, List[Dict[str, Any]]]:
        """The local files named each of these. See ModelsOps.local_versions_by_name()."""
        return self._models.local_versions_by_name(names)

    def local_embeddings(self) -> List[Dict[str, Any]]:
        """Every file a sync read as an embedding. See ModelsOps.local_embeddings()."""
        return self._models.local_embeddings()

    def local_versions_by_alias(self, aliases: List[str]) -> Dict[str, List[Dict[str, Any]]]:
        """The local files with each of these LoRA aliases. See ModelsOps.local_versions_by_alias()."""
        return self._models.local_versions_by_alias(aliases)

    def hashes_from_local_models(self, hashes: List[str]) -> Dict[str, Dict[str, Any]]:
        """Resolve what we can from our own rows, before asking Civitai."""
        return self._models.hashes_from_local_models(hashes)

    def get_all_version_paths(self) -> List[str]:
        """Get all version file paths in the database."""
        return self._models.get_all_version_paths()

    def get_distinct_values(self, column: str) -> List[str]:
        """Get distinct values for a column."""
        return self._models.get_distinct_values(column)

    def get_stats(self) -> Dict[str, Any]:
        """Get database statistics."""
        return self._models.get_stats()

    # ==================== Image Operations (delegated) ====================

    def store_images(self, version_id: int, page: int, images: List[Dict[str, Any]]):
        """Store a page of images in the cache."""
        self._images.store_images(version_id, page, images)

    def restamp_image_levels(self, progress=None) -> Tuple[int, int, int]:
        """Judge every stored image again. See ImagesOps.restamp_levels()."""
        return self._images.restamp_levels(progress)

    def rate_image(self, image_id: int, level: Optional[int]) -> Optional[int]:
        """Rate a Civitai image, or clear your rating. See ImagesOps.rate()."""
        return self._images.rate(image_id, level)

    def hide_image(self, image_id: int, hidden: bool) -> bool:
        """Hide a Civitai image, or show it again. See ImagesOps.hide()."""
        return self._images.hide(image_id, hidden)

    def image_ratings(self, image_ids, stored: bool = False) -> Dict[int, Tuple[Optional[int], bool]]:
        """What you said of these Civitai images. See ImagesOps.ratings()."""
        return self._images.ratings(image_ids, stored)

    # ==================== Your generations (delegated) ====================

    def generation_library_files(self, paths) -> Dict[str, Dict[str, Any]]:
        """What the library knows of these files, by path. See db/generations_ops.py."""
        return self._generations.library_files(paths)

    def library_spelling(self, paths) -> Dict[str, str]:
        """Each path as the library spells it. See db/generations_ops.py."""
        return self._generations.library_spelling(paths)

    def record_generation(self, generation: Dict[str, Any], images: List[Dict[str, Any]],
                          files: List[List[str]], input_files: Optional[Dict[str, str]] = None) -> int:
        """Store one generation and its images, in one transaction - with the
        files kept of the images its press started from (#34)."""
        return self._generations.record_generation(generation, images, files, input_files)

    def add_generation_images(self, generation_id: int, generation: Dict[str, Any],
                              images: List[Dict[str, Any]], files: List[List[str]], batches: int) -> bool:
        """A queued run's later batch, added to its generation (#168); False when
        the generation is gone. See GenerationsOps.add_images()."""
        return self._generations.add_images(generation_id, generation, images, files, batches)

    def generation_input_files(self, generation_id: int) -> Dict[str, str]:
        """A generation's kept source and layer files (#34), by Forge's input name."""
        return self._generations.input_files(generation_id)

    def generation_sent_from(self, generation_ids) -> Dict[int, Tuple[str, int]]:
        """The image each of these generations was sent from (#108)."""
        return self._generations.sent_from_of(generation_ids)

    def paths_of_generation_images(self, image_ids) -> Dict[int, str]:
        """Where each of these images of yours is, of those still there."""
        return self._generations.paths_of_images(image_ids)

    def civitai_images_shown(self, image_ids) -> set:
        """Which of these Civitai images the Civitai Images tab can show: those
        in the gallery of a version with a file in the library."""
        with self._cursor() as cursor:
            cursor.execute("SELECT DISTINCT g.image_id FROM image_galleries g "
                           "WHERE g.image_id IN (SELECT value FROM json_each(?)) "
                           "AND EXISTS (SELECT 1 FROM files f WHERE f.version_id = g.version_id)",
                           (json.dumps(sorted(image_ids)),))
            return {row[0] for row in cursor.fetchall()}

    def generation_input_files_of(self, generation_ids) -> Dict[int, Dict[str, str]]:
        """The kept source and layer files of each of these generations (#34)."""
        return self._generations.input_files_of(generation_ids)

    def drop_orphan_input_files(self) -> List[str]:
        """Clear deleted generations' kept-file rows; the files left unnamed (#34)."""
        return self._generations.drop_orphan_input_files()

    def get_generation(self, generation_id: int) -> Optional[Dict[str, Any]]:
        """A generation, with its images and the files each used."""
        return self._generations.get_generation(generation_id)

    def generation_checkpoint_image_counts(self, paths) -> Dict[str, int]:
        """Your images made with each file's version, by path. See GenerationsOps.checkpoint_image_counts()."""
        return self._generations.checkpoint_image_counts(paths)

    def generation_gallery_files(self, path: str) -> List[str]:
        """The model files whose generations one gallery shows."""
        return self._generations.gallery_files(path)

    def generation_scope_counts(self, scope, nsfw: Any, hide_promptless: bool) -> Dict[str, Any]:
        """A scope's counts through the switches; see GenerationsOps.scope_counts()."""
        return self._generations.scope_counts(scope, nsfw, hide_promptless)

    def generation_scope_rows(self, scope) -> List[Dict[str, Any]]:
        """A small scope's images, newest first; see GenerationsOps.scope_rows()."""
        return self._generations.scope_rows(scope)

    def generation_scope_generations(self, scope, offset: int, limit: int) -> Tuple[List[int], int]:
        """A part of a scope's generations, and how many; see GenerationsOps.scope_generations()."""
        return self._generations.scope_generations(scope, offset, limit)

    def generation_scope_units(self, scope, unit: str, section: Optional[str], nsfw: Any,
                               offset: int, limit: int) -> List[Dict[str, Any]]:
        """A part of a level of the Generations tab; see GenerationsOps.scope_units()."""
        return self._generations.scope_units(scope, unit, section, nsfw, offset, limit)

    def generation_scope_previews(self, scope, unit: str, section: Optional[str], nsfw: Any,
                                  part, count: int) -> List[Dict[str, Any]]:
        """The first images of each unit of a part; see GenerationsOps.scope_previews()."""
        return self._generations.scope_previews(scope, unit, section, nsfw, part, count)

    def generation_scope_unit_checkpoints(self, scope, unit: str, section: Optional[str], nsfw: Any,
                                          part) -> Dict[Any, Optional[str]]:
        """The checkpoint each unit of a part shares; see GenerationsOps.scope_unit_checkpoints()."""
        return self._generations.scope_unit_checkpoints(scope, unit, section, nsfw, part)

    def generation_scope_unit_loras(self, scope, unit: str, section: Optional[str], nsfw: Any,
                                    part) -> Dict[Any, List[str]]:
        """Every LoRA each unit of a part used; see GenerationsOps.scope_unit_loras()."""
        return self._generations.scope_unit_loras(scope, unit, section, nsfw, part)

    def generation_scope_level(self, scope, unit: str, section: Optional[str], nsfw: Any,
                               single_pass: bool = True):
        """A level to read a part and its tiles from; see GenerationsOps.scope_level()."""
        return self._generations.scope_level(scope, unit, section, nsfw, single_pass)

    def generation_image_counts(self, generation_ids: List[int]) -> Dict[int, int]:
        """How many images each generation holds (#401); see GenerationsOps.image_counts()."""
        return self._generations.image_counts(generation_ids)

    def generation_checkpoint_names(self, generation_ids: List[int]) -> Dict[int, str]:
        """Each generation's checkpoint by name (#401); see GenerationsOps.checkpoint_names()."""
        return self._generations.checkpoint_names(generation_ids)

    def generation_image_loras(self, image_ids: List[int]) -> Dict[int, List[str]]:
        """Each generated image's LoRA files; see GenerationsOps.image_loras()."""
        return self._generations.image_loras(image_ids)

    def prompt_texts(self, prompt_ids) -> Dict[int, str]:
        """These prompts' texts, by id."""
        return self._generations.prompt_texts(prompt_ids)

    def count_generations(self, files: Optional[List[str]]) -> int:
        """How many generations used any of these files - or at all, for None."""
        return self._generations.count_generations(files)

    def get_generations(self, generation_ids: List[int]) -> Dict[int, Dict[str, Any]]:
        """These generations' rows, for their cards."""
        return self._generations.get_generations(generation_ids)

    def get_generation_images(self, image_ids: List[int]) -> Dict[int, Dict[str, Any]]:
        """These generated images' rows, by id."""
        return self._generations.get_generation_images(image_ids)

    def get_generation_image_path(self, image_id: int) -> Optional[str]:
        """Where one generated image was saved."""
        return self._generations.get_image_path(image_id)

    def set_generation_image_levels(self, image_ids: List[int], level: Optional[int]) -> int:
        """Rate these generated images, or clear their rating; see db/generations_ops.py."""
        return self._generations.set_user_levels(image_ids, level)

    def delete_generation_image(self, image_id: int) -> Tuple[List[str], Optional[int]]:
        """Remove one generated image, and its generation with its last; see
        db/generations_ops.py."""
        return self._generations.delete_image(image_id)

    def count_generation_images(self, generation_id: int) -> int:
        """How many image records a generation has, hidden ones too; see db/generations_ops.py."""
        return self._generations.count_images(generation_id)

    def delete_generation(self, generation_id: int) -> List[str]:
        """Remove a generation's rows; returns its images' paths no other record names.
        Files are not touched."""
        return self._generations.delete_generation(generation_id)

    def restamp_generation_levels(self, level) -> Tuple[int, int]:
        """Judge every generated image's prompt again. See GenerationsOps.restamp_levels()."""
        return self._generations.restamp_levels(level)

    def record_generations(self, generations) -> List[int]:
        """Several generations in one transaction; see GenerationsOps.record_generations()."""
        return self._generations.record_generations(generations)

    def held_image_paths(self) -> set:
        """Every path an image of yours is kept at, lower case."""
        return self._generations.held_paths()

    def synced_image_paths(self) -> set:
        """Every path a synced image is kept at, lower case."""
        return self._generations.synced_paths()

    def kept_image_paths(self) -> List[str]:
        """Every path an image is kept at or was removed from, as stored; see
        GenerationsOps.kept_paths()."""
        return self._generations.kept_paths()

    def generation_image_paths(self) -> List[Tuple[int, str, bool]]:
        """Every image's (id, path, synced), oldest first; see GenerationsOps.image_paths()."""
        return self._generations.image_paths()

    def generations_naming_no_image(self) -> List[Tuple[int, str, str, int]]:
        """Those the search for their image reads (#108); see GenerationsOps.naming_no_image()."""
        return self._generations.naming_no_image()

    def generation_images_left_out(self) -> int:
        """How many images the search cannot compare; see GenerationsOps.images_left_out()."""
        return self._generations.images_left_out()

    def any_generation_naming_no_image(self) -> bool:
        """Whether the search has anything to look for, and through; see GenerationsOps.any_naming_no_image()."""
        return self._generations.any_naming_no_image()

    def name_sent_images(self, named) -> List[int]:
        """What the search found; see GenerationsOps.name_sent_images()."""
        return self._generations.name_sent_images(named)

    def civitai_images_with_prompt(self) -> int:
        """How many stored Civitai images have a prompt."""
        with self._cursor() as cursor:
            return cursor.execute("SELECT COUNT(*) FROM images WHERE prompt_id IS NOT NULL").fetchone()[0]

    def civitai_prompts_after(self, prompt_id: int, count: int) -> List[Tuple[int, str, int]]:
        """The next `count` of the Civitai images' prompts, by id: (id, text, how many images
        have it). Their negative prompts, in the same table, are not among them."""
        with self._cursor() as cursor:
            return [tuple(r) for r in cursor.execute(
                "SELECT id, text, (SELECT COUNT(*) FROM images i WHERE i.prompt_id = p.id) AS held "
                "FROM image_prompts p WHERE id > ? AND held > 0 ORDER BY id LIMIT ?", (prompt_id, count)).fetchall()]

    def images_of_prompts(self, prompt_ids) -> Dict[int, List[tuple]]:
        """The Civitai images of each of these prompts: {prompt: [(uploaded, image, seed,
        steps, CFG, width, height)]}, None where an image does not say."""
        found: Dict[int, List[tuple]] = {}
        ids = list(prompt_ids)
        with self._cursor() as cursor:
            for start in range(0, len(ids), 500):
                part = ids[start:start + 500]
                cursor.execute("SELECT i.prompt_id, i.created_at, i.id, s.seed, s.steps, s.cfg, COALESCE(s.width, i.width), "
                               "COALESCE(s.height, i.height) FROM images i LEFT JOIN image_params s ON s.image_id = i.id "
                               f"WHERE i.prompt_id IN ({', '.join('?' * len(part))})", part)
                for prompt_id, *image in cursor.fetchall():
                    found.setdefault(prompt_id, []).append(tuple(image))
        return found

    def settings_of_generations(self, generation_ids) -> Dict[int, tuple]:
        """Each one's (steps, CFG, width, height)."""
        return {generation: next(iter(several)) for generation, several in self._sets_of(
            "SELECT generation_id, steps, cfg, width, height FROM generation_params WHERE generation_id IN ({ids})", generation_ids).items()}

    def negatives_of_generations(self, generation_ids) -> Dict[int, str]:
        """The negative prompt of each that has one."""
        return {generation: next(iter(several)) for generation, several in self._sets_of(
            "SELECT g.id, p.text FROM generations g JOIN generation_prompts p ON p.id = g.negative_id WHERE g.id IN ({ids})", generation_ids).items()}

    def negatives_of_images(self, image_ids) -> Dict[int, str]:
        """The negative prompt of each Civitai image that has one."""
        return {image: next(iter(several)) for image, several in self._sets_of(
            "SELECT i.id, p.text FROM images i JOIN image_prompts p ON p.id = i.negative_id WHERE i.id IN ({ids})", image_ids).items()}

    def generations_naming_civitai_images(self) -> List[Tuple[str, str, int]]:
        """Those that name one already; see GenerationsOps.naming_civitai_images()."""
        return self._generations.naming_civitai_images()

    def _sets_of(self, sql: str, ids) -> Dict[int, set]:
        """{id: the values read for it}, of a statement whose `{ids}` are these."""
        found: Dict[int, set] = {}
        ids = list(ids)
        with self._cursor() as cursor:
            for start in range(0, len(ids), 400):
                part = ids[start:start + 400]
                cursor.execute(sql.format(ids=", ".join("?" * len(part))), part * sql.count("{ids}"))
                for row in cursor.fetchall():
                    found.setdefault(row[0], set()).add(row[1] if len(row) == 2 else tuple(row)[1:])
        return found

    def seeds_of_generations(self, generation_ids) -> Dict[int, set]:
        """The seeds of each one's images. 0 is none: sites write it for a seed they do not say."""
        return self._sets_of("SELECT generation_id, seed FROM generation_images WHERE generation_id IN ({ids}) AND seed > 0", generation_ids)

    def checkpoints_of_generations(self, generation_ids) -> Dict[int, set]:
        """Each one's checkpoint, {(version, model)}: by its file in the library, or by the hash it recorded."""
        found = self._sets_of("""
            SELECT r.generation_id, f.version_id, v.model_id FROM generation_resources r
            JOIN files f ON f.file_path = r.file_path JOIN versions v ON v.id = f.version_id
            WHERE r.role = 'checkpoint' AND r.generation_id IN ({ids})""", generation_ids)
        hashes = self._sets_of("SELECT generation_id, LOWER(checkpoint_hash) FROM generation_details "
                               "WHERE checkpoint_hash IS NOT NULL AND generation_id IN ({ids})", generation_ids)
        known = self.resolved_hashes(sorted({h for held in hashes.values() for h in held}))
        for generation, held in hashes.items():
            for said in (known[h] for h in held if h in known):
                if said["version_id"]:
                    found.setdefault(generation, set()).add((said["version_id"], said["model_id"]))
        return found

    def checkpoints_of_images(self, image_ids) -> Dict[int, set]:
        """Each Civitai image's checkpoints, {(version, model)}: those it names, and those whose gallery shows it."""
        return self._sets_of("""
            SELECT image_id, version_id, model_id FROM image_resources
            WHERE role = 'checkpoint' AND version_id IS NOT NULL AND image_id IN ({ids})
            UNION SELECT g.image_id, g.version_id, v.model_id FROM image_galleries g
            JOIN versions v ON v.id = g.version_id JOIN models m ON m.id = v.model_id
            WHERE m.type = 'Checkpoint' AND g.image_id IN ({ids})""", image_ids)

    def drop_synced_copies(self, copies) -> List[str]:
        """Remove synced copies of images kept by another path (#348); see
        GenerationsOps.drop_synced_copies()."""
        return self._generations.drop_synced_copies(copies)

    def replace_synced_generations(self, generations) -> List[int]:
        """A Force sync's write; see GenerationsOps.replace_synced()."""
        return self._generations.replace_synced(generations)

    def image_source_id(self, folder: str) -> int:
        """The number a synced folder is known by; see GenerationsOps.source_id()."""
        return self._generations.source_id(folder)

    def has_synced_without_prompt(self) -> bool:
        """Whether a synced image has no prompt; see GenerationsOps.has_synced_without_prompt()."""
        return self._generations.has_synced_without_prompt()

    def has_read_before_workflow(self) -> bool:
        """Whether a synced image's prompts were read before its workflow could be;
        see GenerationsOps.has_read_before_workflow()."""
        return self._generations.has_read_before_workflow()

    def synced_counts(self) -> Dict[str, int]:
        """How many generations each synced folder brought; see GenerationsOps.synced_counts()."""
        return self._generations.synced_counts()

    def delete_synced_from(self, folder: str) -> Tuple[int, List[str]]:
        """Remove every generation a folder's syncs brought; see GenerationsOps.delete_synced_from()."""
        return self._generations.delete_synced_from(folder)

    def thumbnail_rows(self, paths) -> Dict[str, Dict[str, Any]]:
        """These images' thumbnail rows (#5); see GenerationsOps.thumbnail_rows()."""
        return self._generations.thumbnail_rows(paths)

    def thumbnail_candidates(self) -> list:
        """Every image path, with its thumbnail's row; see GenerationsOps.thumbnail_candidates()."""
        return self._generations.thumbnail_candidates()

    def record_thumbnails(self, entries) -> None:
        """Keep thumbnails as made; see GenerationsOps.record_thumbnails()."""
        self._generations.record_thumbnails(entries)

    def forget_thumbnails(self, paths) -> List[str]:
        """Remove these images' thumbnail rows; see GenerationsOps.forget_thumbnails()."""
        return self._generations.forget_thumbnails(paths)

    def removed_images(self) -> Dict[str, Tuple[Optional[int], Optional[int]]]:
        """The removed list; see GenerationsOps.removed_images()."""
        return self._generations.removed_images()

    def remember_removed_images(self, entries) -> None:
        """Put files on the removed list; see GenerationsOps.remember_removed()."""
        self._generations.remember_removed(entries)

    def forget_removed_images(self, paths) -> None:
        """Take files off the removed list."""
        self._generations.forget_removed(paths)

    def unheld_checkpoint(self, generation_id: int) -> Optional[str]:
        """The checkpoint a generation names by name alone; see GenerationsOps.unheld_checkpoint()."""
        return self._generations.unheld_checkpoint(generation_id)

    def replace_imported_images(self, paths) -> int:
        """Remove a sync's rows for these files; see GenerationsOps.replace_imported()."""
        return self._generations.replace_imported(paths)

    # ==================== The download queue (delegated) ====================

    def kept_downloads(self, install: str) -> List[Dict[str, Any]]:
        """This install's downloads kept across a restart, in order. See db/downloads_ops.py."""
        return self._downloads.kept(install)

    def keep_downloads(self, install: str, rows: List[Dict[str, Any]]) -> None:
        """Replace this install's kept downloads with these. See db/downloads_ops.py."""
        self._downloads.keep(install, rows)

    # ==================== The generation queue (delegated) ====================

    def add_task(self, task: Dict[str, Any]) -> int:
        """Queue a task; returns its id. See db/tasks_ops.py."""
        return self._tasks.add_task(task)

    def get_task(self, task_id: int) -> Optional[Dict[str, Any]]:
        """A task, with the generations its run made and the id of its copy."""
        return self._tasks.get_task(task_id)

    def next_pending_task(self, install: str) -> Optional[Dict[str, Any]]:
        """This install's oldest pending task."""
        return self._tasks.next_pending(install)

    def start_task(self, task_id: int) -> bool:
        """Mark a pending task running; False if it was not pending."""
        return self._tasks.start_task(task_id)

    def pause_task(self, task_id: int, first_seed: Optional[int] = None) -> bool:
        """A running task paused between two batches (#168). See TasksOps.pause_task()."""
        return self._tasks.pause_task(task_id, first_seed)

    def resume_task(self, task_id: int) -> bool:
        """A paused task carried on (#168). See TasksOps.resume_task()."""
        return self._tasks.resume_task(task_id)

    def repoint_task_modules(self, old: str, new: str, install: str) -> int:
        """This install's waiting and paused tasks' module paths naming a moved file, pointed at its new path (#470)."""
        return self._tasks.repoint_modules(old, new, install)

    def paused_tasks(self, install: str) -> List[int]:
        """This install's paused tasks, oldest first (#168)."""
        return self._tasks.paused_tasks(install)

    def finish_task(self, task_id: int, status: str, error: Optional[str] = None,
                    first_seed: Optional[int] = None) -> None:
        """Record how a task ended. See TasksOps.finish_task()."""
        self._tasks.finish_task(task_id, status, error, first_seed)

    def finish_checkpoint(self, task_id: int, place: int, status: str, error: Optional[str] = None) -> None:
        """Record how one checkpoint's run of a task ended (#400). See TasksOps.finish_checkpoint()."""
        self._tasks.finish_checkpoint(task_id, place, status, error)

    def cancel_task(self, install: str, task_id: int) -> bool:
        """Take a pending task out of the queue (#177). See TasksOps.cancel()."""
        return self._tasks.cancel(install, task_id)

    def keep_drawn_seeds(self, task_id: int, seed: Optional[int], subseed: Optional[int]) -> None:
        """A task of several checkpoints' drawn seeds on its runs not begun (#168). See TasksOps."""
        self._tasks.keep_drawn_seeds(task_id, seed, subseed)

    def drawn_seeds(self, task_id: int) -> Optional[Tuple[Optional[int], Optional[int]]]:
        """The seeds a task of several checkpoints drew as it first started (#168). See TasksOps."""
        return self._tasks.drawn_seeds(task_id)

    def stop_queue_tasks(self, task_ids: List[int]) -> int:
        """These paused tasks ended Stopped (#168). See TasksOps.stop_tasks()."""
        return self._tasks.stop_tasks(task_ids)

    def recover_tasks(self, install: str, keep_places: bool) -> Tuple[int, int]:
        """At startup, the tasks a restart left running or paused (#155, #168). See TasksOps.recover()."""
        return self._tasks.recover(install, keep_places)

    def link_task_generation(self, task_id: int, generation_id: int) -> None:
        """Note that a generation was made by this task's run."""
        self._tasks.link_generation(task_id, generation_id)

    def list_tasks(self, install: str, which: str, offset: int = 0, limit: Optional[int] = None,
                   first: Optional[List[int]] = None, hidden: bool = False) -> Tuple[List[Dict[str, Any]], int]:
        """A page of this install's Active or History list, and the list's size. See TasksOps.list_tasks()."""
        return self._tasks.list_tasks(install, which, offset, limit, first, hidden)

    def count_tasks(self, install: str) -> Dict[str, int]:
        """How many of this install's shown tasks have each status."""
        return self._tasks.count_tasks(install)

    def hide_task_history(self, install: str) -> int:
        """Hide this install's History; nothing is deleted (#164)."""
        return self._tasks.hide_history(install)

    def unhide_task(self, install: str, task_id: int) -> bool:
        """Show a hidden task in History again (#178). See TasksOps.unhide()."""
        return self._tasks.unhide(install, task_id)

    def task_images(self, task_ids: List[int]) -> Dict[int, List[Dict[str, Any]]]:
        """The images each task's run made, briefly. See TasksOps.images_of()."""
        return self._tasks.images_of(task_ids)

    def generation_several_runs(self) -> bool:
        """Whether a task of several checkpoints made several generations (#401). See TasksOps.several_runs()."""
        return self._tasks.several_runs()

    def task_checkpoint_counts(self, task_ids: List[int]) -> Dict[int, int]:
        """How many checkpoints each task holds (#401)."""
        return self._tasks.checkpoint_counts(task_ids)

    def keep_task_place(self, task_id: int, place: int, done: int, seed: Optional[int],
                        subseed: Optional[int], generation_id: Optional[int] = None,
                        first_seed: Optional[int] = None) -> None:
        """Where a task's run stands, with its first seed (#168). See TasksOps.keep_place()."""
        self._tasks.keep_place(task_id, place, done, seed, subseed, generation_id, first_seed)

    def task_place(self, task_id: int) -> Optional[Dict[str, Any]]:
        """The place of a task's first unfinished run that has one (#168). See TasksOps.place_of()."""
        return self._tasks.place_of(task_id)

    def clear_task_place(self, task_id: int, place: int) -> None:
        """Forget a run's place (#168)."""
        self._tasks.clear_place(task_id, place)

    def set_run_next(self, install: str, task_ids: List[int]) -> None:
        """Run next's order, kept whole (#168, #169). See TasksOps.set_run_next()."""
        self._tasks.set_run_next(install, task_ids)

    def run_next_order(self, install: str) -> List[int]:
        """Run next's order as kept: this install's pending tasks it names, first first."""
        return self._tasks.run_next_order(install)

    def save_queue_state(self, install: str, state: str, only: bool = False,
                         alone: Optional[List[int]] = None) -> None:
        """This install's queue as it stands (#168). See TasksOps.save_queue_state()."""
        self._tasks.save_queue_state(install, state, only, alone)

    def stop_queue(self, install: str, only: bool = False, alone: Optional[List[int]] = None,
                   task_ids: Optional[List[int]] = None) -> int:
        """The queue kept stopped and the paused tasks it held ended, in one transaction (#168)."""
        return self._tasks.stop_queue(install, only, alone, task_ids)

    def queue_state(self, install: str) -> Optional[Dict[str, Any]]:
        """This install's queue as last kept, or None (#168)."""
        return self._tasks.queue_state(install)

    def task_files_in_use(self, paths: List[str]) -> List[str]:
        """Which of these files a task's inputs still name (#161)."""
        return self._tasks.files_in_use(paths)

    def delete_task(self, task_id: int, with_data: bool) -> Tuple[Optional[Dict[str, Any]], List[str]]:
        """
        Delete a task, and with its data the generations its run made, in
        one transaction (#162). A running task is not deleted.

        Returns:
            (the task as it was, or None if none was deleted; the paths of
            its generations' images that no other record names). No file is
            touched here: the caller deletes the images when asked to, and
            the task's own queue-inputs files.
        """
        with self._cursor() as cursor:
            made = self._tasks.generations_of(cursor, task_id)
            task = self._tasks.remove(cursor, task_id)
            if task is None:
                return None, []
            paths: List[str] = []
            if with_data:
                freed: set = set()
                for generation_id in made:
                    paths += self._generations.remove(cursor, generation_id, freed)
                self._generations.drop_unused_prompts(cursor, freed)
            return task, paths

    def get_images(
        self,
        version_id: int,
        page: Optional[int] = None,
        max_nsfw_level: Optional[int] = None
    ) -> List[Dict[str, Any]]:
        """Get cached images for a version, optionally filtered by NSFW level."""
        return self._images.get_images(version_id, page, max_nsfw_level)

    def get_all_images_for_version(
        self,
        version_id: int,
        max_nsfw_level: Optional[int] = None,
        require_prompt: bool = False
    ) -> List[Dict[str, Any]]:
        """Get all cached images for a version, optionally filtered."""
        return self._images.get_all_images_for_version(
            version_id, max_nsfw_level, require_prompt)

    def get_image_page(
        self,
        version_id: int,
        offset: int,
        limit: int,
        max_nsfw_level: Optional[int] = None,
        require_prompt: bool = False
    ) -> List[Dict[str, Any]]:
        """One page of a version's gallery. See db/images_ops.py."""
        return self._images.get_image_page(
            version_id, offset, limit, max_nsfw_level, require_prompt)

    def get_image_counts(
        self,
        version_id: int,
        max_nsfw_level: Optional[int] = None,
        require_prompt: bool = False,
        min_nsfw_level: Optional[int] = None
    ) -> Dict[str, int]:
        """Get total and filtered image counts for a version."""
        return self._images.get_image_counts(version_id, max_nsfw_level, require_prompt, min_nsfw_level)

    def checkpoint_image_settings(self, version_id: int) -> List[Dict[str, Any]]:
        """The stored Civitai images' settings of a checkpoint version, grouped. See db/images_ops.py."""
        return self._images.checkpoint_image_settings(version_id)

    def checkpoint_generation_settings(self, paths) -> List[Dict[str, Any]]:
        """Your generations' settings with these checkpoint files, grouped. See db/generations_ops.py."""
        return self._generations.checkpoint_generation_settings(paths)

    def image_sampler_counts(self) -> List[tuple]:
        """The samplers and schedule types the stored Civitai images give, counted. See db/images_ops.py."""
        return self._images.image_sampler_counts()

    def image_samplers(self) -> List[str]:
        """Every sampler the stored Civitai images name, as written (#509). See db/images_ops.py."""
        return self._images.image_names("sampler")

    def image_schedule_types(self) -> List[str]:
        """Every schedule type, in either of the fields that give one."""
        return self._images.image_names("schedule_type", "scheduler")

    def generation_sampler_counts(self) -> List[tuple]:
        """The same of your generations. See db/generations_ops.py."""
        return self._generations.generation_sampler_counts()

    def stored_records(self, image_ids) -> List[Dict[str, Any]]:
        """The stored records of these images, whatever galleries show them. See db/images_ops.py."""
        return self._images.stored_records(image_ids)

    def filled_records(self, image_ids) -> List[Dict[str, Any]]:
        """Their records, filled from their ComfyUI graphs for showing and sending (#232). See db/images_ops.py."""
        return self._images.filled_records(image_ids)

    def graph_record_ids(self) -> List[int]:
        """The images whose records may hold a ComfyUI graph (#232). See db/images_ops.py."""
        return self._images.graph_record_ids()

    def fill_stored(self, image_ids) -> Dict[str, int]:
        """These images' rows made from their filled data, for the Fill notice (#232). See db/images_ops.py."""
        return self._images.fill_stored(image_ids)

    def clear_unsafe_covers(self) -> int:
        """Versions' safe covers now above PG-13 cleared. See db/images_ops.py."""
        return self._images.clear_unsafe_covers()

    def get_image_ids(self, version_id: int) -> Set[int]:
        """The ids of the images stored for a version."""
        return self._images.get_image_ids(version_id)

    def get_cached_page_count(self, version_id: int) -> int:
        """Get how many pages have been cached for a version."""
        return self._images.get_cached_page_count(version_id)

    def replace_first_page(self, version_id: int, images: List[Dict[str, Any]],
                           next_cursor: Optional[str]):
        """
        Replace a version's stored gallery with a fresh first page, and record
        where Civitai's next one starts - in one transaction. Three steps, each
        committed on its own, left a model with no images when storing failed
        after the clear.
        """
        with self._cursor() as cursor:
            held = self._images.clear_version_in(cursor, version_id)
            self._images.insert_images(cursor, version_id, 1, images)
            # An image the fresh page no longer has goes once no gallery shows it.
            forget_unshown(cursor, held)
            self._set_images_state(cursor, version_id, next_cursor, True)

    def clear_version_images(self, version_id: int):
        """Clear all cached images for a version."""
        self._images.clear_version(version_id)

    def update_version_images_state(
        self,
        version_id: int,
        next_cursor: Optional[str],
        update_sync_date: bool = True
    ):
        """
        Update image sync state for a version.

        Args:
            version_id: Civitai version ID.
            next_cursor: Next cursor for pagination (None if all loaded).
            update_sync_date: Whether to update images_sync_last_date.
        """
        with self._cursor() as cursor:
            self._set_images_state(cursor, version_id, next_cursor, update_sync_date)

    def _set_images_state(self, cursor, version_id: int, next_cursor: Optional[str], dated: bool):
        """
        Where a version's gallery stops, on the version's own row. A sync
        stores a file's gallery before it writes the file as the version's,
        and the version may have no row yet: it is made here, for the upsert
        that follows to fill (#133). Kept on the file's row, the cursor missed
        a file not yet identified, and its copy of the version kept none.
        """
        cursor.execute("INSERT INTO versions (id) VALUES (?) ON CONFLICT(id) DO NOTHING",
                       (version_id,))
        if dated:
            cursor.execute("UPDATE versions SET next_images_cursor = ?, "
                           "images_sync_last_date = CURRENT_TIMESTAMP WHERE id = ?",
                           (next_cursor, version_id))
        else:
            cursor.execute("UPDATE versions SET next_images_cursor = ? WHERE id = ?",
                           (next_cursor, version_id))

    def get_version_by_id(self, version_id: int) -> Optional[Dict[str, Any]]:
        """Get a version record by its Civitai version ID."""
        return self._models.get_version_by_id(version_id)

    # ==================== Combined Operations ====================

    def close(self):
        """Close the database connection."""
        if hasattr(self._local, 'connection') and self._local.connection:
            self._local.connection.close()
            self._local.connection = None


# Global database instance
_db_instance: Optional[ModelsDatabase] = None
_db_lock = threading.Lock()

# up out of db/, then out of model_manager/, to the extension root
_EXTENSION_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _custom_path() -> Optional[str]:
    """The database file the settings name, if they name one."""
    return str(setting('model_manager_database_path') or '').strip() or None


def database_path() -> str:
    """The database file this WebUI opens: the settings' one, else models.db in the extension's folder."""
    return _custom_path() or os.path.join(_EXTENSION_DIR, ModelsDatabase.DB_NAME)


# A migration this start runs (#285): {"from", "to", "progress", "error"}
# while it runs, or with its error once it failed; None before and after. The
# page's notice over the tabs reads it, through ui-options and its own route.
_migration: Optional[Dict[str, Any]] = None
_migration_lock = threading.Lock()


def _migration_said(version: int, progress: str, error: Optional[str] = None) -> None:
    global _migration
    with _migration_lock:
        _migration = {"from": version, "to": SCHEMA_VERSION, "progress": progress, "error": error}


def _migration_failed(error: str, case: Optional[str] = None,
                      newer: Optional[Dict[str, Any]] = None) -> None:
    """
    The migration failed. A case the page words itself (#428) is named:
    "waited" - the other WebUI was still at it - "lock_file", "newer".
    """
    global _migration
    with _migration_lock:
        if _migration is not None:
            _migration = dict(_migration, error=error)
            if case:
                _migration.update(case=case, newer=newer)


def _migration_ended() -> None:
    global _migration
    with _migration_lock:
        if _migration is not None and not _migration.get("error"):
            _migration = None


class MigrationStopped(RuntimeError):
    """A migration that did not run, and why, in a case the page words itself (#428)."""

    def __init__(self, message: str, case: str):
        super().__init__(message)
        self.case = case
        self.newer: Optional[Dict[str, Any]] = None


# Beside the database, while one WebUI migrates it (#428).
LOCK_SUFFIX = ".migrating"
WAITING = "Waiting for the other WebUI sharing this database to finish updating it."


def _version_in(cursor) -> int:
    cursor.execute("SELECT value FROM schema_info WHERE key = 'version'")
    row = cursor.fetchone()
    return int(row[0]) if row else 0


def _waited(seconds: float) -> str:
    if seconds == 3600:
        return "an hour"
    return f"{round(seconds / 60)} minutes" if seconds >= 120 else f"{seconds:g} s"


# How often the waiter opens the lock file again because the other WebUI
# removed it or made it anew as it let go, before it gives up (#428).
REOPENS = 10


def _file_named(path: str) -> Optional[Tuple[int, int]]:
    """Which file a path names now - its device and number - or None when it names none."""
    try:
        found = os.stat(path)
    except OSError:
        return None
    return (found.st_dev, found.st_ino)


def _busy(error: sqlite3.Error) -> bool:
    return "database is locked" in str(error)


def _take(lock: sqlite3.Connection, deadline: Optional[float]) -> Optional[sqlite3.Error]:
    """
    The lock file's lock, waited for until `deadline` (None: not at all), and
    a write inside it: a read-only file opens, and its lock would exclude
    nothing. The error, or None once it is held.
    """
    try:
        if deadline is not None:
            lock.execute(f"PRAGMA busy_timeout = {max(0, int((deadline - time.monotonic()) * 1000))}")
        lock.execute("BEGIN EXCLUSIVE")
        lock.execute("PRAGMA user_version = 1")
    except sqlite3.Error as error:
        return error
    return None


@contextmanager
def _migrating_alone(db_path: str, version: int):
    """
    Hold the lock file beside the database for a migration, alone (#428): a
    small SQLite file of its own, held by `BEGIN EXCLUSIVE`, which the
    operating system lets go of when the process ends, however it ends.
    Another WebUI holding it is waited for, an hour at most, the page told
    so. A file that cannot be used - other data, a folder, read-only, held by
    another program - stops the migration with its name, and is left as it
    is: the user decides what goes. Released, it is removed. Windows refuses
    that while the other WebUI holds it open, and that one removes it at its
    own release; Linux removes it, and the waiter's lock is then on a file
    the path no longer names - so a waiter whose path names another file, or
    none, opens it again.
    """
    lock_path = db_path + LOCK_SUFFIX

    def unusable(error) -> MigrationStopped:
        return MigrationStopped(
            f"[ModelManager] The file {lock_path}, which keeps two WebUIs sharing the database "
            f"from updating it at once, cannot be used: {error}. If another program has it open, restart "
            "the WebUI once it lets go of it; otherwise delete the file, then restart the WebUI.",
            "lock_file")

    deadline = None                       # once another WebUI is found holding it
    for _ in range(REOPENS + 1):
        try:
            lock = sqlite3.connect(lock_path, timeout=0, isolation_level=None)
        except sqlite3.Error as error:
            raise unusable(error) from error
        opened = _file_named(lock_path)
        failed = _take(lock, deadline)
        if failed is not None and deadline is None and _busy(failed):
            if version:
                _migration_said(version, WAITING)
            say(f"{WAITING[:-1]}: {db_path}")
            deadline = time.monotonic() + COMPACT_WAIT_SECONDS
            failed = _take(lock, deadline)
        if _file_named(lock_path) != opened:
            lock.close()                  # removed or made anew as the other let go: open it again
            continue
        if failed is None:
            break
        lock.close()
        if _busy(failed):
            raise MigrationStopped(
                f"[ModelManager] The other WebUI sharing the database {db_path} is still updating it, "
                f"after {_waited(COMPACT_WAIT_SECONDS)} of waiting. Restart this WebUI once it is done.",
                "waited") from failed
        raise unusable(failed) from failed
    else:
        raise unusable(f"it was removed or made anew each of the {REOPENS + 1} times this WebUI opened it")
    try:
        yield
    finally:
        try:
            lock.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        lock.close()
        try:
            os.remove(lock_path)
        except OSError:
            pass                     # held by the other WebUI, which removes it


def migration_state() -> Optional[Dict[str, Any]]:
    """
    The database's migration at this start (#285): {"from", "to", "progress",
    "error"} - running, or failed with its error - or None. Before it starts,
    a database at an older schema reads as one about to run. Read without
    opening the database through ModelsDatabase, which waits for it.
    """
    with _migration_lock:
        if _migration is not None:
            return dict(_migration)
    behind = database_behind()
    if behind:
        return {"from": behind["schema"], "to": SCHEMA_VERSION, "progress": "", "error": None}
    return None


# Windows' long-path prefix for a share, as `_read_only_address` matches it.
_LONG_UNC = "\\\\?\\UNC\\"


def _read_only_address(path: str) -> str:
    """
    The `file:` address SQLite opens a database by, read-only (#431). mode=ro
    because a plain path, even with `query_only`, copies a `-wal` a writer
    left behind into the file: a newer database must not be written (#136).

    `Path.as_uri()` of `\\\\server\\share\\x` gives `file://server/share/x`,
    and SQLite takes an address's host for a host of its own: "invalid uri
    authority", or through `\\\\localhost\\...` a path that is not there.
    The share goes in the path instead, `file:////server/share/x`. The
    long-path prefix would land in the host the same way: `\\\\?\\UNC\\`, in any
    case, is read as `\\\\`, and `\\\\?\\` before a drive letter comes off. Any
    other `\\\\?\\` path - a volume's name - is left whole, which Neo's Python
    reads and the original Forge's cannot make an address of. `abspath`, not
    `resolve`: a mapped drive keeps its letter, and under Python 3.10
    `resolve` raised on a share that is away.
    """
    if path[:len(_LONG_UNC)].upper() == _LONG_UNC:
        path = "\\\\" + path[len(_LONG_UNC):]
    elif path.startswith("\\\\?\\") and path[5:6] == ":":
        path = path[len("\\\\?\\"):]
    path = os.path.abspath(path)
    address = Path(path).as_uri()
    if path.startswith("\\\\"):
        address = "file:////" + address[len("file://"):]
    return address + "?mode=ro"


def _stored_schema(path: str) -> Optional[int]:
    """The schema a database file says it is at, read with mode=ro; None where it cannot be read."""
    if not os.path.isfile(path):
        return None
    try:
        conn = sqlite3.connect(_read_only_address(path), uri=True)
        try:
            row = conn.execute("SELECT value FROM schema_info WHERE key = 'version'").fetchone()
        finally:
            conn.close()
        return int(row[0]) if row else 0
    except (sqlite3.Error, ValueError, OSError):
        return None


def database_behind() -> Optional[Dict[str, Any]]:
    """
    Whether the database this WebUI opens is at an older schema than this copy
    knows, so its first open migrates it: {"schema", "known", "path"}, or None
    - for one at this schema, one not made yet, or one it cannot read.
    """
    path = database_path()
    schema = _stored_schema(path)
    if not schema or schema >= SCHEMA_VERSION:
        return None
    return {"schema": schema, "known": SCHEMA_VERSION, "path": path}


def database_state() -> Optional[Dict[str, Any]]:
    """
    Whether the database this WebUI opens is at a schema newer than this copy
    knows (#136): {"schema", "known", "path"}, or None - for one it knows,
    one not made yet, or one it cannot read. Read with mode=ro, never through
    ModelsDatabase: opening it there sets its journal mode, which writes the
    file, before _init_db refuses it - and a migration is the last thing this
    copy should run on a newer shape. For the page, before any tab asks it,
    and for startup, which then leaves it alone.
    """
    path = database_path()
    schema = _stored_schema(path)
    if schema is None or schema <= SCHEMA_VERSION:
        return None
    return {"schema": schema, "known": SCHEMA_VERSION, "path": path}


def get_models_db() -> ModelsDatabase:
    """Get the global models database instance."""
    global _db_instance

    if _db_instance is None:
        with _db_lock:
            # A migration that failed is not run again by every request, each
            # with a backup of its own: the start's failure is said again (#285).
            kept = migration_state() or {}
            failed = kept.get("error")
            if _db_instance is None and failed and kept.get("case"):
                # Said again as what it was (#428): a migration that never ran.
                stopped = MigrationStopped(failed, kept["case"])
                stopped.newer = kept.get("newer")
                raise stopped
            if _db_instance is None and failed:
                raise RuntimeError(failed)
            if _db_instance is None:
                # Refused before it is opened (#136): opening it would set its
                # journal mode, writing the file, before _init_db refuses it.
                newer = database_state()
                if newer:
                    raise RuntimeError(
                        f"[ModelManager] The database {newer['path']} is at schema v{newer['schema']}, "
                        f"newer than this copy of the extension knows (v{newer['known']}). "
                        "Update this copy - another WebUI sharing the database has been updated.")
                custom_db_path = _custom_path()
                if custom_db_path:
                    say(f"Using custom database path: {custom_db_path}")

                _db_instance = ModelsDatabase(_EXTENSION_DIR, custom_db_path)
                # The rules judge by this database's switch (#232): handed
                # here, not by every instance - a second one made in the same
                # process would take its place.
                set_switch_reader(_db_instance._read_comfy_switch)

    return _db_instance
