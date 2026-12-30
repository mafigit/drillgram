// Package agent is the relay between an agent's MCP client and the browser tab that shares its
// workspace with it (J7), as the Cloudflare Worker of the app without a server has it
// (apps/web/worker/: index.ts, agentSession.ts and mcp.ts, which runs the MCP SDK). The same
// tab talks to either: what it is sent and what it answers are
// `apps/web/src/lib/agentProtocol.ts`.
//
// This file is the MCP side: Streamable HTTP without sessions of its own, every answer as
// JSON. MCP 2026-07-28 (modern.go) as the SDK's createMcpHandler answers it; the 2025
// revisions, with their initialize, as its transport does with `enableJsonResponse` and no
// session ids. What an answer says is held to the Worker's by the cases in
// internal/api/testdata/mcp.json, which the tests of both play.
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

// Tools are what an agent is offered: the list as it is sent, and the names in it.
type Tools struct {
	list  json.RawMessage
	names map[string]bool
}

// TabTools are the tools a tab that shares runs.
var TabTools = NewTools(catalogue)

// NewTools reads a list of tools as MCP writes one. It is built into the server: one that cannot be
// read ends it at its start. known are tools that are not offered, of which forward says why in words: what a
// client read elsewhere it may call all the same.
func NewTools(list []byte, known ...string) *Tools {
	var tools []struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(list, &tools); err != nil {
		panic("a list of tools: " + err.Error())
	}
	names := map[string]bool{}
	for _, tool := range tools {
		names[tool.Name] = true
	}
	for _, name := range known {
		names[name] = true
	}
	return &Tools{list: list, names: names}
}

// What the MCP SDK the Worker runs says of itself and of the 2025 versions of the protocol.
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
	// Picture is a PNG beside the value, where the server made one.
	Picture *Picture
}

// Picture is a PNG in base64, in parts, which are sent as they are: a large one is in memory once.
type Picture struct {
	Base64 [][]byte
	// Words are for the model to read beside it; "" for none.
	Words string
	// Sent is called once it is sent, or cannot be.
	Sent func()
}

// Forward sends a call of a tool to the tab at once and gives a way to wait for its answer.
// The calls of one request are sent in their order, as the Worker sends them.
type Forward func(name string, args json.RawMessage) (wait func() Reply)

// Response is what the endpoint answers. Stream: an event stream that stays open and, after
// Body, says nothing but that it is there, as the SDK keeps one.
type Response struct {
	Status int
	Header [][2]string
	Body   []byte
	Stream bool
	// Parts, where there are any, are the body in place of Body; Sent is called once they are sent, or cannot be.
	Parts [][]byte
	Sent  func()
}

