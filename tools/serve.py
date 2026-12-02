"""Serve the site locally, telling the browser to recheck every file on each load.

usage: python tools/serve.py [PORT]      (default 8000, bound to 127.0.0.1 only)

Plain `python -m http.server` sends no caching headers, so browsers may keep running old
copies of the JavaScript after the code changes. This sends `Cache-Control: no-cache`:
the browser still caches, but asks first, and gets the new file when it has changed.
"""
import functools
import http.server
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(NoCache, directory=str(SITE)))
    print(f"nano-builder: http://127.0.0.1:{port}/  (Ctrl+C to stop)")
    server.serve_forever()


if __name__ == "__main__":
    main()
