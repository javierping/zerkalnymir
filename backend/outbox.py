"""One worker per service. Recover interrupted deliveries after a short lease."""
from email.message import EmailMessage
import smtplib
import sqlite3
import ssl
import time

from storage import connection


def notify(cfg, number):
    msg = EmailMessage()
    msg["From"], msg["To"] = cfg.user, cfg.to
    msg["Subject"] = "Новая заявка — Зеркальный мир"
    msg["Message-ID"] = "<" + number + "@" + cfg.user.split("@")[-1] + ">"
    msg.set_content("Поступила заявка " + number + ". Откройте локальный журнал заявок.")
    with smtplib.SMTP(cfg.host, cfg.port, timeout=12) as client:
        client.ehlo()
        client.starttls(context=ssl.create_default_context())
        client.ehlo()
        client.login(cfg.user, cfg.password)
        client.send_message(msg)


def deliver_one(cfg, send=notify, clock=time.time):
    now = int(clock())
    with connection(cfg.db, write=True) as db:
        row = db.execute("""SELECT application_id, attempts FROM outbox
            WHERE status IN ('pending','retry','sending') AND next_retry_at <= ?
            ORDER BY next_retry_at, rowid LIMIT 1""", (now,)).fetchone()
        if not row:
            return False
        number, attempts = row
        db.execute("""UPDATE outbox SET status='sending', attempts=attempts+1,
                   next_retry_at=? WHERE application_id=?""", (now+300, number))
    try:
        send(cfg, number)
        result = "sent", 0, None
    except Exception:
        # SMTP exceptions may contain a private address or server response.
        delay = min(3600, 30 * 2 ** min(attempts, 7))
        result = "retry", int(clock()) + delay, "smtp_unavailable"
    with connection(cfg.db, write=True) as db:
        db.execute("""UPDATE outbox SET status=?, next_retry_at=?, last_error=?
                   WHERE application_id=? AND attempts=?""", (*result, number, attempts+1))
    return True


def worker(cfg, stop):
    while not stop.is_set():
        try:
            if deliver_one(cfg):
                continue
        except (sqlite3.Error, OSError):
            pass
        stop.wait(5)
