#!/usr/bin/env bash
# Stages the viewer's npm package (.github/workflows/viewer.yml runs it in packages/viewer). npm says
# why the trusted publishing exchange failed only in its log file; a failed try prints those
# lines. When Sigstore's transparency log refuses the provenance (TLOG_CREATE_ENTRY_ERROR, its
# 500), nothing has reached npm yet: the same version is tried again, up to TRIES times, PAUSE
# seconds apart. Any other error fails at once.
set -uo pipefail
tries=${TRIES:-3}
pause=${PAUSE:-60}
said=$(mktemp)
npm --version
for ((try = 1; ; try++)); do
  npm stage publish 2>&1 | tee "$said" && exit 0
  grep -h -i oidc ~/.npm/_logs/*-debug-0.log 2>/dev/null
  if ! grep -q TLOG_CREATE_ENTRY_ERROR "$said" || ((try >= tries)); then exit 1; fi
  echo "::warning::Sigstore's transparency log refused the provenance (try $try of $tries); trying again in ${pause} s."
  sleep "$pause"
done
