// Package gitsync keeps a workspace in a git repository as well: what the server has and what the
// repository has are brought together, both ways.
package gitsync

import "embed"

// built holds the module once it is built (packages/sync), and else a file that says so: Go
// takes in a folder that has a file, so the server compiles without the module.
//
//go:embed module
var built embed.FS

// Module is the WebAssembly module with the rule that brings two logs together and the git
// client; none in a server that was compiled without it, which keeps no workspace in git.
func Module() []byte {
	module, err := built.ReadFile("module/drillgram_sync.wasm")
	if err != nil {
		return nil
	}
	return module
}
