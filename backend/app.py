"""ASGI entry point. Run one loopback worker with proxy headers disabled."""
import asyncio
from collections import defaultdict, deque
from contextlib import asynccontextmanager
import json
import sqlite3
import threading
import time

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from config import load
from outbox import worker
from storage import Conflict, healthy, initialize, save
from validation import validate

MAX_BYTES = 8192
ROUTE = "/api/applications"


def error(status):
    return JSONResponse({"ok": False}, status_code=status,
                        headers={"Retry-After": "60"} if status == 429 else {})


class Window:
    """Single ASGI event loop. Behind a tunnel, peers share the loopback budget."""
    def __init__(self, cfg):
        self.cfg = cfg
        self.global_times = deque()
        self.by_peer = defaultdict(deque)

    def accept(self, peer):
        now = time.monotonic()
        for times in (self.global_times, *self.by_peer.values()):
            while times and times[0] <= now - 60:
                times.popleft()
        for key in list(self.by_peer):
            if not self.by_peer[key]:
                del self.by_peer[key]
        if len(self.global_times) >= self.cfg.total:
            return False
        times = self.by_peer[peer]
        if len(times) >= self.cfg.limit:
            return False
        self.global_times.append(now)
        times.append(now)
        return True


def unique_object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError
    return obj


def create_app(cfg):
    limits = Window(cfg)

    @asynccontextmanager
    async def lifespan(_):
        initialize(cfg)
        stop = threading.Event()
        if cfg.mail:
            runner = threading.Thread(target=worker, args=(cfg, stop), daemon=True)
            runner.start()
        try:
            yield
        finally:
            stop.set()
            if cfg.mail:
                await run_in_threadpool(runner.join, 15)

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None,
                  debug=False, lifespan=lifespan, redirect_slashes=False)

    @api.middleware("http")
    async def headers(request, call_next):
        origin = request.headers.get("origin")
        allowed = origin in cfg.origins and len(request.headers.getlist("origin")) == 1
        if origin is not None and not allowed:
            return error(403)
        if request.method in ("POST", "OPTIONS") and not allowed:
            return error(403)
        try:
            reply = await call_next(request)
        except Exception:
            reply = error(503)
        reply.headers.update({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                              "Vary": "Origin"})
        if allowed:
            reply.headers["Access-Control-Allow-Origin"] = origin
        return reply

    @api.get("/health")
    def health():
        healthy(cfg.db)
        return {"ok": True}

    @api.options(ROUTE)
    async def options(request: Request):
        requested = request.headers.get("access-control-request-headers", "").lower().split(",")
        if (request.headers.get("access-control-request-method") != "POST"
                or any(name.strip() not in ("", "content-type") for name in requested)):
            return error(403)
        return Response(status_code=204, headers={
            "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "600"})

    @api.post(ROUTE)
    async def apply(request: Request):
        if not limits.accept(request.client.host if request.client else "unknown"):
            return error(429)
        if (request.url.query or request.headers.get("content-encoding")
                or request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json"):
            return error(400)
        raw = bytearray()
        try:
            if int(request.headers.get("content-length", 0)) > MAX_BYTES:
                return error(413)
            async with asyncio.timeout(10):
                async for chunk in request.stream():
                    if len(raw) + len(chunk) > MAX_BYTES:
                        return error(413)
                    raw.extend(chunk)
            data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
        except (ValueError, ClientDisconnect, TimeoutError, RecursionError):
            return error(400)
        try:
            key, values = validate(data, cfg)
            number, status, code = await run_in_threadpool(save, cfg.db, key, values)
        except ValueError:
            return error(422)
        except Conflict:
            return error(409)
        except (sqlite3.Error, OSError):
            return error(503)
        return JSONResponse({"ok": True, "application_id": number,
                             "notification_status": status, "test_only": cfg.test}, status_code=code)

    return api


app = create_app(load())

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8080, proxy_headers=False,
                access_log=False, server_header=False, log_level="error", limit_concurrency=40)
