#!/usr/bin/env bash
# Runs one build command and, when it fails, turns its output into a GitHub annotation and a job
# summary instead of leaving the reason inside a log that only opens in the browser.
#
# Why: an installer or APK build that dies on a runner is diagnosed from its last lines. The
# annotation (`::error::…`, readable from the API with the run's check-run) and the summary
# (`$GITHUB_STEP_SUMMARY`) carry those lines, so the failure explains itself wherever the run is
# inspected. `CI_STEP_TITLE` names the step in both places; `CI_LOG_LINES` sets the annotation tail
# (default 30) and `CI_SUMMARY_LINES` the summary tail (default 200).
#
# Usage:  run-with-log.sh npm run desktop:build -- --local
#         run-with-log.sh <<'SH' …multiline script… SH
set -u
# GitHub runs a `shell: bash` step with `-eo pipefail`; the wrapper reports the status itself, so it
# must not be aborted before the annotation and summary are written.
set +e
set +o pipefail 2>/dev/null || true

log="$(mktemp)"
script="$(mktemp)"
trap 'rm -f "$log" "$script"' EXIT

if [ "$#" -gt 0 ]; then
  "$@" 2>&1 | tee "$log"
else
  cat >"$script"
  bash "$script" 2>&1 | tee "$log"
fi
status=${PIPESTATUS[0]}

if [ "$status" -ne 0 ]; then
  title="${CI_STEP_TITLE:-Build step failed}"
  lines="${CI_LOG_LINES:-30}"
  # Annotation messages use GitHub's command escaping: % first, then line breaks as %0A.
  tail_text="$(tail -n "$lines" "$log" | sed -e 's/%/%25/g' -e 's/\r$//' | awk '{printf "%s%%0A", $0}')"
  echo "::error title=${title}::${tail_text}"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    {
      echo "### ${title}"
      echo
      echo "Exit code: ${status}"
      echo
      echo '```text'
      tail -n "${CI_SUMMARY_LINES:-200}" "$log"
      echo '```'
    } >>"$GITHUB_STEP_SUMMARY"
  fi
fi

exit "$status"
