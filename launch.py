"""Cross-platform launcher and stopper for the standalone 个人说话键盘 local server."""
import argparse
import json
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, Request, build_opener

APP_ID = 'talkkeys'
http = build_opener(ProxyHandler({}))


def check_identity(port: int):
    url = f'http://127.0.0.1:{port}/api/identity'
    try:
        with http.open(url, timeout=1) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            if isinstance(data, dict) and data.get('app') == APP_ID:
                return 'talkkeys'
            return 'other'
    except URLError:
        return 'free'
    except (OSError, ValueError):
        return 'other'


def stop_server(port: int) -> None:
    status = check_identity(port)
    if status == 'free':
        print('服务未运行')
        return
    if status != 'talkkeys':
        raise SystemExit(f'{port} 端口被其他应用占用，已取消停止操作')
    req = Request(f'http://127.0.0.1:{port}/api/shutdown', data=b'', method='POST')
    with http.open(req, timeout=2) as resp:
        resp.read()
    for _ in range(25):
        if check_identity(port) == 'free':
            print(f'已停止说话键盘服务 (:{port})')
            return
        time.sleep(0.1)
    raise SystemExit(f'已发送停止请求，但端口 {port} 仍未释放')


def start_server(port: int, open_browser: bool) -> None:
    root = Path(__file__).resolve().parent
    if not (root / 'dist' / 'index.html').is_file():
        raise SystemExit('缺少 dist/index.html，请先运行 node build.mjs')

    status = check_identity(port)
    if status == 'other':
        raise SystemExit(f'{port} 端口已被其他应用占用')

    url = f'http://127.0.0.1:{port}/'
    if status == 'free':
        kwargs = {
            'cwd': root,
            'stdin': subprocess.DEVNULL,
        }
        if sys.platform == 'win32':
            kwargs['creationflags'] = (
                subprocess.DETACHED_PROCESS
                | subprocess.CREATE_NEW_PROCESS_GROUP
                | subprocess.CREATE_NO_WINDOW
            )
        else:
            kwargs['start_new_session'] = True

        with (root / 'server.log').open('ab') as log:
            proc = subprocess.Popen(
                [sys.executable, '-B', str(root / 'serve.py'), '--port', str(port)],
                stdout=log,
                stderr=log,
                **kwargs,
            )

        for _ in range(40):
            time.sleep(0.15)
            if check_identity(port) == 'talkkeys':
                break
            if proc.poll() is not None:
                raise SystemExit('启动失败，请查看 server.log')
        else:
            raise SystemExit('启动超时，请查看 server.log')

    if open_browser:
        webbrowser.open(url)
    print(url)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=18796)
    parser.add_argument('--no-browser', action='store_true')
    parser.add_argument('--stop', action='store_true')
    args = parser.parse_args()

    if args.stop:
        stop_server(args.port)
    else:
        start_server(args.port, not args.no_browser)
