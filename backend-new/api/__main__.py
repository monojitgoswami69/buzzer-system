"""Module entrypoint for backend-new API server."""

import argparse
import os

from .server import create_server


def _safe_int_env(*keys: str, default: int) -> int:
    for key in keys:
        raw = os.getenv(key)
        if raw is None:
            continue
        try:
            return int(raw)
        except ValueError:
            continue
    return default


def main() -> None:
    parser = argparse.ArgumentParser(description="backend-new buzzer server")
    default_host = os.getenv("BUZZER_NEW_HOST", os.getenv("BUZZER_HOST", "0.0.0.0"))
    default_port = _safe_int_env("BUZZER_NEW_PORT", "BUZZER_PORT", "PORT", default=8765)

    parser.add_argument("--host", default=default_host)
    parser.add_argument("--port", type=int, default=default_port)
    args = parser.parse_args()

    server = create_server(host=args.host, port=args.port)
    server.run()


if __name__ == "__main__":
    main()