// Serve answers one request to /mcp of an agent that is offered these tools, which forward runs.
func Serve(method string, header func(string) string, body []byte, tools *Tools, forward Forward) Response {
	if method != http.MethodPost {
		// 2026-07-28 has no stream of its own and no session to end.
		if version := standardHeaders(header).version; version != "" && isModern(version) {
			answer := failure(http.StatusMethodNotAllowed, codeConnection, "Method not allowed.")
			answer.Header = append([][2]string{{"Allow", "POST"}}, answer.Header...)
			return answer
		}
	}
	switch method {
	case http.MethodPost:
		return post(header, body, tools, forward)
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

// post answers a POST in the revision it speaks. What is no JSON goes the way of the 2025
// revisions.
func post(header func(string) string, body []byte, tools *Tools, forward Forward) Response {
	if len(body) > maxBody {
		if !isJSON(header("Content-Type")) {
			return failure(http.StatusUnsupportedMediaType, codeConnection, "Unsupported Media Type: Content-Type must be application/json")
		}
		return failure(http.StatusRequestEntityTooLarge, codeConnection, fmt.Sprintf("Payload Too Large: Request body must not exceed %d bytes", maxBody))
	}
	var raw json.RawMessage
	if len(body) == 0 || json.Unmarshal(body, &raw) != nil {
		return postLegacy(header, body, tools, forward)
	}
	h := standardHeaders(header)
	r := classify(h, raw)
	if r.kind == routeLegacy {
		return postLegacy(header, body, tools, forward)
	}
	if !isJSON(header("Content-Type")) {
		return failure(http.StatusUnsupportedMediaType, codeConnection, "Unsupported Media Type: Content-Type must be application/json")
	}
	if r.kind == routeReject {
		return r.refusal
	}
	return serveModern(r, h, tools, forward)
}

func postLegacy(header func(string) string, body []byte, tools *Tools, forward Forward) Response {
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
	var waits []func() said
	for _, m := range messages {
		if m.kind == kindRequest {
			waits = append(waits, handle(m, tools, forward))
		}
	}
	if len(waits) == 0 {
		// Notifications and answers alone: taken, and nothing to say.
		return Response{Status: http.StatusAccepted}
	}
	if len(waits) == 1 {
		return waits[0]().response()
	}
	var all said
	before := []byte{'['}
	for _, wait := range waits {
		one := wait()
		all.parts, all.sent = append(append(all.parts, before), one.parts...), append(all.sent, one.sent...)
		before = []byte{','}
	}
	all.parts = append(all.parts, []byte{']'})
	return all.response()
}

// said is an answer in parts, and what is to be called once they are sent.
type said struct {
	parts [][]byte
	sent  []func()
}

func (s said) response() Response {
	response := Response{Status: http.StatusOK, Header: [][2]string{{"Content-Type", jsonType}}}
	if s.sent == nil {
		response.Body = bytes.Join(s.parts, nil)
		return response
	}
	response.Parts = s.parts
	response.Sent = func() {
		for _, sent := range s.sent {
			sent()
		}
	}
	return response
}

// hole is where a picture goes in an answer. Nothing stands before it that anybody else wrote.
const hole = `"\u0000picture"`

// with gives an answer with a reply's picture in its place.
func with(reply Reply, answer []byte) said {
	if reply.Picture == nil {
		return said{parts: [][]byte{answer}}
	}
	before, after, _ := bytes.Cut(answer, []byte(hole))
	parts := [][]byte{append(before[:len(before):len(before)], '"')}
	parts = append(parts, reply.Picture.Base64...)
	return said{parts: append(parts, []byte{'"'}, after), sent: []func(){reply.Picture.Sent}}
}

// handle answers one request: the tab is asked now, and the answer is written once it is there.
func handle(m message, tools *Tools, forward Forward) func() said {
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
			return now(errorOf(m.id, codeInternal, zodIssues(typeIssue("string", []string{"params", "cursor"}, cursor))))
		}
		return now(resultOf(m.id, ordered{{"tools", tools.list}}))
	case "tools/call":
		tool, args, refused := toolCall(m, tools)
		if refused != nil {
			return now(refused)
		}
		// The tab checks the arguments against the tool's schema (agentTools.ts), with the
		// words the SDK uses, and says what is wrong as its answer.
		wait := forward(tool, args)
		return func() said {
			reply := wait()
			return with(reply, resultOf(m.id, toolResult(tool, reply)))
		}
	}
	return now(errorOf(m.id, codeMethod, "Method not found"))
}

// toolCall reads the tool a call names and its arguments, or answers what is wrong with it.
func toolCall(m message, tools *Tools) (tool string, args json.RawMessage, refused []byte) {
	name, _ := field(m.params, "name")
	args, hasArgs := field(m.params, "arguments")
	var issues []string
	if !isString(name) {
		issues = append(issues, typeIssue("string", []string{"params", "name"}, name))
	}
	if hasArgs && !isObject(args) {
		issues = append(issues, typeIssue("record", []string{"params", "arguments"}, args))
	}
	if len(issues) > 0 {
		return "", nil, errorOf(m.id, codeParams, "Invalid tools/call request: "+zodIssues(issues...))
	}
	_ = json.Unmarshal(name, &tool)
	if !tools.names[tool] {
		return "", nil, errorOf(m.id, codeParams, "Tool "+tool+" not found")
	}
	if !hasArgs {
		args = json.RawMessage(`{}`)
	}
	return tool, args, nil
}

// typeIssue is a value of the wrong type as zod says it, one issue of zodIssues.
func typeIssue(want string, path []string, raw json.RawMessage) string {
	quoted := make([]string, len(path))
	for i, step := range path {
		quoted[i] = "      " + string(mustJSON(step))
	}
	return fmt.Sprintf("  {\n    \"expected\": %s,\n    \"code\": \"invalid_type\",\n    \"path\": [\n%s\n    ],\n    \"message\": %s\n  }",
		mustJSON(want), strings.Join(quoted, ",\n"), mustJSON(expected(want, raw)))
}

// zodIssues is a list of issues as zod's error writes it: JSON with two spaces.
func zodIssues(issues ...string) string {
	return "[\n" + strings.Join(issues, ",\n") + "\n]"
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
	if reply.Picture != nil {
		content := []ordered{{{"type", "image"}, {"data", json.RawMessage(hole)}, {"mimeType", "image/png"}}}
		if reply.Picture.Words != "" {
			content = append(content, ordered{{"type", "text"}, {"text", reply.Picture.Words}})
		}
		return ordered{{"content", content}, {"structuredContent", reply.Value}}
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

func now(answer []byte) func() said { return func() said { return said{parts: [][]byte{answer}} } }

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
