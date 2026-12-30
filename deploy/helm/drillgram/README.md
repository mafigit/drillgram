# Drillgram on Kubernetes

The chart installs the hosted Drillgram image, which serves the web app and the Go API, with
agent sharing over MCP and shared sessions (working together on one workspace, live).
Use the bundled PostgreSQL 17 StatefulSet or connect Drillgram to a PostgreSQL server you manage.

## Install with bundled PostgreSQL

The bundled database uses a persistent volume. The cluster needs a default StorageClass, or you
can set `postgresql.storageClass`.

Set `DRILLGRAM_ADMIN_PASSWORD` and `POSTGRES_PASSWORD` in your shell before you run these commands.
The admin password needs at least 10 characters. Replace the example email with your own.

```sh
kubectl create namespace drillgram
kubectl -n drillgram create secret generic drillgram-admin \
  --from-literal=email=admin@example.org --from-literal=password="$DRILLGRAM_ADMIN_PASSWORD"
kubectl -n drillgram create secret generic drillgram-postgresql \
  --from-literal=password="$POSTGRES_PASSWORD"

chart=https://github.com/mafigit/drillgram/releases/latest/download/drillgram.tgz
helm upgrade --install drillgram "$chart" -n drillgram --wait --timeout 5m
kubectl -n drillgram port-forward svc/drillgram 8080:8080
```

That address is always the latest release. To stay on one version, take its archive instead:
`https://github.com/mafigit/drillgram/releases/download/helm-v<version>/drillgram-<version>.tgz`.

Open `http://localhost:8080` and sign in. Drillgram creates the first admin on an empty database.
Change the admin password in the app after bootstrap.

### Connect with psql

The bundled PostgreSQL Service is available inside the cluster. To use a local `psql` client, run
these commands in two terminals. Enter the password from the `drillgram-postgresql` Secret.

```sh
kubectl -n drillgram port-forward svc/drillgram-postgres 15432:5432
```

```sh
psql -W -h 127.0.0.1 -p 15432 -U drillgram -d drillgram
```

Helm uninstall retains the database volume claim. A reinstall with the same name, namespace
and database password reuses it. Change an existing database password in PostgreSQL before you
update the Secret and restart Drillgram.

## Install with external PostgreSQL

Create the namespace and admin Secret as in the bundled setup. Create a database and a login
that can create and update its schema. Drillgram runs the migrations at startup.

Set `DRILLGRAM_DATABASE_URL` to the connection URL. Percent-encode special characters in the
username and password. For example, this URL uses a certificate signed by a system CA.

```text
postgres://drillgram:PASSWORD@postgres.example.org:5432/drillgram?sslmode=verify-full&sslrootcert=system
```

```sh
kubectl -n drillgram create secret generic drillgram-external-db \
  --from-literal=url="$DRILLGRAM_DATABASE_URL"

chart=https://github.com/mafigit/drillgram/releases/latest/download/drillgram.tgz
helm upgrade --install drillgram "$chart" -n drillgram --wait --timeout 5m \
  --set postgresql.enabled=false \
  --set externalDatabase.existingSecret=drillgram-external-db
```

If a database operator gives you the login as a Secret with `username` and `password` keys,
pass the address without a login and name that Secret. Drillgram takes the login from it.

```sh
helm upgrade --install drillgram "$chart" -n drillgram --wait --timeout 5m \
  --set postgresql.enabled=false \
  --set externalDatabase.url='postgres://postgres.example.org:5432/drillgram?sslmode=require' \
  --set externalDatabase.credentialsSecret=drillgram-db-login
```

If your database uses a private CA, create a Secret with the `ca.crt` key. Set
`externalDatabase.caSecret` to its name. Then set `sslrootcert=/etc/drillgram/db-ca/ca.crt` in the URL.

## Ingress and sign-in configuration

To serve the app on a domain, save a values file and pass it to Helm with `-f`.
The TLS Secret must exist in the release namespace.

```yaml
ingress:
  enabled: true
  className: nginx
  host: drillgram.example.org
  tlsSecret: drillgram-tls
```

The chart derives `DRILLGRAM_PUBLIC_URL` from the Ingress host and TLS settings. If a different
proxy terminates TLS, set `publicUrl` to the full public address.

Use `envFrom` to pass additional `DRILLGRAM_*` variables from a Secret or ConfigMap. This includes
OpenID Connect, proxy and JWT sign-in. See the [server environment variables](https://github.com/mafigit/drillgram/blob/main/context/operations.md#the-server).

If a platform's proxy expects a fixed Service and labels, set the release name (Service and
`app.kubernetes.io/instance`), `nameOverride` (`app.kubernetes.io/name`) and `service.port`.
The pod listens on 8080 either way. Set them at install: a selector cannot change later.

```sh
helm upgrade --install app "$chart" -n drillgram --set nameOverride=app --set service.port=80
```

If you use a private image registry, configure `imagePullSecrets` with a list of Kubernetes
Secret references. To use your own build, set `image.repository` and `image.tag`.

## Upgrades and backups

