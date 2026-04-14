"""
Main entry point for running the CHRONO-BUZZ server.

Usage:
    python -m backend

Or with environment variables:
    PORT=10000 python -m backend
"""
import argparse
import os

from .server import create_server


def _safe_int_env(*keys: str, default: int) -> int:
    """Return first valid integer env value from keys, else default."""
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
    """Parse arguments and start the server."""
    parser = argparse.ArgumentParser(
        description="CHRONO-BUZZ Latency-Fair Buzzer System"
    )
    
    # Respect BUZZER_PORT first, then platform PORT fallback.
    default_port = _safe_int_env("BUZZER_PORT", "PORT", default=8765)
    
    parser.add_argument(
        "--host",
        default=os.getenv("BUZZER_HOST", "0.0.0.0"),
        help="Bind address (default: 0.0.0.0)"
    )
    parser.add_argument(
        "--port",
        type=int,
        default=default_port,
        help=f"Server port (default: {default_port})"
    )
    
    args = parser.parse_args()
    
    # Use same port for everything
    server = create_server(
        host=args.host,
        port=args.port,
        health_port=args.port
    )
    server.run()


if __name__ == "__main__":
    main()
