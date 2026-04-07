"""
Main entry point for running the CHRONO-BUZZ server.

Usage:
    python -m backend_gen2

Or with environment variables:
    BUZZER_PORT=9000 python -m backend_gen2
"""
import argparse
import os

from .server import create_server


def main() -> None:
    """Parse arguments and start the server."""
    parser = argparse.ArgumentParser(
        description="CHRONO-BUZZ Latency-Fair Buzzer System"
    )
    parser.add_argument(
        "--host",
        default=os.getenv("BUZZER_HOST", "0.0.0.0"),
        help="Bind address (default: 0.0.0.0)"
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.getenv("BUZZER_PORT", "8765")),
        help="WebSocket port (default: 8765)"
    )
    parser.add_argument(
        "--health-port",
        type=int,
        default=int(os.getenv("HEALTH_PORT", "8080")),
        help="Health check HTTP port (default: 8080)"
    )
    
    args = parser.parse_args()
    
    server = create_server(
        host=args.host,
        port=args.port,
        health_port=args.health_port
    )
    server.run()


if __name__ == "__main__":
    main()
