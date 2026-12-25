from contextlib import contextmanager, closing
import os
import sqlite3
import time
from uuid import uuid4

from config import private


class Conflict(Exception):
    pass


@contextmanager
def connection(path, *, create=False, write=False):
    path = private(path)
    if create:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not path.exists():
            os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    if os.name != "nt" and (path.parent.stat().st_mode & 0o077 or path.stat().st_mode & 0o077):
        raise PermissionError("Private folder and file required")
    with closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True, timeout=3)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA secure_delete=ON")
        with db:
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db


def initialize(cfg):
    with connection(cfg.db, create=True, write=True) as db:
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            db.execute("""CREATE TABLE applications (
              id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
              name TEXT NOT NULL, age INTEGER NOT NULL, phone TEXT NOT NULL, message TEXT NOT NULL,
              consent_version TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'accepted')""")
            db.execute("""CREATE TABLE outbox (
              application_id TEXT PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
              status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
              next_retry_at INTEGER NOT NULL DEFAULT 0, last_error TEXT)""")
            db.execute("CREATE INDEX due ON outbox(status,next_retry_at)")
            db.execute("CREATE TABLE environment (test INTEGER NOT NULL)")
            db.execute("INSERT INTO environment VALUES (?)", (cfg.test,))
            db.execute("PRAGMA user_version=1")
        elif version != 1:
            raise ValueError("Unsupported database version")
        if db.execute("SELECT test FROM environment").fetchone()[0] != cfg.test:
            raise ValueError("Separate production and test databases required")


def save(path, key, values):
    with connection(path, write=True) as db:
        row = db.execute("""SELECT id, o.status, name, age, phone, message, consent_version
                          FROM applications a JOIN outbox o ON a.id=o.application_id
                          WHERE request_key=?""", (key,)).fetchone()
        if row:
            if tuple(row)[2:] != values:
                raise Conflict
            return row[0], row[1], 200
        number = "ZM-" + uuid4().hex[:18].upper()
        db.execute("""INSERT INTO applications
                   (id,request_key,created_at,name,age,phone,message,consent_version)
                   VALUES (?,?,?,?,?,?,?,?)""", (number, key, int(time.time()), *values))
        db.execute("INSERT INTO outbox(application_id) VALUES (?)", (number,))
        return number, "pending", 201


def healthy(path):
    with connection(path) as db:
        db.execute("SELECT id FROM applications JOIN outbox ON id=application_id LIMIT 1").fetchone()


def purge(cfg):
    if cfg.retention < 1:
        raise ValueError("Retention period not approved")
    with connection(cfg.db, write=True) as db:
        cutoff = int(time.time()) - cfg.retention * 86400
        return db.execute("DELETE FROM applications WHERE created_at < ?", (cutoff,)).rowcount
