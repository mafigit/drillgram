package agent

// MCP 2026-07-28, as the SDK the Worker runs answers it (@modelcontextprotocol/server,
// createMcpHandler): no initialize and no session; every request carries its protocol version
// and what the client can do in `params._meta` (the envelope) and names its method, and a
// call its tool, in headers. Which revision a request speaks is read off it as the SDK's
// classifyInboundRequest does; the cases in internal/api/testdata/mcp.json hold both to it.

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	modernVersion      = "2026-07-28"
	metaVersion        = "io.modelcontextprotocol/protocolVersion"
	metaCapabilities   = "io.modelcontextprotocol/clientCapabilities"
	metaClientInfo     = "io.modelcontextprotocol/clientInfo"
	metaServerInfo     = "io.modelcontextprotocol/serverInfo"
	metaSubscriptionID = "io.modelcontextprotocol/subscriptionId"
	codeParams         = -32602
	codeMismatch       = -32020
	codeUnsupported    = -32022
)

var modernVersions = []string{modernVersion}

// isModern says whether a revision is 2026-07-28 or later, as the SDK compares them: as text.
func isModern(version string) bool { return version >= modernVersion }

// route is where a request goes: the 2025 revisions (legacy), an answer at once (reject), or
// 2026-07-28 (modern) with its one message and the revision it names.
type route struct {
	kind     routeKind
	refusal  Response
	message  message
	revision string
}

type routeKind int

const (
	routeLegacy routeKind = iota
	routeReject
	routeModern
)

// headers are the standard headers of a request, each without the spaces around it; "" is a
// header that is not there.
type headers struct{ version, method, name string }

func standardHeaders(header func(string) string) headers {
	return headers{
		version: strings.Trim(header("Mcp-Protocol-Version"), " \t"),
		method:  strings.Trim(header("Mcp-Method"), " \t"),
		name:    strings.Trim(header("Mcp-Name"), " \t"),
	}
}

// classify reads which revision a POST speaks, from its body, as the SDK does.
func classify(h headers, raw json.RawMessage) route {
	if strings.HasPrefix(strings.TrimSpace(string(raw)), "[") {
		var list []json.RawMessage
		_ = json.Unmarshal(raw, &list)
		if len(list) == 0 {
			return reject(http.StatusBadRequest, codeRequest, "Bad Request: empty JSON-RPC batch", nil, nil)
		}
		for _, item := range list {
			if params, _ := field(item, "params"); hasClaim(params) {
				return reject(http.StatusBadRequest, codeRequest, "Bad Request: JSON-RPC batches may not contain requests for protocol revision 2026-07-28 or later", nil, nil)
			}
			if _, ok := parseMessage(item); !ok {
				return reject(http.StatusBadRequest, codeRequest, "Bad Request: JSON-RPC batch contains an invalid message", nil, nil)
			}
		}
		return route{kind: routeLegacy}
	}
	m, ok := parseMessage(raw)
	switch {
	case !ok:
		return reject(http.StatusBadRequest, codeRequest, "Bad Request: the request body is not a valid JSON-RPC message", nil, echoableID(raw))
	case m.kind == kindRequest:
		return classifyRequest(h, m, raw)
	case m.kind == kindNotification:
		return classifyNotification(h, m, raw)
	}
	return route{kind: routeLegacy}
}

func classifyRequest(h headers, m message, raw json.RawMessage) route {
	id := echoableID(raw)
	headerModern := h.version != "" && isModern(h.version)
	if m.method == "initialize" && !validModernClaim(m.params) {
		if headerModern {
			return mismatch(h.version, "an initialize request (legacy handshake) was sent with a modern MCP-Protocol-Version header", id)
		}
		return route{kind: routeLegacy}
	}
	if hasClaim(m.params) {
		meta, _ := field(m.params, "_meta")
		if issues := envelopeIssues(meta); len(issues) > 0 {
			return invalidEnvelope(issues[0], id)
		}
		claimed := claimVersion(m.params)
		if h.version != "" && h.version != claimed {
			return mismatch(h.version, fmt.Sprintf("the body envelope names protocol version %s but the MCP-Protocol-Version header names %s", claimed, h.version), id)
		}
		if h.method != "" && h.method != m.method {
			return mismatch(h.method, fmt.Sprintf("the body names method %s but the Mcp-Method header names %s", m.method, h.method), id)
		}
		return route{kind: routeModern, message: m, revision: claimed}
	}
	if headerModern {
		var missing []string
		if meta, ok := field(m.params, "_meta"); !ok || !isObject(meta) {
			missing = []string{"_meta"}
		} else {
			for _, issue := range envelopeIssues(meta) {
				if issue.problem == "missing" {
					missing = append(missing, issue.key)
				}
			}
			if len(missing) == 0 {
				missing = []string{metaVersion}
			}
		}
		return reject(http.StatusBadRequest, codeParams,
			fmt.Sprintf("Invalid params: the MCP-Protocol-Version header names protocol revision %s, but the request is missing the required per-request envelope key(s): %s", h.version, strings.Join(missing, ", ")),
			ordered{{"envelope", ordered{{"missing", missing}}}}, id)
	}
	return route{kind: routeLegacy}
}

