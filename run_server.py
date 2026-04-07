#!/usr/bin/env python3
"""Entry point for running the buzzer WebSocket server"""
import os
import sys
import importlib.util

# Render provides PORT environment variable - we MUST use it
PORT = int(os.environ.get('PORT', '8765'))
HOST = os.environ.get('BUZZER_HOST', '0.0.0.0')

if __name__ == "__main__":
    # Load backend-gen2 as a module
    backend_path = os.path.join(os.path.dirname(__file__), 'backend-gen2')
    
    # Add to path and import as package
    sys.path.insert(0, os.path.dirname(__file__))
    
    # Import the __main__ module from backend-gen2
    spec = importlib.util.spec_from_file_location(
        "backend_gen2",
        os.path.join(backend_path, "__init__.py")
    )
    backend_gen2 = importlib.util.module_from_spec(spec)
    sys.modules["backend_gen2"] = backend_gen2
    spec.loader.exec_module(backend_gen2)
    
    # Now we can import
    from backend_gen2.server import create_server
    
    server = create_server(
        host=HOST,
        port=PORT,
        health_port=PORT
    )
    server.run()
