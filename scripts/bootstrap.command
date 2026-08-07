#!/usr/bin/env bash
# Double-click entry point for macOS. Keep this file executable when publishing
# a release archive so Finder opens it in Terminal.
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec /usr/bin/env bash "$script_dir/bootstrap.sh"