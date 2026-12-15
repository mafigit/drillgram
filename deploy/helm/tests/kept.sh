#!/usr/bin/env bash
# For a step of the upgrade test, run by signed-in.sh with $APP (the app's address), $COOKIE (the
# admin's session) and $NAMESPACE set:
#
#   kept.sh make    what users keep in a release: a workspace with entries in its log, a view link
#                   and an invite link to it. Notes its id and the links' tokens in the ConfigMap
#                   `kept` of the namespace, for the step after the upgrade.
#   kept.sh check   all of that is still there after the upgrade, and the links made before it
#                   still open the workspace for somebody new: as a viewer, and as an editor.
set -euo pipefail

json() { curl -fsS -b "${2:-$COOKIE}" -H 'Content-Type: application/json' "${@:3}" "$APP$1"; }
fail() {
  echo "kept: $*" >&2
  exit 1
}

# signIn <e-mail>: a session of a user the admin makes, in a cookie file of its own.
signIn() {
  local cookie
  cookie=$(mktemp)
  json /api/users "$COOKIE" -d "{\"email\":\"$1\",\"name\":\"$1\",\"role\":\"user\",\"password\":\"kept-across-upgrades\"}" >/dev/null
  curl -fsS -c "$cookie" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"kept-across-upgrades\"}" "$APP/api/auth/login" >/dev/null
  echo "$cookie"
}

# The ids of the entries of a workspace's log, in order, one a line.
entries() { json "/api/workspaces/$1/log" "${2:-$COOKIE}" | jq -r '.entries[].entry.id'; }

case "$1" in
  make)
    workspace=$(json /api/workspaces "$COOKIE" -d '{"name":"Kept across an upgrade"}' | jq -er .id)
    json "/api/workspaces/$workspace/log" "$COOKIE" \
      -d '{"after":0,"entries":[{"id":"kept-1","kind":"made before the upgrade"},{"id":"kept-2","kind":"made before the upgrade"}]}' >/dev/null
    view=$(json "/api/workspaces/$workspace/links" "$COOKIE" -d '{"kind":"view"}' | jq -er .token)
    invite=$(json "/api/workspaces/$workspace/links" "$COOKIE" -d '{"kind":"invite","role":"editor"}' | jq -er .token)
    test "$(entries "$workspace" | tr '\n' ' ')" = 'kept-1 kept-2 ' || fail "the log before the upgrade: $(entries "$workspace")"
    kubectl -n "$NAMESPACE" create configmap kept --from-literal=workspace="$workspace" \
      --from-literal=view="$view" --from-literal=invite="$invite"
    ;;
  check)
    kept() { kubectl -n "$NAMESPACE" get configmap kept -o "jsonpath={.data.$1}"; }
    workspace=$(kept workspace)
    view=$(kept view)
    invite=$(kept invite)
    test -n "$workspace" && test -n "$view" && test -n "$invite" || fail "the ConfigMap kept is not whole"

    # The owner's workspace, its log and its links, as they were.
    json /api/workspaces | jq -e --arg id "$workspace" 'any(.[]; .id == $id and .name == "Kept across an upgrade")' >/dev/null ||
      fail "the workspace $workspace is not in the owner's list"
    test "$(entries "$workspace" | tr '\n' ' ')" = 'kept-1 kept-2 ' || fail "the log after the upgrade: $(entries "$workspace")"
    links=$(json "/api/workspaces/$workspace/links")
    echo "$links" | jq -e --arg t "$view" 'any(.[]; .kind == "view" and .token == $t)' >/dev/null ||
      fail "the view link is not the one made before the upgrade: $links"
    echo "$links" | jq -e --arg t "$invite" 'any(.[]; .kind == "invite" and .token == $t and .role == "editor")' >/dev/null ||
      fail "the invite link is not the one made before the upgrade: $links"

    # The addresses people were given still lead to the app.
    for path in "/w/$workspace" "/join/$view" "/join/$invite"; do
      grep -q '<title>Drillgram</title>' <<<"$(curl -fsS "$APP$path")" || fail "$path does not lead to the app"
    done

    # Somebody new opens the view link: they may look at the workspace and its log.
    viewer=$(signIn "viewer-$RANDOM@example.org")
    test "$(json "/api/links/$view" "$viewer" -X POST | jq -r .workspace.id)" = "$workspace" ||
      fail "the view link made before the upgrade does not open the workspace"
    test "$(entries "$workspace" "$viewer" | tr '\n' ' ')" = 'kept-1 kept-2 ' || fail "the viewer does not see the log"

    # Somebody new opens the invite link: they are an editor of the workspace.
    editor=$(signIn "editor-$RANDOM@example.org")
    test "$(json "/api/links/$invite" "$editor" -X POST | jq -r .workspace.id)" = "$workspace" ||
      fail "the invite link made before the upgrade does not open the workspace"
    json "/api/workspaces/$workspace/log" "$editor" -d '{"after":2,"entries":[{"id":"kept-3","kind":"made after the upgrade"}]}' >/dev/null ||
      fail "who came in by the invite link cannot edit"
    rm -f "$viewer" "$editor"
    ;;
  *)
    fail "make or check, not \"$1\""
    ;;
esac
