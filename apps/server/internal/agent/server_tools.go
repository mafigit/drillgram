package agent

import _ "embed"

// The tools the server has by itself, for an agent that comes with an access token (J201). A tab has
// one workspace open and needs none of them.
//
//go:embed server_tools.json
var serverCatalogue []byte

// ServerTools are the tools an agent with an access token is offered.
var ServerTools = NewTools(serverCatalogue)
