#!/bin/sh
# Run from the repository root before the production-style Compose invocation.
set -eu
script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
if command -v python3 >/dev/null 2>&1; then
    exec python3 -B "$script_dir/credential_path.py" "$@"
fi
exec python -B "$script_dir/credential_path.py" "$@"