func classifyNotification(h headers, m message, raw json.RawMessage) route {
	id := echoableID(raw)
	if hasClaim(m.params) {
		claimed, ok := claimString(m.params)
		if !ok {
			issue := envelopeIssue{key: metaVersion, problem: "expected a protocol version string"}
			meta, _ := field(m.params, "_meta")
			for _, found := range envelopeIssues(meta) {
				if found.key == metaVersion {
					issue = found
					break
				}
			}
			return invalidEnvelope(issue, id)
		}
		if h.version != "" && h.version != claimed {
			return mismatch(h.version, fmt.Sprintf("the notification envelope names protocol version %s but the MCP-Protocol-Version header names %s", claimed, h.version), id)
		}
		if isModern(claimed) && h.method != "" && h.method != m.method {
			return mismatch(h.method, fmt.Sprintf("the notification body names method %s but the Mcp-Method header names %s", m.method, h.method), id)
		}
		return route{kind: routeModern, message: m, revision: claimed}
	}
	if h.version != "" && isModern(h.version) {
		if h.method != "" && h.method != m.method {
			return mismatch(h.method, fmt.Sprintf("the notification body names method %s but the Mcp-Method header names %s", m.method, h.method), id)
		}
		return route{kind: routeModern, message: m, revision: h.version}
	}
	return route{kind: routeLegacy}
}

// serveModern answers a request of 2026-07-28.
func serveModern(r route, h headers, tools *Tools, forward Forward) Response {
	m := r.message
	var id json.RawMessage = json.RawMessage("null")
	if m.kind == kindRequest {
		id = m.id
	}
	if !slices.Contains(modernVersions, r.revision) {
		return rpcFailure(http.StatusBadRequest, codeUnsupported, "Unsupported protocol version: "+r.revision,
			ordered{{"supported", modernVersions}, {"requested", r.revision}}, id)
	}
	if m.kind != kindRequest {
		return Response{Status: http.StatusAccepted}
	}
	if refused, ok := checkStandardHeaders(h, r); !ok {
		return refused
	}
	switch m.method {
	case "server/discover":
		return answer(resultOf(id, ordered{
			{"supportedVersions", modernVersions},
			{"capabilities", capabilities},
			{"resultType", "complete"},
			{"ttlMs", 0},
			{"cacheScope", "private"},
			{"_meta", serverInfo},
		}))
	case "tools/list":
		return answer(resultOf(id, ordered{
			{"tools", tools.list},
			{"resultType", "complete"},
			{"ttlMs", 0},
			{"cacheScope", "private"},
			{"_meta", serverInfo},
		}))
	case "tools/call":
		tool, args, refused := toolCall(m, tools)
		if refused != nil {
			return answer(refused)
		}
		reply := forward(tool, args)()
		result := append(toolResult(tool, reply), [2]any{"resultType", "complete"}, [2]any{"_meta", serverInfo})
		return with(reply, resultOf(id, result)).response()
	case "subscriptions/listen":
		return listen(m)
	}
	refused := failure(http.StatusNotFound, codeMethod, "Method not found")
	refused.Body = errorOf(id, codeMethod, "Method not found")
	return refused
}

var (
	capabilities = ordered{{"tools", ordered{{"listChanged", true}}}}
	serverInfo   = ordered{{metaServerInfo, ordered{{"name", serverName}, {"version", serverVersion}}}}
)

func answer(body []byte) Response {
	return Response{Status: http.StatusOK, Header: [][2]string{{"Content-Type", jsonType}}, Body: body}
}

// The method a header names, and the field of the body it is read off.
var nameSource = map[string]string{
	"tools/call":     "name",
	"prompts/get":    "name",
	"resources/read": "uri",
	"tasks/get":      "taskId",
	"tasks/update":   "taskId",
	"tasks/cancel":   "taskId",
}

