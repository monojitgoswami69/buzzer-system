#!/bin/bash

# Create public directory
mkdir -p public

# Copy HTML files
cp frontends/admin.html public/admin.html
cp frontends/client.html public/index.html

# Generate config.js with environment variable
cat > public/config.js << EOF
// Auto-generated configuration
window.BUZZER_WS_URL = '${BUZZER_WS_URL:-ws://localhost:8765}';
EOF

echo "Build complete! Files in public/"
