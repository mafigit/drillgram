{{- /* A value that came after the first chart (deploy/helm/tests/rendering/first-values.yaml) is read with its
default, and its group in brackets: after `helm upgrade --reuse-values` it is not there. */ -}}
{{- define "drillgram.name" -}}
{{- default .Chart.Name .Values.nameOverride -}}
{{- end -}}

{{- define "drillgram.postgresqlName" -}}
{{- printf "%s-postgres" .Release.Name -}}
{{- end -}}

{{- define "drillgram.appSelector" -}}
app.kubernetes.io/name: {{ include "drillgram.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: app
{{- end -}}

{{- define "drillgram.postgresqlSelector" -}}
app.kubernetes.io/name: {{ include "drillgram.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: postgresql
{{- end -}}


{{- /* How the app and the backup reach the database: the environment of the container. */ -}}
{{- define "drillgram.databaseEnv" -}}
{{- if .Values.postgresql.enabled }}
- name: DRILLGRAM_DATABASE_URL
  value: {{ printf "postgres://drillgram@%s:5432/drillgram?sslmode=disable" (include "drillgram.postgresqlName" .) | quote }}
- name: PGPASSWORD
  valueFrom:
    secretKeyRef:
      name: {{ required "Set postgresql.existingSecret to a Secret with a password key" .Values.postgresql.existingSecret | quote }}
      key: password
{{- else }}
{{- with .Values.externalDatabase }}
{{- if and .existingSecret .url }}
{{- fail "Set externalDatabase.existingSecret or externalDatabase.url, not both" }}
{{- else if .url }}
- name: DRILLGRAM_DATABASE_URL
  value: {{ .url | quote }}
# The driver takes the login from these where the address has none.
- name: PGUSER
  valueFrom:
    secretKeyRef:
      name: {{ required "Set externalDatabase.credentialsSecret to a Secret with username and password keys" .credentialsSecret | quote }}
      key: username
- name: PGPASSWORD
  valueFrom:
    secretKeyRef:
      name: {{ .credentialsSecret | quote }}
      key: password
{{- else }}
- name: DRILLGRAM_DATABASE_URL
  valueFrom:
    secretKeyRef:
      name: {{ required "Set externalDatabase.existingSecret to a Secret with a url key, or externalDatabase.url and externalDatabase.credentialsSecret" .existingSecret | quote }}
      key: url
{{- end }}
{{- end }}
{{- end }}
{{- end -}}

{{- /* The private CA of an external database, as a container's volumeMounts and a pod's volumes: empty without one. */ -}}
{{- define "drillgram.databaseCaMount" -}}
{{- if and (not .Values.postgresql.enabled) .Values.externalDatabase.caSecret -}}
- name: database-ca
  mountPath: /etc/drillgram/db-ca
  readOnly: true
{{- end -}}
{{- end -}}

{{- define "drillgram.databaseCaVolume" -}}
{{- if and (not .Values.postgresql.enabled) .Values.externalDatabase.caSecret -}}
- name: database-ca
  secret:
    secretName: {{ .Values.externalDatabase.caSecret | quote }}
{{- end -}}
{{- end -}}

{{- /* What the app has beside that: a place for the compiled git client, as its root is read only. A new pod
compiles it anew, a second's work. */ -}}
{{- define "drillgram.appMounts" -}}
{{ include "drillgram.databaseCaMount" . }}
{{- if (.Values.git).existingSecret }}
- name: git-cache
  mountPath: /var/cache/drillgram
{{- end }}
{{- end -}}

{{- define "drillgram.appVolumes" -}}
{{ include "drillgram.databaseCaVolume" . }}
{{- if (.Values.git).existingSecret }}
- name: git-cache
  emptyDir:
    sizeLimit: 256Mi
{{- end }}
{{- end -}}

{{- /* Whether to back up the database before an upgrade: "true" or empty. backup.enabled left
empty: with the bundled PostgreSQL only. */ -}}
{{- define "drillgram.backupEnabled" -}}
{{- $enabled := dig "enabled" "" (.Values.backup | default dict) -}}
{{- if eq (toString $enabled) "" -}}
{{- $enabled = .Values.postgresql.enabled -}}
{{- end -}}
{{- if $enabled -}}true{{- end -}}
{{- end -}}

{{- define "drillgram.backupSelector" -}}
app.kubernetes.io/name: {{ include "drillgram.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: backup
{{- end -}}