// checkStandardHeaders: a request names its revision and method, and its tool, in headers.
func checkStandardHeaders(h headers, r route) (Response, bool) {
	m := r.message
	id := m.id
	if h.version == "" {
		return mismatch(h.version, fmt.Sprintf("the body envelope names protocol version %s but the required MCP-Protocol-Version header is absent", r.revision), id).refusal, false
	}
	if h.method == "" {
		return mismatch("", fmt.Sprintf("the body names method %s but the required Mcp-Method header is absent", m.method), id).refusal, false
	}
	source, named := nameSource[m.method]
	if !named {
		return Response{}, true
	}
	var value string
	raw, there := field(m.params, source)
	hasValue := there && json.Unmarshal(raw, &value) == nil && isString(raw)
	if h.name == "" {
		if !hasValue {
			return Response{}, true
		}
		return mismatch("", fmt.Sprintf("the body carries params.%s=%q but the required Mcp-Name header is absent", source, value), id).refusal, false
	}
	decoded, ok := decodeParam(h.name)
	if !ok {
		return mismatch(h.name, "the Mcp-Name header carries an invalid Base64 sentinel value", id).refusal, false
	}
	if hasValue && decoded != value {
		return mismatch(h.name, fmt.Sprintf("the body carries params.%s=%q but the Mcp-Name header names %q", source, value, decoded), id).refusal, false
	}
	return Response{}, true
}

var canonicalBase64 = regexp.MustCompile(`^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$`)

// decodeParam reads a header's value, which may be UTF-8 in Base64 between =?base64? and ?=.
func decodeParam(value string) (string, bool) {
	const prefix, suffix = "=?base64?", "?="
	if !strings.HasPrefix(value, prefix) || !strings.HasSuffix(value, suffix) || len(value) < len(prefix)+len(suffix) {
		return value, true
	}
	encoded := value[len(prefix) : len(value)-len(suffix)]
	if !canonicalBase64.MatchString(encoded) {
		return "", false
	}
	decoded, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || !utf8.Valid(decoded) {
		return "", false
	}
	return string(decoded), true
}

// listen is a stream of the changes to what the server offers: the tools never change, so it
// says that it listens and then nothing but that it is there, until the tab stops sharing.
func listen(m message) Response {
	filter, ok := field(m.params, "notifications")
	if !ok || !validFilter(filter) {
		return answer(mustJSON(ordered{
			{"jsonrpc", "2.0"},
			{"error", ordered{{"code", codeParams}, {"message", "Invalid params: 'notifications' is required and must be a valid SubscriptionFilter"}}},
			{"id", m.id},
		}))
	}
	honored := ordered{}
	if wants, _ := field(filter, "toolsListChanged"); string(wants) == "true" {
		honored = append(honored, [2]any{"toolsListChanged", true})
	}
	ack := event(ordered{
		{"jsonrpc", "2.0"},
		{"method", "notifications/subscriptions/acknowledged"},
		{"params", ordered{{"notifications", honored}, {"_meta", ordered{{metaSubscriptionID, m.id}}}}},
	})
	head := [][2]string{
		{"Content-Type", eventStream},
		{"Cache-Control", "no-cache, no-transform"},
		{"Connection", "keep-alive"},
		{"X-Accel-Buffering", "no"},
	}
	if len(honored) == 0 {
		done := event(ordered{
			{"jsonrpc", "2.0"},
			{"id", m.id},
			{"result", ordered{{"resultType", "complete"}, {"_meta", append(ordered{{metaSubscriptionID, m.id}}, serverInfo...)}}},
		})
		return Response{Status: http.StatusOK, Header: head, Body: append(ack, done...)}
	}
	return Response{Status: http.StatusOK, Header: head, Stream: true, Body: ack}
}

func event(message ordered) []byte {
	return append(append([]byte("event: message\ndata: "), mustJSON(message)...), "\n\n"...)
}

// validFilter: what a stream may be asked to say, as the SDK's SubscriptionFilter.
func validFilter(raw json.RawMessage) bool {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || fields == nil {
		return false
	}
	for _, flag := range []string{"toolsListChanged", "promptsListChanged", "resourcesListChanged"} {
		if value, there := fields[flag]; there && string(value) != "true" && string(value) != "false" {
			return false
		}
	}
	if value, there := fields["resourceSubscriptions"]; there {
		var uris []json.RawMessage
		if json.Unmarshal(value, &uris) != nil || string(value) == "null" {
			return false
		}
		for _, uri := range uris {
			if !isString(uri) {
				return false
			}
		}
	}
	return true
}

// The envelope.

func hasClaim(params json.RawMessage) bool {
	meta, ok := field(params, "_meta")
	if !ok || !isObject(meta) {
		return false
	}
	_, claimed := field(meta, metaVersion)
	return claimed
}

