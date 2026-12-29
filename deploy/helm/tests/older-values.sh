#!/usr/bin/env bash
# `helm upgrade --reuse-values` renders the new chart with the values.yaml of the chart before: a value that came
# since is not there at all. The chart then does what it does with that value's default. Tried with the values of
# the first chart, with every group of values that came since taken out, and with every one of them alone, so a new
# value is in it by itself. $CHART is the chart; needs helm and jq.
#
#   older-values.sh <the values of the first chart>
set -euo pipefail
first=$(realpath "$1")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ -d "$CHART" ]; then cp -r "$CHART" "$work/drillgram"; else tar -xzf "$CHART" -C "$work"; fi
mkdir -p "$work/show/templates"
printf 'apiVersion: v2\nname: show\nversion: 0.0.0\n' >"$work/show/Chart.yaml"
printf '{{ toJson .Values }}\n' >"$work/show/templates/values.json"
# The values of a file as JSON; helm is what reads the YAML here.
json() { cp "$1" "$work/show/values.yaml" && helm template show "$work/show" | grep '^{'; }
json "$first" >"$work/first.json"
json "$work/drillgram/values.yaml" >"$work/now.json"

# What a group is seen by: a setup with everything on, one with nothing said, and one with an external database.
on=(--set ingress.enabled=true --set ingress.host=drillgram.example.org --set networkPolicy.enabled=true --set git.existingSecret=git)
external=(--set postgresql.enabled=false --set externalDatabase.existingSecret=db --set backup.enabled=true)
render() { helm template drillgram "$work/drillgram" "$@"; }
failed=0
# What the chart does with its defaults is the same for every value: once for each setup.
render >"$work/newer-plain"
render "${on[@]}" >"$work/newer-on"
render "${external[@]}" >"$work/newer-external"
same() { # <what> <the setup's name> <the setup>... ; $work/older is the setup with older values
  local what=$1 newer=$work/newer-$2
  shift 2
  if ! diff "$newer" "$work/older" >"$work/diff" 2>&1; then
    failed=1
    echo "Without $what the chart does not do what it does with the default (helm template $*):"
    cat "$work/error" "$work/diff"
  fi
}

# Each value that came since, and each group that came whole. Annotations are a value, not a group.
jq -r --slurpfile first "$work/first.json" '
  $first[0] as $first
  | paths | select(all(.[]; type == "string") and .[0:2] != ["ingress", "annotations"])
  | . as $path | select(($first | getpath($path[:-1]) | type) != "object" or ($first | getpath($path[:-1]) | has($path[-1]) | not))
  | join(".")' "$work/now.json" >"$work/came"
[ -s "$work/came" ]
while read -r value; do
  for setup in plain on external; do
    case $setup in plain) set -- ;; on) set -- "${on[@]}" ;; external) set -- "${external[@]}" ;; esac
    # A setup that gives the value, or one in its group, does not go without it.
    case " $* " in *" $value="* | *" $value."*) continue ;; esac
    # A value of null takes it out.
    render "$@" --set "$value=null" >"$work/older" 2>"$work/error" || true
    same "$value" "$setup" "$@"
  done
done <"$work/came"

# The first chart's values as a whole. What it says itself stays: it had no annotations for the Ingress.
cp -r "$work/drillgram" "$work/older-chart"
cp "$first" "$work/older-chart/values.yaml"
for setup in plain on external; do
  case $setup in plain) set -- ;; on) set -- "${on[@]}" ;; external) set -- "${external[@]}" ;; esac
  helm template drillgram "$work/older-chart" "$@" >"$work/older" 2>"$work/error" || true
  if [ "$setup" = on ]; then set -- "$@" --set-json 'ingress.annotations={}' --set 'ingress.annotations.nginx\.ingress\.kubernetes\.io/proxy-body-size=null' \
    --set 'ingress.annotations.nginx\.ingress\.kubernetes\.io/proxy-read-timeout=null' --set 'ingress.annotations.nginx\.ingress\.kubernetes\.io/proxy-send-timeout=null'
    render "$@" >"$work/newer-on"
  fi
  same "all that came since the first chart" "$setup" "$@"
done
exit "$failed"
