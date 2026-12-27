#!/bin/bash
# Memory watchdog: runs one command and kills it if free memory gets dangerously low.
"$@" & P=$!
MIN=999999
while kill -0 $P 2>/dev/null; do
  A=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); [ $A -lt $MIN ] && MIN=$A
  if [ $A -lt ${MINFREE:-90} ]; then echo "WATCHDOG: ${A} MB free, stopping"; pkill -P $P; pkill -f headless_shell; kill $P; break; fi
  sleep 1
done
wait $P; C=$?; echo "watchdog: lowest free ${MIN} MB, exit $C"