func claimString(params json.RawMessage) (string, bool) {
	meta, _ := field(params, "_meta")
	raw, _ := field(meta, metaVersion)
	var version string
	if !isString(raw) || json.Unmarshal(raw, &version) != nil {
		return "", false
	}
	return version, true
}

func claimVersion(params json.RawMessage) string {
	version, _ := claimString(params)
	return version
}

func validModernClaim(params json.RawMessage) bool {
	if !hasClaim(params) {
		return false
	}
	version, ok := claimString(params)
	if !ok || !isModern(version) {
		return false
	}
	meta, _ := field(params, "_meta")
	return len(envelopeIssues(meta)) == 0
}

type envelopeIssue struct{ key, problem string }

// envelopeIssues: the keys an envelope must have, and the types of those it has, in the order
// the SDK finds them.
func envelopeIssues(meta json.RawMessage) []envelopeIssue {
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(meta, &fields)
	var issues []envelopeIssue
	for _, key := range []string{metaVersion, metaCapabilities} {
		if _, there := fields[key]; !there {
			issues = append(issues, envelopeIssue{key, "missing"})
		}
	}
	if raw, there := fields[metaVersion]; there && !isString(raw) {
		issues = append(issues, envelopeIssue{metaVersion, expected("string", raw)})
	}
	if raw, there := fields[metaClientInfo]; there {
		if !isObject(raw) {
			issues = append(issues, envelopeIssue{metaClientInfo, expected("object", raw)})
		} else {
			for _, part := range []string{"name", "version"} {
				value, _ := field(raw, part)
				if !isString(value) {
					issues = append(issues, envelopeIssue{metaClientInfo + "." + part, expected("string", value)})
				}
			}
		}
	}
	if raw, there := fields[metaCapabilities]; there && !isObject(raw) {
		issues = append(issues, envelopeIssue{metaCapabilities, expected("object", raw)})
	}
	return issues
}

// expected is what zod says of a value of another type.
func expected(want string, raw json.RawMessage) string {
	return fmt.Sprintf("Invalid input: expected %s, received %s", want, typeOf(raw))
}

// typeOf names a JSON value's type as zod does; nil is a value that is not there.
func typeOf(raw json.RawMessage) string {
	text := strings.TrimSpace(string(raw))
	switch {
	case text == "":
		return "undefined"
	case text == "null":
		return "null"
	case text == "true" || text == "false":
		return "boolean"
	case text[0] == '"':
		return "string"
	case text[0] == '[':
		return "array"
	case text[0] == '{':
		return "object"
	}
	return "number"
}

func invalidEnvelope(issue envelopeIssue, id json.RawMessage) route {
	return reject(http.StatusBadRequest, codeParams,
		fmt.Sprintf("Invalid _meta envelope for protocol revision 2026-07-28: %s: %s", issue.key, issue.problem),
		ordered{{"envelope", ordered{{"key", issue.key}, {"problem", issue.problem}}}}, id)
}

// mismatch: the headers say one thing and the body another. "" is a header that is not there.
func mismatch(header, body string, id json.RawMessage) route {
	if header == "" {
		header = "(missing)"
	}
	return reject(http.StatusBadRequest, codeMismatch, "Bad Request: the request headers and body disagree: "+body,
		ordered{{"mismatch", ordered{{"header", header}, {"body", body}}}}, id)
}

func reject(status, code int, text string, data any, id json.RawMessage) route {
	return route{kind: routeReject, refusal: rpcFailure(status, code, text, data, id)}
}

// rpcFailure is an error about a request as a whole, with the request's id where it has one.
func rpcFailure(status, code int, text string, data any, id json.RawMessage) Response {
	failed := ordered{{"code", code}, {"message", text}}
	if data != nil {
		failed = append(failed, [2]any{"data", data})
	}
	if id == nil {
		id = json.RawMessage("null")
	}
	return Response{Status: status, Header: [][2]string{{"Content-Type", jsonType}}, Body: mustJSON(ordered{
		{"jsonrpc", "2.0"},
		{"error", failed},
		{"id", id},
	})}
}

// echoableID is the id of a body that is a request (a method that is text) when it is a text
// or a number, as JavaScript writes it; else nothing.
func echoableID(raw json.RawMessage) json.RawMessage {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || fields == nil {
		return nil
	}
	if method, ok := fields["method"]; !ok || !isString(method) {
		return nil
	}
	id, ok := fields["id"]
	if !ok {
		return nil
	}
	if isString(id) {
		return id
	}
	var number float64
	if typeOf(id) != "number" || json.Unmarshal(id, &number) != nil {
		return nil
	}
	return json.RawMessage(strconv.FormatFloat(number, 'f', -1, 64))
}