`helm upgrade` with a newer chart first backs up the database, then starts the new version. The
new pod brings the database up to date (its migrations, all in one transaction) and serves once
that is done; the old pod serves until then. Workspaces, their history and view and invite links
(`/join/…`) stay as they were, and so do the addresses of workspaces (`/w/…`). Shared sessions
and agents that were connected end, as with any restart.

On Kubernetes 1.30 or later no request is refused while the pods change: the old pod serves on for 5 s after it
is told to end, until the Service sends it nothing more, then finishes the requests still open. On an earlier version, and
at the upgrade from a chart before this one, requests may fail for a fraction of a second.

You can go from any version to any later one directly. To keep the values you set before, give the same
`-f` and `--set` again, or `--reset-then-reuse-values`. `--reuse-values` works too, but keeps the defaults of the
version before where they have changed since, such as the annotations of the Ingress.

When a migration fails, the new pod does not start, nothing in the database changes and the old
pod goes on serving: `helm upgrade --wait` fails, and the new pod's log says why. `helm rollback`
goes back to the version before.

### The backup before an upgrade

Before each upgrade and rollback a Job dumps the database with `pg_dump` (its custom format) to
the volume claim `<release>-backups`. If the dump fails, the upgrade stops before anything changes.
The volume keeps the newest `backup.keep` dumps (5), named by time and the revision they came
before: `drillgram-20261215T101500Z-r7.dump`. The first upgrade that backs up makes the volume,
and Helm never deletes it, not on uninstall either.

The backup is on with the bundled PostgreSQL. With an external database it is off, as its
operator usually backs it up; set `backup.enabled=true` to have one too, or `backup.enabled=false`
to turn it off. The Job reads the same address as Drillgram, with `libpq`: an address with
options only Drillgram's driver knows (`pool_max_conns`) needs `backup.enabled=false` and a backup
of your own. `backup.image` needs `pg_dump` of the server's major version or a later one.

```yaml
backup:
  enabled: true
  keep: 5
  storageSize: 8Gi
  storageClass: ""
```

### Restore a backup

Stop Drillgram, restore the dump into its database, then run the version the dump came from. With
the bundled PostgreSQL and the release `drillgram`, list the dumps first:

```sh
kubectl -n drillgram scale deployment drillgram --replicas 0
kubectl -n drillgram apply -f - <<'POD'
apiVersion: v1
kind: Pod
metadata:
  name: drillgram-restore
spec:
  securityContext: {runAsUser: 999, runAsGroup: 999, runAsNonRoot: true}
  containers:
    - name: restore
      image: postgres:17-bookworm
      command: [sleep, "3600"]
      env:
        - {name: PGHOST, value: drillgram-postgres}
        - {name: PGUSER, value: drillgram}
        - name: PGPASSWORD
          valueFrom: {secretKeyRef: {name: drillgram-postgresql, key: password}}
      volumeMounts: [{name: backups, mountPath: /backups}]
  volumes:
    - name: backups
      persistentVolumeClaim: {claimName: drillgram-backups}
POD
kubectl -n drillgram wait pod drillgram-restore --for=condition=Ready
kubectl -n drillgram exec drillgram-restore -- ls /backups
```

Restore the one you want. A dump named `-r7` was taken before revision 7, so roll back to
revision 6 afterwards:

```sh
kubectl -n drillgram exec drillgram-restore -- \
  pg_restore --clean --if-exists --no-owner -d drillgram /backups/drillgram-20261215T101500Z-r7.dump
kubectl -n drillgram delete pod drillgram-restore
helm rollback drillgram 6 -n drillgram --wait
```

The rollback starts Drillgram again. With an external database, restore with `pg_restore` from
wherever your database can be reached, then roll back the same way. To copy a dump out of the
cluster, run `kubectl cp drillgram/drillgram-restore:/backups/<file> <file>` while the pod runs.

A dump at any time, without the chart:

```sh
kubectl -n drillgram exec drillgram-postgres-0 -- pg_dump -U drillgram --format=custom drillgram > drillgram.dump
```

## Workspaces in git

An owner can keep a workspace as a file in a git repository as well, over SSH: "Sync with git…" in the
File menu. It is there once the server has a secret, which seals the key each workspace has for its
repository:

```sh
kubectl -n drillgram create secret generic drillgram-git --from-literal=secret="$(openssl rand -base64 32)"
```

```yaml
git:
  existingSecret: drillgram-git
```

- **Keep that secret.** Without it no workspace's key can be opened, and each has to be connected again. It is
  not in the backups. To change it, make a Secret with the new one as `secret` and the one before as
  `old-secret`, and name it in `git.existingSecret`. A key is sealed anew when its workspace is synced;
  leave out `old-secret` once all were.
- **Outgoing connections.** The server connects to the hosts the owners of workspaces name, on port 22 or the
  port of the address: let it out where a firewall or an egress policy stands in between. It is the only thing the
  server connects to that a user names, so it refuses private addresses. A git host in your own network needs its
  address or range in `git.privateAddresses`.
