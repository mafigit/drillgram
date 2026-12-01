// Package agent is the relay between an agent's MCP client and the browser tab that shares its
// workspace with it (J7), as the Cloudflare Worker of the app without a server has it
// (apps/web/worker/: index.ts, agentSession.ts and mcp.ts, which runs the MCP SDK). The same
// tab talks to either: what it is sent and what it answers are
// `apps/web/src/lib/agentProtocol.ts`.
//
// This file is the MCP side: Streamable HTTP without sessions of its own, every answer as
// JSON, as the SDK's transport answers with `enableJsonResponse` and no session ids. What an
// answer says is held to the Worker's by the cases in internal/api/testdata/mcp.json, which
// the tests of both play.
package agent

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"mime"
	"net/http"
	"slices"
	"strconv"
	"strings"
)

// The tools an agent is offered, as the Worker lists them: generated from the app's
// `src/lib/agentTools.ts` (its test `worker/__tests__/mcp.spec.ts` says how, and fails when
// this file is out of date).
//
//go:embed tools.json
var catalogue []byte

var toolNames = func() map[string]bool {
	var tools []struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(catalogue, &tools); err != nil {
		panic("internal/agent/tools.json: " + err.Error())
	}
	names := map[string]bool{}
	for _, tool := range tools {
		names[tool.Name] = true
	}
	return names
}()

// What the MCP SDK the Worker runs says of itself and of the versions of the protocol.
const (
	latestVersion  = "2025-11-25"
	maxBody        = 4 * 1024 * 1024
	maxBatch       = 100
	serverName     = "Drillgram"
	serverVersion  = "1.0.0"
	jsonType       = "application/json"
	eventStream    = "text/event-stream"
	codeParse      = -32700
	codeRequest    = -32600
	codeMethod     = -32601
	codeInternal   = -32603
	codeConnection = -32000
)

var supportedVersions = []string{latestVersion, "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"}

// Reply is the tab's answer to a call of a tool: a value, or what went wrong (Failed).
type Reply struct {
	Value  json.RawMessage
	Error  string
	Failed bool
}

// Forward sends a call of a tool to the tab at once and gives a way to wait for its answer.
// The calls of one request are sent in their order, as the Worker sends them.
type Forward func(name string, args json.RawMessage) (wait func() Reply)

// Response is what the endpoint answers. Stream: an event stream that stays open and says
// nothing but that it is there (GET), as the SDK's transport keeps one.
type Response struct {
	Status int
	Header [][2]string
	Body   []byte
	Stream bool
}

// Serve answers one request to /mcp of a tab that is sharing.
func Serve(method string, header func(string) string, body []byte, forward Forward) Response {
	switch method {
	case http.MethodPost:
		return post(header, body, forward)
	case http.MethodGet:
		if !strings.Contains(header("Accept"), eventStream) {
			return failure(http.StatusNotAcceptable, codeConnection, "Not Acceptable: Client must accept text/event-stream")
		}
		if refused, ok := checkVersion(header); !ok {
			return refused
		}
		return Response{Status: http.StatusOK, Stream: true, Header: [][2]string{
			{"Content-Type", eventStream},
			{"Cache-Control", "no-cache, no-transform"},
			{"X-Accel-Buffering", "no"},
		}}
	case http.MethodDelete:
		if refused, ok := checkVersion(header); !ok {
			return refused
		}
		return Response{Status: http.StatusOK}
	}
	answer := failure(http.StatusMethodNotAllowed, codeConnection, "Method not allowed.")
	answer.Header = append([][2]string{{"Allow", "GET, POST, DELETE"}}, answer.Header...)
	return answer
}

// KeepAlive is how often an open event stream says that it is there.
const KeepAlive = 15_000 // milliseconds, as the SDK's DEFAULT_SSE_KEEP_ALIVE_MS

