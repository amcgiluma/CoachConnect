"""Start this checkout with the main checkout's Supabase settings on free loopback ports."""
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time

from dotenv import dotenv_values


def free_port(start: int) -> int:
    for port in range(start, start + 100):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise SystemExit(f"No quedan puertos libres a partir de {start}.")


def read_settings(path: Path) -> dict[str, str]:
    return {key: value for key, value in dotenv_values(path).items() if value is not None}


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)
    common = subprocess.check_output(["git", "rev-parse", "--git-common-dir"], text=True).strip()
    main_checkout = Path(common).resolve().parent
    web = read_settings(main_checkout / ".env") | read_settings(root / ".env")
    backend = read_settings(main_checkout / "api/.env") | read_settings(root / "api/.env")
    if not web.get("VITE_SUPABASE_PUBLISHABLE_KEY") or not backend.get("SUPABASE_SECRET_KEY"):
        raise SystemExit("Faltan las claves de Supabase en .env o api/.env.")
    if not backend.get("SUPABASE_URL") or backend["SUPABASE_URL"] != web.get("VITE_SUPABASE_URL"):
        raise SystemExit("La web y la API deben apuntar al mismo proyecto de Supabase.")
    web_port, api_port = free_port(5190), free_port(8090)
    web_url = f"http://127.0.0.1:{web_port}"
    api_url = f"http://127.0.0.1:{api_port}"
    api_env = {**os.environ, **backend, "ENVIRONMENT": "development", "DEMO_MODE": "false",
               "FRONTEND_URL": web_url, "BACKEND_URL": api_url}
    web_env = {**os.environ, **{k: v for k, v in web.items() if k.startswith("VITE_")}, "VITE_API_URL": api_url}
    children = []
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        children.append(subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--reload", "--reload-dir", "api",
             "--app-dir", "api", "--host", "127.0.0.1", "--port", str(api_port)], env=api_env))
        children.append(subprocess.Popen(
            ["node", "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", str(web_port), "--strictPort"],
            env=web_env))
        print(f"Web {web_url}/reservas\nAPI {api_url}/docs\nSupabase real. Ctrl+C detiene ambos servicios.", flush=True)
        while all(child.poll() is None for child in children):
            time.sleep(0.5)
        sys.exit(next(child.returncode for child in children if child.returncode is not None))
    except KeyboardInterrupt:
        pass
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
        for child in children:
            child.wait()


if __name__ == "__main__":
    main()
