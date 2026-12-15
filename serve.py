"""Run the locally built keyboard offline, with local origin checks and clean shutdown."""
import argparse
import json
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

APP_ID = 'talkkeys'
APP_VERSION = '0.1.0'


class Files(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.wasm': 'application/wasm',
        '.gz': 'application/octet-stream',
        '.webmanifest': 'application/manifest+json',
        '.svg': 'image/svg+xml',
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
    }

    def log_message(self, *args):
        pass

    def local_origin(self):
        port = self.server.server_port
        host = self.headers.get('Host')
        origin = self.headers.get('Origin')
        allowed_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
        return host in allowed_hosts and (not origin or origin == f'http://{host}')

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def end_headers(self):
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-store' if self.path.startswith('/api/') else 'no-cache')
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def do_GET(self):
        if not self.local_origin():
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == '/api/identity':
            self.send_json({'app': APP_ID, 'version': APP_VERSION, 'port': self.server.server_port})
            return
        super().do_GET()

    def do_HEAD(self):
        if not self.local_origin():
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == '/api/identity':
            self.send_json({'app': APP_ID, 'version': APP_VERSION, 'port': self.server.server_port})
            return
        super().do_HEAD()

    def do_POST(self):
        if not self.local_origin():
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == '/api/shutdown':
            self.send_json({'ok': True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        self.send_error(404)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=18796)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent / 'dist'
    if not (root / 'index.html').is_file():
        raise SystemExit('请先运行 node build.mjs')
    with ThreadingHTTPServer(('127.0.0.1', args.port), partial(Files, directory=str(root))) as server:
        print(server.server_port, flush=True)
        server.serve_forever()