func post(header func(string) string, body []byte, forward Forward) Response {
	accept := header("Accept")
	if !strings.Contains(accept, jsonType) || !strings.Contains(accept, eventStream) {
		return failure(http.StatusNotAcceptable, codeConnection, "Not Acceptable: Client must accept both application/json and text/event-stream")
	}
	if !isJSON(header("Content-Type")) {
		return failure(http.StatusUnsupportedMediaType, codeConnection, "Unsupported Media Type: Content-Type must be application/json")
	}
	if len(body) > maxBody {
		return failure(http.StatusRequestEntityTooLarge, codeConnection, fmt.Sprintf("Payload Too Large: Request body must not exceed %d bytes", maxBody))
	}
	var raw json.RawMessage
	if err := json.Unmarshal(body, &raw); err != nil {
		return failure(http.StatusBadRequest, codeParse, "Parse error: Invalid JSON")
	}
	var list []json.RawMessage
	batch := strings.HasPrefix(strings.TrimSpace(string(raw)), "[")
	if batch {
		if err := json.Unmarshal(raw, &list); err != nil {
			return failure(http.StatusBadRequest, codeParse, "Parse error: Invalid JSON")
		}
		if len(list) > maxBatch {
			return failure(http.StatusBadRequest, codeRequest, fmt.Sprintf("Invalid Request: Batch must not exceed %d messages", maxBatch))
		}
	} else {
		list = []json.RawMessage{raw}
	}
	messages := make([]message, 0, len(list))
	for _, item := range list {
		parsed, ok := parseMessage(item)
		if !ok {
			return failure(http.StatusBadRequest, codeParse, "Parse error: Invalid JSON-RPC message")
		}
		messages = append(messages, parsed)
	}
	initializing := slices.ContainsFunc(messages, message.isInitialize)
	if initializing && len(messages) > 1 {
		return failure(http.StatusBadRequest, codeRequest, "Invalid Request: Only one initialization request is allowed")
	}
	if !initializing {
		if refused, ok := checkVersion(header); !ok {
			return refused
		}
	}

	// The calls go out in their order; the answers come back in the order of the requests.
	var waits []func() []byte
	for _, m := range messages {
		if m.kind == kindRequest {
			waits = append(waits, handle(m, forward))
		}
	}
	if len(waits) == 0 {
		// Notifications and answers alone: taken, and nothing to say.
		return Response{Status: http.StatusAccepted}
	}
	answers := make([][]byte, len(waits))
	for i, wait := range waits {
		answers[i] = wait()
	}
	out := answers[0]
	if len(answers) > 1 {
		out = append(append([]byte{'['}, joinJSON(answers)...), ']')
	}
	return Response{Status: http.StatusOK, Header: [][2]string{{"Content-Type", jsonType}}, Body: out}
}

// handle answers one request: the tab is asked now, and the answer is written once it is there.
func handle(m message, forward Forward) func() []byte {
	switch m.method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		if !m.isInitialize() {
			return now(errorOf(m.id, codeInternal, "Invalid initialize request"))
		}
		_ = json.Unmarshal(m.params, &params)
		version := latestVersion
		if slices.Contains(supportedVersions, params.ProtocolVersion) {
			version = params.ProtocolVersion
		}
		return now(resultOf(m.id, ordered{
			{"protocolVersion", version},
			{"capabilities", ordered{{"tools", ordered{{"listChanged", true}}}}},
			{"serverInfo", ordered{{"name", serverName}, {"version", serverVersion}}},
		}))
	case "ping":
		return now(resultOf(m.id, ordered{}))
	case "tools/list":
		if cursor, there := field(m.params, "cursor"); there && !isString(cursor) {
			return now(errorOf(m.id, codeInternal, "Invalid tools/list request"))
		}
		return now(resultOf(m.id, ordered{{"tools", json.RawMessage(catalogue)}}))
	case "tools/call":
		name, okName := field(m.params, "name")
		args, hasArgs := field(m.params, "arguments")
		var tool string
		if !okName || json.Unmarshal(name, &tool) != nil || string(name) == "null" || (hasArgs && !isObject(args)) {
			return now(errorOf(m.id, codeInternal, "Invalid tools/call request"))
		}
		if !toolNames[tool] {
			return now(resultOf(m.id, toolError("MCP error -32602: Tool "+tool+" not found")))
		}
		if !hasArgs {
			args = json.RawMessage(`{}`)
		}
		// The tab checks the arguments against the tool's schema (agentTools.ts), with the
		// words the SDK uses, and says what is wrong as its answer.
		wait := forward(tool, args)
		return func() []byte { return resultOf(m.id, toolResult(tool, wait())) }
	}
	return now(errorOf(m.id, codeMethod, "Method not found"))
}

