#!/usr/bin/env bash
# For a step of the upgrade test: restores the newest backup on the release's backup volume
# (drillgram-backups) into a database of its own on the bundled PostgreSQL, as the chart's README
# says to, and prints how many dumps the volume holds, the newest one's name, and how many links
# and log entries the restored database has:
#
#   dumps: 1
#   newest: drillgram-20261215T101500Z-r2.dump
#   links: 2
#   entries: 2
#
#   backups.sh restore      with $NAMESPACE set
set -euo pipefail
test "${1:-}" = restore || { echo "backups: restore, not \"${1:-}\"" >&2; exit 1; }

pod=restore-check-$RANDOM
trap 'kubectl -n "$NAMESPACE" delete pod "$pod" --ignore-not-found --wait=false >/dev/null' EXIT
kubectl -n "$NAMESPACE" apply -f - >/dev/null <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: $pod
spec:
  restartPolicy: Never
  securityContext:
    runAsUser: 999
    runAsGroup: 999
    runAsNonRoot: true
  containers:
    - name: restore
      image: postgres:17-bookworm
      env:
        - name: PGHOST
          value: drillgram-postgres
        - name: PGUSER
          value: drillgram
        - name: PGPASSWORD
          valueFrom:
            secretKeyRef:
              name: drillgram-postgresql
              key: password
      command:
        - bash
        - -ec
        - |
          cd /backups
          echo "dumps: \$(ls drillgram-*.dump | wc -l)"
          newest=\$(ls -1 drillgram-*.dump | sort | tail -n 1)
          echo "newest: \$newest"
          dropdb --if-exists --maintenance-db=drillgram restore_check
          createdb --maintenance-db=drillgram restore_check
          pg_restore --no-owner --exit-on-error -d restore_check "\$newest"
          echo "links: \$(psql -d restore_check -tAc 'SELECT count(*) FROM workspace_links')"
          echo "entries: \$(psql -d restore_check -tAc 'SELECT count(*) FROM workspace_log')"
          dropdb --maintenance-db=drillgram restore_check
      volumeMounts:
        - name: backups
          mountPath: /backups
          readOnly: true
  volumes:
    - name: backups
      persistentVolumeClaim:
        claimName: drillgram-backups
EOF
kubectl -n "$NAMESPACE" wait pod "$pod" --for=jsonpath='{.status.phase}'=Succeeded --timeout=3m ||
  { kubectl -n "$NAMESPACE" logs "$pod" >&2 || true; exit 1; }
kubectl -n "$NAMESPACE" logs "$pod"
