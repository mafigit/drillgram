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

// NeedsATab are those of a tab's tools that the server does not run: the courses are a reader's at a screen.
var NeedsATab = []string{
	"list_tutorials", "start_tutorial", "tutorial_status", "check_tutorial_step", "solve_tutorial_step", "load_tutorial_checkpoint",
}

// readingTools and changingTools are the rest of them, by name: those that change nothing, and the others.
var readingTools, changingTools = sorted()

// ReadingTools are the tools an agent is offered whose access token only reads, ChangingTools those of one
// that may change. Each knows the others by name, to say in words why it does not run them.
var (
	ReadingTools  = NewTools(serverList(readingTools), slices.Concat(changingTools, NeedsATab)...)
	ChangingTools = NewTools(serverList(slices.Concat(readingTools, changingTools)), NeedsATab...)
)

// Changes says whether a tool is one that changes a workspace.
func Changes(tool string) bool { return slices.Contains(changingTools, tool) }

func sorted() (reading, changing []string) {
	var tabs []struct {
		Name        string `json:"name"`
		Annotations struct {
			ReadOnlyHint bool `json:"readOnlyHint"`
		} `json:"annotations"`
	}
	if err := json.Unmarshal(catalogue, &tabs); err != nil {
		panic("a list of tools: " + err.Error())
	}
	for _, tool := range tabs {
		switch {
		case slices.Contains(NeedsATab, tool.Name):
		// It moves the reader, and changes something only where a node is opened the first time.
		case tool.Annotations.ReadOnlyHint, tool.Name == "open_view":
			reading = append(reading, tool.Name)
		default:
			changing = append(changing, tool.Name)
		}
	}
	return reading, changing
}

// whichDiagram is the argument each of them has besides its own.
var whichDiagram = json.RawMessage(`{"type":"string","minLength":1,"maxLength":2000,"description":"The workspace and the view to work in: diagram as open_workspace or open_view answered it."}`)

// pictureSize is how large export_diagram paints a PNG (internal/paint/size.go).
var pictureSize = json.RawMessage(`{"type":"string","enum":["model","full"],"description":"For png alone. model, as without it: at most 2,576 pixels a side and about 3.7 million in all, which is what a model sees of a picture; a larger one is made smaller before it looks. full: as the app exports it, twice the diagram's size, at most 16 million pixels, for a file that a person opens."}`)

func serverList(offered []string) []byte {
	var own, tabs []orderedRaw
	for list, into := range map[*[]byte]*[]orderedRaw{&serverCatalogue: &own, &catalogue: &tabs} {
		if err := json.Unmarshal(*list, into); err != nil {
			panic("a list of tools: " + err.Error())
		}
	}
	for _, tool := range tabs {
		if slices.Contains(offered, textOf(tool.get("name"))) {
			own = append(own, onTheServer(tool))
		}
	}
	return mustJSON(own)
}

// onTheServer is a tab's tool as the server offers it: told which diagram, and how large it paints
// a picture.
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
		properties.set("size", pictureSize)
		tool.set("description", mustJSON(textOf(tool.get("description"))+" A PNG comes as an image, as large as a model sees one: read_diagram says what is too small to read in it."))
	case "search_icons":
		tool.set("description", mustJSON(strings.Replace(textOf(tool.get("description")), "the custom sets of the user's libraries (this browser's, the space's). Each says where it is (app, workspace, browser or space)", "the custom sets of the library of the workspace's space, where the user is a member of that. Each says where it is (app, workspace or space). A library that only the user's browser holds is not among them", 1)))
	case "arrange_diagram":
		tool.set("description", mustJSON(strings.Replace(textOf(tool.get("description")), "; without it, the user's choice in the editor", "", 1)))
	case "move_history":
		tool.set("description", mustJSON("Undo or redo the newest change, or go to a position of the history (0 is the initial workspace), as far as you made every change on the way yourself, with this access token. What somebody else changed is not taken back: ask the user, or change it with the other tools."))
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
