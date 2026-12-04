#!/bin/sh
# Shannon as a server. Open the URL it prints.
cd "$(dirname "$0")"
SHANNON_APP_ROOT="$(pwd)" exec node server.js
