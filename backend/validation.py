"""Plain text only. Never return or log rejected values."""
import re
from uuid import UUID

TEST_FIELDS = ("Тестовый родитель", 8, "+70000000000", "Тест")


def validate(data, cfg):
    if not isinstance(data, dict) or set(data) - {
        "idempotency_key", "name", "age", "phone", "message", "consent", "consent_version", "website"
    }:
        raise ValueError
    if data.get("website", "") != "" or data.get("consent") is not True:
        raise ValueError
    if data.get("consent_version") != cfg.version:
        raise ValueError
    key, name, age, phone = (data.get(k) for k in ("idempotency_key", "name", "age", "phone"))
    message = data.get("message", "")
    if not all(isinstance(s, str) for s in (name, phone, message, key)):
        raise ValueError
    if (len(name) > 100 or len(message) > 1000 or len(phone) > 28
            or type(age) is not int or not 3 <= age <= 16):
        raise ValueError
    ident = UUID(key)
    if ident.version != 4 or str(ident) != key:
        raise ValueError
    phone = re.sub(r"[\s()–—-]", "", phone)
    if re.fullmatch("[0-9]{10}", phone):
        phone = "+7" + phone
    phone = re.sub(r"^[78](?=[0-9]{10}$)", "+7", phone)
    name = " ".join(name.split())
    message = message.strip()
    if not name or not re.fullmatch(r"\+7[0-9]{10}", phone) or "\x00" in name + message:
        raise ValueError
    (name + message).encode("utf-8")
    fields = name, age, phone, message
    if cfg.test and fields != TEST_FIELDS:
        raise ValueError
    return key, fields + (cfg.version,)
