package gitsync_test

import (
	"bytes"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/gitsync"
)

func TestTheModuleIsInTheServer(t *testing.T) {
	if !bytes.HasPrefix(gitsync.Module(), []byte("\x00asm")) {
		t.Fatal("the module is not there: packages/sync/bin/build makes it, or, without clang, docker build as it says")
	}
}

// Who set the secret counts on it: a server that cannot keep a workspace in git says so at the start.
func TestASecretInAServerWithoutTheModuleIsRefused(t *testing.T) {
	on := config.Git{Secret: make([]byte, 32)}
	if err := gitsync.Ready(on, nil); err == nil {
		t.Fatal("a server without the module started")
	}
	for name, err := range map[string]error{"with the module": gitsync.Ready(on, []byte("\x00asm")), "without a secret": gitsync.Ready(config.Git{}, nil)} {
		if err != nil {
			t.Fatalf("a server %s did not start: %v", name, err)
		}
	}
}
