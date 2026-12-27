#!/bin/bash
# Every suite, one at a time. Run from the project root: bash tests/all.sh
npm run build >/dev/null && npx vite build --mode test --outDir dist-test >/dev/null || exit 1
mkdir -p test-shots shots
run() { echo "== $*"; timeout 900 node "$@" 2>&1 | grep -E "PASS|FAIL|passed|^minute|^errors|Error:|BEFORE|AFTER" ; }
run tests/update.mjs
for s in castles isles water combat save fps; do run tests/bots.mjs $s; done
run tests/ui.mjs desktop
run tests/ui.mjs phone
run tests/install.mjs
run tests/tamper.mjs
run tests/security.mjs
run tests/soak.mjs
echo ALLDONE
