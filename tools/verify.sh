#!/usr/bin/env bash
# Pagespeed Checker: syntax, manifest shape, and the URL/refusal logic.
# Its own test, because it is its own extension — site-inspector's gate used to run it,
# which made one extension's verify fail while another was being edited.
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
for f in background.js lib/url.js lib/browser-api.js; do
  node --check "$f" >/dev/null 2>&1 && echo "ok    $f parses" || { echo "FAIL  $f"; fail=1; }
done
python3 -c "import json;json.load(open('manifest.json'))" && echo "ok    manifest.json is valid JSON" || fail=1
# The unit suite's EXIT CODE must gate the build. The old line was
#   out=$(node ../tests/test_url.mjs 2>&1 | tail -1); echo "  ok ... $out" || fail=1
# which binds the `||` to the ECHO, not the test: a red suite still printed "ok"
# and the gate said VERIFIED. Capture the exit code with `if out=$(...)`.
# PSI_TEST_URL lets the regression test point the gate at a deliberately failing suite.
TEST_URL="${PSI_TEST_URL:-../tests/test_url.mjs}"
if out=$(node "$TEST_URL" 2>&1); then
  echo "  ok    test_url.mjs — $(printf '%s\n' "$out" | tail -1)"
else
  echo "  FAIL  test_url.mjs"
  printf '%s\n' "$out" | tail -3
  fail=1
fi
[ "$fail" = 0 ] && echo && echo "VERIFIED — safe to load (v$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])"))" \
               || echo "NOT SAFE — do not reload the extension until this passes"
exit $fail
