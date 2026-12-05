#!/bin/sh
# `bun run perf:k6:limit`: finds the highest load the chat node takes. Runs one
# steady, fixed-VU step after another, each on a fresh stack (so a Cooldown from
# one step cannot leak into the next), and stops at the first step that fails a
# threshold or that drives the chat node's average CPU to SATURATED_PERCENT of
# its limit. Prints one table at the end and keeps it in results/.
#   STEPS=...              VU counts to try, lowest first (default "300 600 900 1200 1500 1800")
#   SCENARIO=...           default mixed (the paced upstream); raw is a fixed-rate run, not VUs
#   DURATION=...           length of each step's hold (default 1m)
#   TOPOLOGY=...           dual (default), single or cluster, see run.sh
#   CHAT_ENGINE=...        nest (default) or rust: which node serves chat, see run.sh
#   CHAT_NODE_CPUS=2       CPU limit of the chat node, for the saturation check
#   SATURATED_PERCENT=95   stop once the chat node averages this share of its CPUs
cd "$(dirname "$0")" || exit 1
STEPS="${STEPS:-300 600 900 1200 1500 1800}"
export PROFILE=steady
export SCENARIO="${SCENARIO:-mixed}"
export DURATION="${DURATION:-1m}"
export TOPOLOGY="${TOPOLOGY:-dual}"
export CHAT_ENGINE="${CHAT_ENGINE:-nest}"
CHAT_NODE_CPUS="${CHAT_NODE_CPUS:-2}"
SATURATED_PERCENT="${SATURATED_PERCENT:-95}"
case "$CHAT_ENGINE" in
  rust) chat_node="chat-engine" ;;
  *) chat_node="backend" ;;
esac
mkdir -p results
ran=""
for vus in $STEPS; do
  name="step-$TOPOLOGY-$CHAT_ENGINE-$vus"
  echo "=== $TOPOLOGY, $CHAT_ENGINE, $vus VUs ==="
  VUS=$vus RESULT_NAME="$name" sh ./run.sh > "results/$name.out" 2>&1
  status=$?
  ran="$ran $vus"
  if [ "$status" -ne 0 ]; then
    echo "step $vus failed (exit $status): stopping here"
    break
  fi
  average=$(awk -v node="$chat_node" '
    $1 ~ node && match($2, /cpu=[0-9.]+/) { cpu = substr($2, 5, RLENGTH - 4) + 0; if (cpu >= 1) { sum += cpu; n++ } }
    END { if (n) printf "%.0f", sum / n; else print 0 }
  ' "results/$name.stats.log")
  echo "step $vus: chat node averaged ${average}% of one CPU"
  if [ "$average" -ge $((CHAT_NODE_CPUS * SATURATED_PERCENT)) ]; then
    echo "step $vus saturated the chat node: stopping here"
    break
  fi
done
bun ./summarize-steps.js "$TOPOLOGY" "$CHAT_ENGINE" "$CHAT_NODE_CPUS" $ran | tee "results/steps-$TOPOLOGY-$CHAT_ENGINE.md"