// toolResult is the tab's answer as the Worker's mcp.ts makes it: a PNG as an image, anything
// else as its JSON in words, and as structured content.
func toolResult(tool string, reply Reply) ordered {
	if reply.Failed {
		return toolError(reply.Error)
	}
	if reply.Value == nil {
		return toolError("Drillgram could not run that tool.")
	}
	if tool == "export_diagram" {
		var fields orderedRaw
		if json.Unmarshal(reply.Value, &fields) == nil {
			if png, ok := fields.take("png_base64"); ok && isString(png) {
				var data string
				_ = json.Unmarshal(png, &data)
				return ordered{
					{"content", []ordered{{{"type", "image"}, {"data", data}, {"mimeType", "image/png"}}}},
					{"structuredContent", fields},
				}
			}
		}
	}
	// As JavaScript writes it again: no space between the parts.
	var text bytes.Buffer
	if err := json.Compact(&text, reply.Value); err != nil {
		return toolError("Drillgram could not run that tool.")
	}
	return ordered{
		{"content", []ordered{{{"type", "text"}, {"text", text.String()}}}},
		{"structuredContent", reply.Value},
	}
}

func toolError(text string) ordered {
	return ordered{{"content", []ordered{{{"type", "text"}, {"text", text}}}}, {"isError", true}}
}

func checkVersion(header func(string) string) (Response, bool) {
	version := header("Mcp-Protocol-Version")
	if version == "" || slices.Contains(supportedVersions, version) {
		return Response{}, true
	}
	return failure(http.StatusBadRequest, codeConnection, fmt.Sprintf("Bad Request: Unsupported protocol version: %s (supported versions: %s)",
		version, strings.Join(supportedVersions, ", "))), false
}

// failure is an answer about the request as a whole: a JSON-RPC error without an id.
func failure(status, code int, text string) Response {
	return Response{Status: status, Header: [][2]string{{"Content-Type", jsonType}}, Body: mustJSON(ordered{
		{"jsonrpc", "2.0"},
		{"error", ordered{{"code", code}, {"message", text}}},
		{"id", nil},
	})}
}

func resultOf(id json.RawMessage, result any) []byte {
	return mustJSON(ordered{{"result", result}, {"jsonrpc", "2.0"}, {"id", id}})
}

func errorOf(id json.RawMessage, code int, text string) []byte {
	return mustJSON(ordered{{"jsonrpc", "2.0"}, {"id", id}, {"error", ordered{{"code", code}, {"message", text}}}})
}

func now(answer []byte) func() []byte { return func() []byte { return answer } }

// isJSON says whether a Content-Type is application/json, parameters aside.
func isJSON(contentType string) bool {
	if contentType == jsonType {
		return true
	}
	if kind, _, err := mime.ParseMediaType(contentType); err == nil {
		return kind == jsonType
	}
	// What the SDK takes of a value it cannot read: the part before the parameters, unless
	// the header came twice (a comma after it).
	essence, rest, _ := strings.Cut(contentType, ";")
	return strings.ToLower(strings.TrimSpace(essence)) == jsonType && !strings.Contains(rest, ",")
}

type kind int

const (
	kindRequest kind = iota
	kindNotification
	kindAnswer
)

// message is a JSON-RPC message, checked as the SDK checks one (JSONRPCMessageSchema).
type message struct {
	kind   kind
	id     json.RawMessage
	method string
	params json.RawMessage
}

func (m message) isInitialize() bool {
	if m.kind != kindRequest || m.method != "initialize" {
		return false
	}
	version, okVersion := field(m.params, "protocolVersion")
	capabilities, okCapabilities := field(m.params, "capabilities")
	client, okClient := field(m.params, "clientInfo")
	if !okVersion || !isString(version) || !okCapabilities || !isObject(capabilities) || !okClient || !isObject(client) {
		return false
	}
	name, okName := field(client, "name")
	clientVersion, okClientVersion := field(client, "version")
	return okName && isString(name) && okClientVersion && isString(clientVersion)
}