- **Commits** have the author `drillgram@noreply.invalid`, an address nobody has. `git.authorEmail` sets another.
- **Memory.** One workspace is synced at a time, and its history is in memory for that moment. The part of the
  server that does it takes 1 GiB at most. With a history of 28 MB, close to the largest a file may have, the whole
  server took 1.8 GB. A usual workspace takes far less. If you set a memory limit in `resources`, leave 2Gi for
  large histories: a pod that goes over its limit is restarted, and everybody's shared sessions end.

## NetworkPolicy

`networkPolicy.enabled=true` adds a NetworkPolicy for the app. The cluster's network plugin has to enforce
such policies. The app may then be reached on its port alone, and may itself reach DNS, the bundled database
and, with `git.existingSecret`, port 22 anywhere. `networkPolicy.from` says who may reach it, and
`networkPolicy.egress` what else it needs: an external database, an OpenID Connect provider, a git host on another
port.

```yaml
networkPolicy:
  enabled: true
  from:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: ingress-nginx
  egress:
    - ports:
        - port: 443
```

## Large changes

One change of a workspace can carry a drawing's images: the server takes 16 MiB in one request
(`/api/workspaces/<id>/log`), and a proxy in front must too.

- With ingress-nginx nothing is to do: the chart's default `ingress.annotations` set
  `proxy-body-size` to `16m`, where it takes 1 MB unless told. Behind an ingress-nginx whose
  administrator allows less, or that refuses the annotation, ask for it there.
- Another Ingress controller or a proxy of your own ignores that annotation. nginx takes
  `client_max_body_size 16m;`. Look up what yours takes when nothing is set.

A proxy that takes less refuses such a change. The app then takes it back and says so; it does
not wait for a server that never takes it, and every other change is kept.

## Agents and shared sessions

Both need WebSockets that stay open for a long time: a tab that shares its workspace with an
agent keeps one for up to an hour, and so does every browser of a shared session. Drillgram
pings each one every 25 seconds, so a proxy sees traffic on a quiet connection.

- With ingress-nginx nothing is to do: the chart's default `ingress.annotations` set
  `proxy-read-timeout` and `proxy-send-timeout` to 3600 seconds. If you set your own
  annotations in a values file, Helm merges them with these; set one to `null` to drop it.
- With another Ingress controller or a proxy of your own, let WebSocket upgrades through to
  `/api/agent/socket` and `/signal/`, and allow at least a minute of silence on a connection
  (an hour is better). Those annotations are ignored there.

An agent connects to `<public address>/mcp` with the bearer token the tab shows; see [how to
connect Claude, Codex or Claude Code](https://github.com/mafigit/drillgram/blob/main/context/operations.md#connect-an-mcp-client).
Whoever opens a tab that shares, or the link of a shared session, signs in to Drillgram first.

Nothing of Drillgram calls outside your infrastructure by itself: not the server, but for the git hosts
that owners connect once `git.existingSecret` is set, and by default not the browsers either. Browsers of a shared session on one network connect directly; the others
talk through Drillgram after 3 seconds, encrypted. Set `stunUrl` to a STUN server (your own,
or a public one such as `stun:stun.cloudflare.com:3478`) so browsers on different networks
connect directly. The browsers then ask it for their public address: it learns that address
and nothing of the session.

An agent with an access token (**Account**, **Access tokens**) reads the diagrams of its person with no tab open. The
server does that work itself: it needs about 0.15 GB of memory more from the first such call on, and up to some 350 MB for each of
the two calls that run at a time, where a workspace has a very long history. The PNGs it paints for agents take 64 MiB together at most. If you set a memory limit in `resources`, leave 1Gi for it, on top of what git needs.

The chart runs one replica, on purpose: the tabs that share with an agent and the rooms of
shared sessions live in the memory of the Drillgram process. A second replica would not know
them. An upgrade or a restart of the pod ends them; users start sharing again.

## Release

Releases come by themselves. After every commit on main whose check is green, CI works out the
next version from the commits since the last `helm-v` tag ([Conventional
Commits](https://www.conventionalcommits.org)): a `feat` is a minor version, a `fix` or `perf` a
patch, a breaking change (`feat!:`, or `BREAKING CHANGE:` in the body) a major one, before 1.0 a
minor one. Commits such as `test`, `docs`, `ci` or `chore` alone make no release. GitHub Actions
then runs the chart's Chainsaw tests (`deploy/helm/tests`) on kind, publishes the image as
`ghcr.io/mafigit/drillgram:<version>` and the chart with that version, and tags the commit
`helm-v<version>`. `deploy/release` holds the rule; `node deploy/release/src/cli.ts` prints the
version the next release would have. `version` and `appVersion` in `Chart.yaml` are for checks
only: a release sets both.

A `helm-v<version>` tag pushed by hand on a commit of main releases that version.

The chart archive appears on [GitHub Releases](https://github.com/mafigit/drillgram/releases).
GitHub Container Registry starts a new package with private visibility. Set the image package
to Public for anonymous pulls on Kubernetes. [GitHub package visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility#configuring-visibility-of-a-package)
