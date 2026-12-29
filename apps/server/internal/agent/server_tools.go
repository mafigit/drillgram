package agent

import (
	_ "embed"
	"encoding/json"
	"slices"
	"strings"
)

// The tools the server has by itself, for an agent that comes with an access token (J201). A tab has
// one workspace open and needs none of them.
//
//go:embed server_tools.json
var serverCatalogue []byte

// Those of a tab's tools that the server runs too: they read, and need nothing that only a browser has.
var reading = []string{
	"read_diagram", "read_workspace", "read_model_graph", "find_usages", "read_dependency_matrix", "read_requirements",
	"open_view", "where_box_lands", "compare_with_compose", "export_diagram", "read_comments", "list_decisions",
	"read_decision", "check_diagram", "read_history", "check_constraints",
}

// ServerTools are the tools an agent with an access token is offered.
var ServerTools = NewTools(serverList())

// whichDiagram is the argument each of them has besides its own.
var whichDiagram = json.RawMessage(`{"type":"string","minLength":1,"maxLength":2000,"description":"The workspace and the view to work in: diagram as open_workspace or open_view answered it."}`)

func serverList() []byte {
	var own, tabs []orderedRaw
	for list, into := range map[*[]byte]*[]orderedRaw{&serverCatalogue: &own, &catalogue: &tabs} {
		if err := json.Unmarshal(*list, into); err != nil {
			panic("a list of tools: " + err.Error())
		}
	}
	for _, tool := range tabs {
		if slices.Contains(reading, textOf(tool.get("name"))) {
			own = append(own, onTheServer(tool))
		}
	}
	return mustJSON(own)
}

// onTheServer is a tab's tool as the server offers it: told which diagram, and without the picture that
// only a browser paints.
func onTheServer(tool orderedRaw) orderedRaw {
	schema := objectOf(tool.get("inputSchema"))
	properties := append(orderedRaw{{"diagram", whichDiagram}}, objectOf(schema.get("properties"))...)
	required := []string{"diagram"}
	if list := schema.get("required"); list != nil {
		var more []string
		_ = json.Unmarshal(list, &more)
		required = append(required, more...)
	}
	switch textOf(tool.get("name")) {
	case "export_diagram":
		properties.set("format", json.RawMessage(strings.Replace(string(properties.get("format")), `"png",`, "", 1)))
		tool.set("description", mustJSON(strings.Replace(textOf(tool.get("description")), "SysML v2, SVG, or a PNG image", "SysML v2 or SVG", 1)))
	case "open_view":
		tool.set("description", mustJSON(textOf(tool.get("description"))+" Answers diagram: give it to the tools that are to work in that view. Opening moves nobody's screen."))
		tool.set("annotations", json.RawMessage(`{"readOnlyHint":true,"destructiveHint":false,"openWorldHint":false}`))
	}
	schema.set("properties", mustJSON(properties))
	schema.set("required", mustJSON(required))
	tool.set("inputSchema", mustJSON(schema))
	return tool
}

func textOf(raw json.RawMessage) (text string) {
	_ = json.Unmarshal(raw, &text)
	return text
}

func objectOf(raw json.RawMessage) (object orderedRaw) {
	if raw != nil {
		_ = json.Unmarshal(raw, &object)
	}
	return object
}

// get is a field of an object; nil when it has none of that name.
func (o orderedRaw) get(name string) json.RawMessage {
	for _, pair := range o {
		if pair[0] == name {
			return pair[1].(json.RawMessage)
		}
	}
	return nil
}

// set gives a field another value, or adds it.
func (o *orderedRaw) set(name string, value json.RawMessage) {
	for i, pair := range *o {
		if pair[0] == name {
			(*o)[i][1] = value
			return
		}
	}
	*o = append(*o, [2]any{name, value})
}