func parseMessage(raw json.RawMessage) (message, bool) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || fields == nil {
		return message{}, false
	}
	if version, ok := fields["jsonrpc"]; !ok || string(version) != `"2.0"` {
		return message{}, false
	}
	only := func(allowed ...string) bool {
		for key := range fields {
			if !slices.Contains(allowed, key) {
				return false
			}
		}
		return true
	}
	id, hasID := fields["id"]
	if hasID {
		var ok bool
		if id, ok = requestID(id); !ok {
			return message{}, false
		}
	}
	if rawMethod, ok := fields["method"]; ok {
		var method string
		if json.Unmarshal(rawMethod, &method) != nil || string(rawMethod) == "null" {
			return message{}, false
		}
		params, hasParams := fields["params"]
		if hasParams && !isObject(params) {
			return message{}, false
		}
		if hasID && only("jsonrpc", "id", "method", "params") {
			return message{kind: kindRequest, id: id, method: method, params: params}, true
		}
		if !hasID && only("jsonrpc", "method", "params") {
			return message{kind: kindNotification, method: method, params: params}, true
		}
		return message{}, false
	}
	if result, ok := fields["result"]; ok && hasID && isObject(result) && only("jsonrpc", "id", "result") {
		return message{kind: kindAnswer}, true
	}
	if failed, ok := fields["error"]; ok && only("jsonrpc", "id", "error") {
		code, okCode := field(failed, "code")
		text, okText := field(failed, "message")
		var number float64
		if isObject(failed) && okCode && json.Unmarshal(code, &number) == nil && number == math.Trunc(number) && okText && isString(text) {
			return message{kind: kindAnswer}, true
		}
	}
	return message{}, false
}

// requestID is an id as the SDK takes it, a text or a whole number, written as JavaScript
// writes it again.
func requestID(raw json.RawMessage) (json.RawMessage, bool) {
	if isString(raw) {
		return raw, true
	}
	var number float64
	if json.Unmarshal(raw, &number) != nil || string(raw) == "null" || number != math.Trunc(number) || math.Abs(number) > 1<<53-1 {
		return nil, false
	}
	return json.RawMessage(strconv.FormatInt(int64(number), 10)), true
}

func field(object json.RawMessage, name string) (json.RawMessage, bool) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(object, &fields) != nil {
		return nil, false
	}
	value, ok := fields[name]
	return value, ok
}

func isString(raw json.RawMessage) bool {
	var text string
	return json.Unmarshal(raw, &text) == nil && string(raw) != "null"
}

func isObject(raw json.RawMessage) bool {
	var fields map[string]json.RawMessage
	return json.Unmarshal(raw, &fields) == nil && fields != nil
}

// ordered is a JSON object with its fields in the order given, as the SDK writes them.
type ordered [][2]any

func (o ordered) MarshalJSON() ([]byte, error) {
	out := []byte{'{'}
	for i, pair := range o {
		if i > 0 {
			out = append(out, ',')
		}
		name, err := marshal(pair[0])
		if err != nil {
			return nil, err
		}
		value, err := marshal(pair[1])
		if err != nil {
			return nil, err
		}
		out = append(append(append(out, name...), ':'), value...)
	}
	return append(out, '}'), nil
}

// orderedRaw is a JSON object read with its fields in their order.
type orderedRaw [][2]any

func (o *orderedRaw) UnmarshalJSON(data []byte) error {
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		return fmt.Errorf("not an object")
	}
	for decoder.More() {
		key, err := decoder.Token()
		if err != nil {
			return err
		}
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			return err
		}
		*o = append(*o, [2]any{key, value})
	}
	return nil
}

func (o orderedRaw) MarshalJSON() ([]byte, error) { return ordered(o).MarshalJSON() }

// take removes a field and gives its value.
func (o *orderedRaw) take(name string) (json.RawMessage, bool) {
	for i, pair := range *o {
		if pair[0] == name {
			*o = slices.Delete(*o, i, i+1)
			return pair[1].(json.RawMessage), true
		}
	}
	return nil, false
}

func joinJSON(parts [][]byte) []byte {
	var out []byte
	for i, part := range parts {
		if i > 0 {
			out = append(out, ',')
		}
		out = append(out, part...)
	}
	return out
}

func mustJSON(value any) []byte {
	out, err := marshal(value)
	if err != nil {
		panic(err)
	}
	return out
}

// marshal writes JSON as JavaScript does: "<" stays "<".
func marshal(value any) ([]byte, error) {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(out.Bytes(), []byte{'\n'}), nil
}
