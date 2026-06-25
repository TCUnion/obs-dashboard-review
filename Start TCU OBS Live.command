#!/usr/bin/env bash

cd "$(dirname "$0")" || exit 1
./scripts/start-live.sh

echo ""
echo "Press any key to close this window."
read -r -n 1
