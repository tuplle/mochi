#!/bin/sh
# One test run of a database mutant. Stryker's command runner does not number its
# parallel runs, so each takes a free slot, and with it its own database (see db.ts).
# flock releases the slot with the process, also when Stryker kills it on a timeout.
for slot in 0 1 2 3 4 5 6 7; do
  exec 9>"${TMPDIR:-/tmp}/mochi-mutation-$slot.lock"
  flock -n 9 && break
done
# every slot taken (left-over processes): wait. Without a lock (no flock) fail: a shared database fakes kills
flock 9 || exit 1
export TEST_DB_SLOT=$slot
exec node_modules/.bin/vitest run src tests --no-file-parallelism --bail 1
