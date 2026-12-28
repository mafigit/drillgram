// Package testgit gives a test a git host of its own: an SSH server of 127.0.0.1 on a free port,
// and behind it this machine's git, on a repository in a folder of the test. Its keys are made for
// the test and go with it.
package testgit

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"golang.org/x/crypto/ssh"
)

// Host is a git host with one repository.
type Host struct {
	t        testing.TB
	port     int
	folder   string
	Path     string
	mu       sync.Mutex
	key      ssh.Signer
	allowed  map[string]bool
	commands []string
	before   func(command string)
	clones   int
}

// New starts a host with an empty repository, which lets nobody in yet.
func New(t testing.TB) *Host {
	t.Helper()
	h := &Host{t: t, folder: t.TempDir(), allowed: map[string]bool{}}
	h.Path = filepath.Join(h.folder, "diagrams.git")
	h.git(h.folder, "init", "--quiet", "--bare", "--initial-branch=main", h.Path)
	h.ChangeKey()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	h.port = listener.Addr().(*net.TCPAddr).Port
	var serving sync.WaitGroup
	t.Cleanup(func() {
		_ = listener.Close()
		serving.Wait()
	})
	serving.Go(func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			serving.Go(func() { h.serve(conn) })
		}
	})
	return h
}

// Address is the SSH address of the repository.
func (h *Host) Address() string { return fmt.Sprintf("ssh://git@127.0.0.1:%d%s", h.port, h.Path) }

// Fingerprint is that of the host's key.
func (h *Host) Fingerprint() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return ssh.FingerprintSHA256(h.key.PublicKey())
}

// ChangeKey gives the host another key.
func (h *Host) ChangeKey() {
	h.t.Helper()
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		h.t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(private)
	if err != nil {
		h.t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.key = signer
}

// LetIn lets a key in, given as the line of an authorized_keys file.
func (h *Host) LetIn(line string) {
	h.t.Helper()
	key, _, _, _, err := ssh.ParseAuthorizedKey([]byte(line))
	if err != nil {
		h.t.Fatalf("no public key: %v: %q", err, line)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.allowed[string(key.Marshal())] = true
}

// Before is called before a command of git runs: "git-upload-pack" or "git-receive-pack".
func (h *Host) Before(does func(command string)) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.before = does
}

// Commands are those of git that ran since they were asked for last.
func (h *Host) Commands() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	ran := h.commands
	h.commands = nil
	return ran
}

func (h *Host) serve(conn net.Conn) {
	defer conn.Close()
	config := &ssh.ServerConfig{PublicKeyCallback: func(_ ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
		h.mu.Lock()
		defer h.mu.Unlock()
		if !h.allowed[string(key.Marshal())] {
			return nil, fmt.Errorf("not let in")
		}
		return nil, nil
	}}
	h.mu.Lock()
	config.AddHostKey(h.key)
	h.mu.Unlock()
	_, channels, requests, err := ssh.NewServerConn(conn, config)
	if err != nil {
		return
	}
	go ssh.DiscardRequests(requests)
	for asked := range channels {
		channel, requests, err := asked.Accept()
		if err != nil {
			return
		}
		h.run(channel, requests)
	}
}

func (h *Host) run(channel ssh.Channel, requests <-chan *ssh.Request) {
	defer channel.Close()
	environment := environment()
	for request := range requests {
		var said struct{ Command string }
		if request.Type != "exec" || ssh.Unmarshal(request.Payload, &said) != nil {
			var pair struct{ Name, Value string }
			if request.Type == "env" && ssh.Unmarshal(request.Payload, &pair) == nil && pair.Name == "GIT_PROTOCOL" {
				environment = append(environment, "GIT_PROTOCOL="+pair.Value)
			}
			_ = request.Reply(request.Type == "env", nil)
			continue
		}
		_ = request.Reply(true, nil)
		name, path, _ := strings.Cut(said.Command, " ")
		h.mu.Lock()
		h.commands = append(h.commands, name)
		before := h.before
		h.mu.Unlock()
		if before != nil {
			before(name)
		}
		status := struct{ Status uint32 }{}
		if (name != "git-upload-pack" && name != "git-receive-pack") || strings.Trim(path, "'") != h.Path {
			_, _ = io.WriteString(channel.Stderr(), "no such repository: "+path)
			status.Status = 128
		} else {
			command := exec.Command("git", strings.TrimPrefix(name, "git-"), h.Path)
			command.Env, command.Stdout, command.Stderr = environment, channel, channel.Stderr()
			// Not command.Stdin: Wait would wait for the other side to end it.
			in, err := command.StdinPipe()
			if err == nil {
				err = command.Start()
			}
			if err != nil {
				return
			}
			go func() {
				_, _ = io.Copy(in, channel)
				_ = in.Close()
			}()
			if command.Wait() != nil {
				status.Status = 1
			}
		}
		_, _ = channel.SendRequest("exit-status", false, ssh.Marshal(status))
		return
	}
}

// environment is git as nobody's: none of the machine's settings.
func environment() []string {
	return append(os.Environ(), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull,
		"GIT_AUTHOR_NAME=Ben", "GIT_AUTHOR_EMAIL=ben@example.org", "GIT_COMMITTER_NAME=Ben", "GIT_COMMITTER_EMAIL=ben@example.org")
}

func (h *Host) git(folder string, words ...string) string {
	h.t.Helper()
	command := exec.Command("git", words...)
	command.Dir, command.Env = folder, environment()
	var said bytes.Buffer
	command.Stderr = &said
	out, err := command.Output()
	if err != nil {
		h.t.Fatalf("git %s: %v: %s", strings.Join(words, " "), err, said.String())
	}
	return string(out)
}

// Commits is how many commits the repository has.
func (h *Host) Commits() int {
	h.t.Helper()
	return len(strings.Fields(h.git(h.Path, "rev-list", "--branches")))
}

// Tip is the newest commit of the branch; Last says of it what a format of git's asks.
func (h *Host) Tip() string {
	h.t.Helper()
	return strings.TrimSpace(h.git(h.Path, "rev-parse", "main"))
}

func (h *Host) Last(format string) string {
	h.t.Helper()
	return strings.TrimSpace(h.git(h.Path, "log", "-1", "--format="+format, "main"))
}

// Read is a file at the tip of the branch.
func (h *Host) Read(file string) string { h.t.Helper(); return h.git(h.Path, "show", "main:"+file) }

// Commit is what somebody who works with git alone does: takes the newest commit, writes a file anew
// ("" takes it away) and pushes that.
func (h *Host) Commit(file string, change func(text string) string) {
	h.t.Helper()
	h.mu.Lock()
	h.clones++
	copied := filepath.Join(h.folder, fmt.Sprintf("clone-%d", h.clones))
	h.mu.Unlock()
	h.git(h.folder, "clone", "--quiet", h.Path, copied)
	at := filepath.Join(copied, file)
	was, _ := os.ReadFile(at)
	if now := change(string(was)); now == "" {
		h.git(copied, "rm", "--quiet", file)
	} else {
		if err := os.WriteFile(at, []byte(now), 0o600); err != nil {
			h.t.Fatal(err)
		}
		h.git(copied, "add", file)
	}
	h.git(copied, "commit", "--quiet", "-m", "Change "+file)
	h.git(copied, "push", "--quiet", "origin", "HEAD:main")
}

// Hook puts a hook of git into the repository: a script of sh.
func (h *Host) Hook(name, script string) {
	h.t.Helper()
	if err := os.WriteFile(filepath.Join(h.Path, "hooks", name), []byte("#!/bin/sh\n"+script), 0o700); err != nil {
		h.t.Fatal(err)
	}
}
