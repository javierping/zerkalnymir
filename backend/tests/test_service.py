from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import sqlite3
import time
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import outbox
from app import create_app, ROUTE, Window
from config import Settings, load, ROOT
from manage import copy_db
from storage import connection, initialize, save, purge
from validation import validate

ORIGIN = "http://127.0.0.1:8132"
HEADERS = {"Origin": ORIGIN}


def data(**changes):
    return dict({"name": "Тестовый родитель", "age": 8, "phone": "8 (000) 000-00-00",
                 "message": "Тест", "consent": True, "consent_version": "test-1",
                 "idempotency_key": str(uuid4())}, **changes)


@pytest.fixture()
def cfg(tmp_path):
    return Settings(db=tmp_path / "test.sqlite3", test=False)


@pytest.fixture()
def client(cfg):
    with TestClient(create_app(cfg), headers=HEADERS) as c:
        yield c


def test_routes(client):
    assert client.get("/health").json() == {"ok": True}
    for path in ["/docs", "/openapi.json", "/redoc", "/admin", "/test.sqlite3", ROUTE + "/ZM-123456"]:
        assert client.get(path).status_code == 404
    assert client.get(ROUTE).status_code == 405
    pre = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}
    res = client.options(ROUTE, headers=pre)
    assert res.status_code == 204 and res.headers["access-control-allow-origin"] == ORIGIN
    for origin in ["null", "https://invalid.example", ORIGIN + ".invalid"]:
        h = {**pre, "Origin": origin}
        assert client.options(ROUTE, headers=h).status_code == 403
        assert client.post(ROUTE, headers=h, json=data()).status_code == 403
    client.headers.pop("Origin")
    assert client.post(ROUTE, json=data()).status_code == 403


@pytest.mark.parametrize("change", [
    {"name":""}, {"name":"   "}, {"name": "a"*101}, {"age":True}, {"age":8.0}, {"age":"9"},
    {"age":2}, {"age":17}, {"message":"a"*1001}, {"phone":"abc"}, {"phone":None},
    {"consent":False}, {"consent":1}, {"consent_version":"unknown"}, {"website":"bot"},
    {"email":"nobody@example.invalid"}, {"idempotency_key":"invalid"}])
def test_bad_input(client, change):
    res = client.post(ROUTE, json=data(**change))
    assert res.status_code == 422 and res.json() == {"ok":False}


def test_json_and_limits(client):
    assert client.post(ROUTE, content="{}").status_code == 400
    headers = {"content-type": "application/json"}
    for body in [b"{", b'{"a":1,"a":2}', b"\xff"]:
        assert client.post(ROUTE, content=body, headers=headers).status_code == 400
    assert client.post(ROUTE, content="ф"*4100, headers=headers).status_code == 413
    assert client.post(ROUTE, content=iter([b"a"*4100]*2), headers=headers).status_code == 413
    d = data()
    del d["consent"]
    assert client.post(ROUTE, json=d).status_code == 422


def test_idempotent(client, cfg):
    sample = data(message="<b>Тест</b> ' ; --")
    first = client.post(ROUTE, json=sample)
    assert first.status_code == 201 and first.json()["notification_status"] == "pending"
    retry = client.post(ROUTE, json=dict(sample, phone="+70000000000"))
    assert retry.status_code == 200 and first.json() == retry.json()
    assert client.post(ROUTE, json=dict(sample, age=9)).status_code == 409
    with connection(cfg.db) as db:
        assert db.execute("SELECT COUNT(*) FROM outbox").fetchone()[0] == 1
        assert db.execute("SELECT message FROM applications").fetchone()[0] == sample["message"]


def test_concurrent(cfg):
    initialize(cfg)
    args = validate(data(), cfg)
    with ThreadPoolExecutor(5) as pool:
        results = list(pool.map(lambda _: save(cfg.db, *args), range(10)))
    assert len(set(r[0] for r in results)) == 1
    assert sum(r[2] == 201 for r in results) == 1


