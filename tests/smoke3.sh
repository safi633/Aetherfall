#!/bin/sh
# Release smoke test (load, New Game, move, fight, map, settings, save, Continue) on Low, Medium, High.
# usage: sh tests/smoke3.sh <dist dir> [phone|pc]
for q in low medium high; do Q=$q timeout 560 node tests/opt-smoke.mjs "${2:-phone}" "$1"; done
