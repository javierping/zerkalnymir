"""Local terminal only. Access is controlled by OS permissions."""
import argparse
import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path
import sys
import time

from config import load, private
from storage import connection, initialize, purge


def copy_db(source, target):
    target = private(target)
    target.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    if os.name != "nt" and target.parent.stat().st_mode & 0o077:
        raise PermissionError("Use a private directory")
    with connection(source) as src:
        if src.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Invalid source database")
        os.close(os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
        with closing(sqlite3.connect(target)) as dst:
            src.backup(dst)
            if dst.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("Invalid backup")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["recent", "show", "backup", "restore", "purge", "retry"])
    parser.add_argument("argument", nargs="?")
    args = parser.parse_args()
    cfg = load()
    if args.command in {"backup", "restore", "show", "retry"} and not args.argument:
        parser.error("Provide a file path or application number")
    if args.command == "restore":
        copy_db(private(Path(args.argument)), cfg.db)
        initialize(cfg)
        return
    if not cfg.db.is_file():
        parser.error("Service database not found")
    initialize(cfg)
    if args.command == "backup":
        copy_db(cfg.db, Path(args.argument))
    elif args.command == "purge":
        print("Удалено", purge(cfg))
    elif args.command == "recent":
        with connection(cfg.db) as db:
            for row in db.execute("""SELECT id, datetime(created_at,'unixepoch') as utc, o.status,
                                  attempts, last_error FROM applications a JOIN outbox o
                                  ON a.id=o.application_id ORDER BY created_at DESC LIMIT 50"""):
                print(dict(row))
    elif args.command == "show":
        if not sys.stdout.isatty():
            parser.error("Use an authorized local terminal")
        with connection(cfg.db) as db:
            row = db.execute("""SELECT id, name, age, phone, message, consent_version FROM applications
                              WHERE id=?""", (args.argument,)).fetchone()
            print(json.dumps(dict(row), ensure_ascii=False) if row else "Не найдено")
    elif args.command == "retry":
        with connection(cfg.db, write=True) as db:
            db.execute("UPDATE outbox SET next_retry_at=? WHERE application_id=? AND status='retry'",
                       (int(time.time()), args.argument))


if __name__ == "__main__":
    main()