def test_rate(cfg):
    with TestClient(create_app(replace(cfg, limit=1)), headers=HEADERS) as c:
        assert c.post(ROUTE, json=data()).status_code == 201
        assert c.post(ROUTE, json=data(), headers={"X-Forwarded-For":"192.0.2.2"}).status_code == 429
    window = Window(replace(cfg, total=1))
    assert window.accept("one") and not window.accept("two")


def test_fail_closed(cfg, client):
    with connection(cfg.db) as db:
        db.execute("""CREATE TRIGGER broken BEFORE INSERT ON outbox
                      BEGIN SELECT RAISE(ABORT, 'queue offline'); END""")
    assert client.post(ROUTE, json=data()).status_code == 503
    with connection(cfg.db) as db:
        assert db.execute("SELECT count(*) FROM applications").fetchone()[0] == 0
    cfg.db.rename(cfg.db.with_suffix(".offline"))
    assert client.post(ROUTE, json=data()).status_code == 503
    assert client.get("/health").status_code == 503


def test_restart(cfg, client):
    d = data()
    number = client.post(ROUTE, json=d).json()["application_id"]

    def fail(*args):
        raise OSError("private")

    assert outbox.deliver_one(cfg, fail, lambda:100)
    with connection(cfg.db) as db:
        row = db.execute("SELECT * FROM outbox").fetchone()
        assert row["attempts"] == 1 and row["last_error"] == "smtp_unavailable"
    initialize(cfg)
    sent = []
    deliver = lambda _, value: sent.append(value)
    assert not outbox.deliver_one(cfg, deliver, lambda:129)
    assert outbox.deliver_one(cfg, deliver, lambda:130)
    assert not outbox.deliver_one(cfg, deliver, lambda:131)
    assert sent == [number]
    assert client.post(ROUTE, json=d).json()["notification_status"] == "sent"


def test_notice_without_fields(cfg, client, monkeypatch):
    cfg = replace(cfg, user="sender@example.invalid", to="receiver@example.invalid")
    calls = []

    class Mail:
        def __init__(self, host, port, timeout):
            assert host == "smtp.gmail.com" and port == 587 and timeout
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def ehlo(self): pass
        def starttls(self, context): assert context.check_hostname
        def login(self, *args): pass
        def send_message(self, msg): calls.append(msg)

    monkeypatch.setattr(outbox.smtplib, "SMTP", Mail)
    number = client.post(ROUTE, json=data()).json()["application_id"]
    assert outbox.deliver_one(cfg)
    msg, = calls
    assert msg["To"] == cfg.to and msg["Subject"] == "Новая заявка — Зеркальный мир"
    assert number in msg.get_content() and "Тест" not in msg.get_content() and "0000000000" not in msg.get_content()


def test_backup_purge(cfg, client):
    client.post(ROUTE, json=data())
    backup = cfg.db.with_suffix(".bak")
    copy_db(cfg.db, backup)
    with pytest.raises(FileExistsError):
        copy_db(cfg.db, backup)
    with connection(cfg.db, write=True) as db:
        db.execute("UPDATE applications SET created_at=?", (int(time.time())-86401,))
    with pytest.raises(ValueError):
        purge(cfg)
    assert purge(replace(cfg, retention=1)) == 1
    restored = cfg.db.with_suffix(".restored")
    copy_db(backup, restored)
    with connection(restored) as db:
        assert db.execute("SELECT count(*) FROM outbox").fetchone()[0] == 1


def test_sandbox(cfg):
    with TestClient(create_app(replace(cfg, test=True)), headers=HEADERS) as c:
        assert c.post(ROUTE, json=data(name="Иной тест")).status_code == 422
        assert c.post(ROUTE, json=data()).json()["test_only"] is True
    with pytest.raises(ValueError):
        initialize(cfg)


def test_settings(tmp_path, monkeypatch):
    f = tmp_path / "settings"
    monkeypatch.setenv("ZM_ENV_FILE", str(f))
    for value in ["MODE=production", "DB_PATH=" + str(ROOT / "test.sqlite"), "ALLOWED_ORIGINS=*"]:
        f.write_text(value, encoding="utf-8")
        with pytest.raises(ValueError):
            load()
