#!/usr/bin/env bash
# For a step of the upgrade test, with $NAMESPACE set:
#
#   git-host.sh start       a git host in the namespace: OpenSSH's server and git, with one empty repository
#                           of the user `git`, in the pod and Service `git-host`. It lets nobody in yet. Prints
#                           the Service's address, which the server has to be allowed.
#
# and, run by signed-in.sh with $APP and $COOKIE set too, for the workspace the ConfigMap `kept` names:
#
#   git-host.sh connect     keeps the workspace in that repository, as its dialog does: the key it is given is
#                           let in, and the first commit is there.
#   git-host.sh again       a change made now arrives as another commit: the workspace's key is still opened by
#                           the server's secret, and the host's key is still the one accepted.
#
# and, where one of these failed:
#
#   git-host.sh tell        the host's side of it: the keys it lets in, since when, who may write there, and
#                           what sshd says.
set -euo pipefail

fail() {
  echo "git-host: $*" >&2
  exit 1
}
json() { curl -fsS -b "$COOKIE" -H 'Content-Type: application/json' "${@:2}" "$APP$1"; }
# As the host's log and files give the time.
now() { date -u +%FT%T.%NZ; }
on_host() { kubectl -n "$NAMESPACE" exec git-host -- "$@"; }
commits() { on_host su git -c 'git -C /home/git/diagrams.git rev-list --count main 2>/dev/null || echo 0'; }
workspace() { kubectl -n "$NAMESPACE" get configmap kept -o 'jsonpath={.data.workspace}'; }

# sync <workspace>: "Connect" and "Sync now", to the end of a sync that came through.
sync() {
  local state asked
  asked=$(now)
  state=$(json "/api/workspaces/$1/git/sync" -X POST)
  jq -e '.git.connected and .git.error == null and (.git.syncing | not)' <<<"$state" >/dev/null ||
    fail "the sync did not come through, asked for at $asked, answered at $(now): $state"
}

case "${1:-}" in
  start)
    kubectl -n "$NAMESPACE" apply -f - >/dev/null <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: git-host
spec:
  selector:
    app: git-host
  ports:
    - port: 22
---
apiVersion: v1
kind: Pod
metadata:
  name: git-host
  labels:
    app: git-host
spec:
  containers:
    - name: host
      image: alpine:3.24
      command:
        - sh
        - -ec
        - |
          apk add -q --no-cache openssh-server git
          adduser -D git
          # A user without a password is locked, and gets in with no key either.
          echo "git:$(head -c 24 /dev/urandom | base64)" | chpasswd 2>/dev/null
          ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/ssh_host_ed25519_key
          su git -c 'mkdir -m 700 ~/.ssh && touch ~/.ssh/authorized_keys && git init -q --bare -b main ~/diagrams.git'
          # Only from this level on it says why it refused a key (`tell`).
          exec /usr/sbin/sshd -D -e -o PasswordAuthentication=no -o LogLevel=DEBUG1
      readinessProbe:
        tcpSocket:
          port: 22
        periodSeconds: 2
EOF
    kubectl -n "$NAMESPACE" wait pod/git-host --for=condition=Ready --timeout=3m >/dev/null
    kubectl -n "$NAMESPACE" get service git-host -o 'jsonpath={.spec.clusterIP}'
    ;;
  connect)
    id=$(workspace)
    state=$(json "/api/workspaces/$id/git" -X PUT \
      -d "{\"repository\":\"git@git-host.$NAMESPACE.svc.cluster.local:diagrams.git\",\"branch\":\"main\",\"file\":\"kept.drillgram.json\"}")
    key=$(jq -er .git.publicKey <<<"$state")
    # As an argument, and read back. Through `kubectl exec -i` into `cat >> file` it can get lost without an
    # error: the exec ends, with 0, once nothing over there has its output open, whatever is still to come in.
    # shellcheck disable=SC2016 # the shell over there puts it in
    has=$(on_host su git -c 'printf "%s\n" "$1" >> ~/.ssh/authorized_keys && cat ~/.ssh/authorized_keys' sh "$key")
    test "$has" = "$key" || fail "the host was given the key \"$key\" and lets in \"$has\""
    shown=$(on_host ssh-keygen -l -E sha256 -f /etc/ssh/ssh_host_ed25519_key.pub | cut -d ' ' -f 2)
    test "$(jq -r .git.hostKey <<<"$state")" = "$shown" || fail "the server shows another key than the host has: $state"
    sync "$id"
    test "$(commits)" = 1 || fail "$(commits) commits after the workspace was connected"
    ;;
  again)
    id=$(workspace)
    before=$(commits)
    head=$(json "/api/workspaces/$id" | jq -er .head)
    json "/api/workspaces/$id/log" -d "{\"after\":$head,\"entries\":[{\"id\":\"git-$head\",\"type\":\"wentTo\",\"position\":0}]}" >/dev/null
    sync "$id"
    test "$(commits)" = "$((before + 1))" || fail "$(commits) commits after a change, $before before it"
    ;;
  tell)
    # Whatever of it there is: this is run where something is broken.
    set +e
    on_host sh -c 'cd /home/git; date -u; ls -lad / /home . .ssh; stat .ssh/authorized_keys; cat -A .ssh/authorized_keys' 2>&1
    # Enough for the last two connections and the readiness probe's between them.
    kubectl -n "$NAMESPACE" logs git-host --timestamps --tail 300 2>&1
    exit 0
    ;;
  *)
    fail "start, connect, again or tell, not \"${1:-}\""
    ;;
esac
