from dataclasses import dataclass, field
import os
from pathlib import Path
import re
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://zerkalnymir.ru"


def private(path):
    path = Path(path).expanduser()
    if not path.is_absolute() or path.resolve().is_relative_to(ROOT):
        raise ValueError("Use a private absolute path outside the repository")
    return path.resolve()


@dataclass(frozen=True)
class Settings:
    db: Path
    origins: tuple[str, ...] = ("http://127.0.0.1:8132",)
    version: str = "test-1"
    test: bool = True
    limit: int = 12
    total: int = 60
    retention: int = 0
    mail: bool = False
    host: str = "smtp.gmail.com"
    port: int = 587
    user: str = field(default="", repr=False)
    password: str = field(default="", repr=False)
    to: str = field(default="", repr=False)


def load():
    env_file = os.environ.get("ZM_ENV_FILE")
    env = dotenv_values(private(env_file), interpolate=False) if env_file else {}
    base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share")
    test = env.get("MODE", "test") != "production"
    db = env.get("DB_PATH") or (base / "ZerkalnyMir-Test" / "sandbox.sqlite3" if test else "")
    origins = tuple(x.strip() for x in env.get("ALLOWED_ORIGINS", "http://127.0.0.1:8132").split(","))
    for origin in origins:
        if origin != SITE and not (test and re.fullmatch(r"http://(localhost|127\.0\.0\.1):[0-9]{2,5}", origin)):
            raise ValueError("Invalid origin")
    cfg = Settings(
        db=private(db), test=test, origins=origins, version=env.get("CONSENT_VERSION", "test-1"),
        limit=int(env.get("PER_MINUTE", 12)), total=int(env.get("GLOBAL_PER_MINUTE", 60)),
        retention=int(env.get("RETENTION_DAYS") or 0), mail=env.get("MAIL_ENABLED") == "true",
        host=env.get("SMTP_HOST", "smtp.gmail.com"), port=int(env.get("SMTP_PORT", 587)),
        user=env.get("SMTP_USER", ""), password=env.get("SMTP_APP_PASSWORD", ""), to=env.get("EMAIL_TO", ""))
    if not re.fullmatch(r"[\w.-]{1,48}", cfg.version) or min(cfg.limit, cfg.total) < 1:
        raise ValueError("Invalid service settings")
    if not test and (env.get("OPERATOR_APPROVED") != "true" or cfg.retention <= 0
                     or cfg.version.lower().startswith(("test", "draft")) or not cfg.mail):
        raise ValueError("Production requires approval, retention, version and email")
    if cfg.mail and (not cfg.password or not cfg.host or not all(
            re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", x) for x in (cfg.user, cfg.to))):
        raise ValueError("Missing or invalid private mail settings")
    return cfg
