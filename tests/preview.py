"""Local public files only. Run from any directory with Python 3."""
import http.server
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"на страницу", "gallery", "images", "fonts"}
FILES = {"index.html", "privacy.html", "consent.html", "styles.css", "script.js",
         "albums.generated.js", "applications.js", "sitemap.xml", "robots.txt"}


class Public(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        name = unquote(urlsplit(path).path).lstrip("/") or "index.html"
        file = (ROOT / name).resolve()
        if file.is_relative_to(ROOT) and file.is_file():
            rel = file.relative_to(ROOT)
            if (len(rel.parts) == 1 and (name in FILES or file.suffix == ".webp")
                    or rel.parts[0] in ASSETS and file.suffix in {".jpg", ".webp", ".woff2", ".txt"}):
                return str(file)
        return str(ROOT / "__missing__")

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", 8132), Public).serve_forever()
