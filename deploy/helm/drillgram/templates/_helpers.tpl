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
