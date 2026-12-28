package gitsync

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"sync"
	"syscall"
	"time"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
)

// The module (packages/sync) in wazero. Its functions and words are said in docs/agents/git.md.

// memoryPages is the most memory an instance may take, in pages of 64 KiB: 1 GiB. Reading a
// repository of 256 MB takes twice that, a log of 32 MB in parts some hundred.
const memoryPages = 16384

// silence is how long a host may say nothing while it is waited for, or take nothing.
var silence = 30 * time.Second

// engine compiles the module once, when it is first needed: that takes a second or more.
type engine struct {
	mu sync.Mutex
	// cache keeps what was compiled on disk, for the next start of the server; nil: it is compiled anew.
	cache  wazero.CompilationCache
	module wazero.CompiledModule
	run    wazero.Runtime
}

func (e *engine) compiled(ctx context.Context) (wazero.Runtime, wazero.CompiledModule, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.module != nil {
		return e.run, e.module, nil
	}
	// That it ends with the context makes it take some four times as long (2 s in place of 0.5 for 2,500
	// changes of 1,000 boxes), and is what holds a file to its time that others made to take hours.
	config := wazero.NewRuntimeConfig().WithMemoryLimitPages(memoryPages).WithCloseOnContextDone(true)
	if e.cache != nil {
		config = config.WithCompilationCache(e.cache)
	}
	run := wazero.NewRuntimeWithConfig(ctx, config)
	if _, err := hostFunctions(run).Instantiate(ctx); err != nil {
		return nil, nil, errors.Join(err, run.Close(ctx))
	}
	module, err := run.CompileModule(ctx, Module())
	if err != nil {
		return nil, nil, errors.Join(err, run.Close(ctx))
	}
	e.run, e.module = run, module
	return run, module, nil
}

func (e *engine) close() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.run != nil {
		_ = e.run.Close(context.Background())
		e.run, e.module = nil, nil
	}
}

type instanceKey struct{}

func of(ctx context.Context) *instance { return ctx.Value(instanceKey{}).(*instance) }

// given is what a function of the module names in its memory; a copy.
func given(module api.Module, at, length uint32) []byte {
	there, ok := module.Memory().Read(at, length)
	if !ok {
		panic("the module names a place outside of its memory")
	}
	return bytes.Clone(there)
}

func hostFunctions(run wazero.Runtime) wazero.HostModuleBuilder {
	return run.NewHostModuleBuilder("host").
		NewFunctionBuilder().WithFunc(func(ctx context.Context, m api.Module, at, length uint32) {
		out, ok := m.Memory().Read(at, length)
		if !ok {
			panic("the module names a place outside of its memory")
		}
		of(ctx).out.Write(out)
	}).Export("send").
		NewFunctionBuilder().WithFunc(func(ctx context.Context, m api.Module, at, length uint32) {
		of(ctx).toSign = given(m, at, length)
	}).Export("sign").
		NewFunctionBuilder().WithFunc(func(ctx context.Context, m api.Module, at, length uint32) {
		of(ctx).answer = given(m, at, length)
	}).Export("answer").
		NewFunctionBuilder().WithFunc(func(ctx context.Context) float64 {
		return float64(time.Since(of(ctx).began).Microseconds()) / 1000
	}).Export("now").
		NewFunctionBuilder().WithFunc(func(_ context.Context, m api.Module, at, length uint32) {
		place, ok := m.Memory().Read(at, length)
		if !ok {
			panic("the module names a place outside of its memory")
		}
		_, _ = rand.Read(place)
	}).Export("random")
}

// instance is the module at work for one sync: one connection, one thing at a time.
type instance struct {
	ctx    context.Context
	module api.Module
	began  time.Time
	key    ed25519.PrivateKey
	conn   net.Conn
	came   chan []byte
	out    bytes.Buffer
	toSign []byte
	answer []byte
}

// start gives an instance that lives until close or the end of the context.
func (e *engine) start(ctx context.Context) (*instance, error) {
	run, module, err := e.compiled(context.WithoutCancel(ctx))
	if err != nil {
		return nil, err
	}
	i := &instance{began: time.Now()}
	i.ctx = context.WithValue(ctx, instanceKey{}, i)
	if i.module, err = run.InstantiateModule(i.ctx, module, wazero.NewModuleConfig().WithName("").WithStartFunctions()); err != nil {
		return nil, err
	}
	if _, err := i.call("start"); err != nil {
		i.close()
		return nil, err
	}
	return i, nil
}

func (i *instance) close() {
	if i.conn != nil {
		_ = i.conn.Close()
	}
	_ = i.module.Close(context.WithoutCancel(i.ctx))
}

func (i *instance) call(name string, words ...uint64) (uint64, error) {
	said, err := i.module.ExportedFunction(name).Call(i.ctx, words...)
	if err != nil {
		if i.ctx.Err() != nil {
			return 0, context.Cause(i.ctx)
		}
		return 0, fmt.Errorf("the module in %s: %w", name, err)
	}
	if len(said) == 0 {
		return 0, nil
	}
	return said[0], nil
}

// give calls a function with bytes, which it takes over.
func (i *instance) give(name string, all []byte) (uint64, error) {
	at, err := i.call("room", uint64(len(all)))
	if err != nil {
		return 0, err
	}
	if !i.module.Memory().Write(uint32(at), all) {
		return 0, errors.New("the module gave no room")
	}
	return i.call(name, at, uint64(len(all)))
}

// rule asks one of the three functions of the core, in JSON.
func (i *instance) rule(name string, asked, answer any) error {
	var text bytes.Buffer
	// Not "<" as \u003c: what is asked is as large as the log.
	encoder := json.NewEncoder(&text)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(asked); err != nil {
		return err
	}
	where, err := i.give(name, text.Bytes())
	if err != nil {
		return err
	}
	at, length := uint32(where>>32), uint32(where)
	said, ok := i.module.Memory().Read(at, length)
	if !ok {
		return errors.New("the module named no answer")
	}
	// It copies what it keeps.
	if err := json.Unmarshal(said, answer); err != nil {
		return fmt.Errorf("the answer to %s: %w", name, err)
	}
	_, err = i.call("free", uint64(at), uint64(length))
	return err
}

// dial connects the instance with a host.
func (i *instance) dial(dialer *net.Dialer, address string) error {
	conn, err := dialer.DialContext(i.ctx, "tcp", address)
	if err != nil {
		if errors.Is(err, errPrivate) {
			return fails("private", "")
		}
		return fails("noAnswer", whyNot(err))
	}
	i.conn, i.came = conn, make(chan []byte, 16)
	go func() {
		defer close(i.came)
		for {
			some := make([]byte, 32<<10)
			n, err := conn.Read(some)
			if n > 0 {
				select {
				case i.came <- some[:n]:
				case <-i.ctx.Done():
					return
				}
			}
			if err != nil {
				return
			}
		}
	}()
	return nil
}

// whyNot is why a host was not reached, without what an error tells of the network the server is in.
func whyNot(err error) string {
	var name *net.DNSError
	var system syscall.Errno
	switch {
	case errors.As(err, &name) && name.IsNotFound:
		return "There is no host of this name."
	case errors.As(err, &system):
		return system.Error()
	}
	return ""
}

// git asks the git client a question and works until its answer: the words of it, or what failed.
func (i *instance) git(words ...string) ([]string, error) {
	var question []byte
	for _, word := range words {
		question = append(binary.LittleEndian.AppendUint32(question, uint32(len(word))), word...)
	}
	i.answer = nil
	if _, err := i.give("ask", question); err != nil {
		return nil, err
	}
	waits := time.NewTimer(silence)
	defer waits.Stop()
	for {
		if _, err := i.call("poll"); err != nil {
			return nil, err
		}
		if err := i.send(); err != nil {
			return nil, err
		}
		if i.toSign != nil {
			signature := ed25519.Sign(i.key, i.toSign)
			i.toSign = nil
			if _, err := i.give("signed", signature); err != nil {
				return nil, err
			}
			continue
		}
		if i.answer != nil {
			return answered(i.answer)
		}
		waits.Reset(silence)
		select {
		case some, more := <-i.came:
			if !more {
				i.came = nil // Its end is said once.
				some = nil
			}
			if _, err := i.give("incoming", some); err != nil {
				return nil, err
			}
		case <-waits.C:
			return nil, fails("noAnswer", "")
		case <-i.ctx.Done():
			if errors.Is(i.ctx.Err(), context.DeadlineExceeded) {
				return nil, fails("noAnswer", "")
			}
			return nil, context.Cause(i.ctx)
		}
	}
}

func (i *instance) send() error {
	if i.out.Len() == 0 {
		return nil
	}
	defer i.out.Reset()
	if i.conn == nil {
		return errors.New("the module sends, and is not connected")
	}
	// What it did not take: the connection's end is read, with why.
	_ = i.conn.SetWriteDeadline(time.Now().Add(silence))
	if _, err := i.conn.Write(i.out.Bytes()); err != nil && errors.Is(err, os.ErrDeadlineExceeded) {
		return fails("noAnswer", "")
	}
	return nil
}

// answered reads an answer of the git client: the word it begins with says whether something failed.
func answered(answer []byte) ([]string, error) {
	var words []string
	for rest := answer; len(rest) > 0; {
		// A panic would end the server, whatever the module says.
		if len(rest) < 4 || uint64(binary.LittleEndian.Uint32(rest)) > uint64(len(rest)-4) {
			return nil, fmt.Errorf("the git client: an answer of %d bytes that ends in the middle of a word", len(answer))
		}
		end := 4 + int(binary.LittleEndian.Uint32(rest))
		words = append(words, string(rest[4:end]))
		rest = rest[end:]
	}
	word := func(at int) string {
		if at < len(words) {
			return words[at]
		}
		return ""
	}
	if few := map[string]int{"tip": 2, "fetched": 3, "done": 2}[word(0)]; len(words) < few || word(0) == "fetched" && word(2) != "none" && len(words) < 4 {
		return nil, unasked(words)
	}
	switch word(0) {
	case "connected", "tip", "fetched", "done", "same", "movedOn", "closed":
		return words, nil
	case "refused":
		return nil, fails("refused", word(1)+" "+word(2))
	case "hostKey":
		return nil, &Failure{Code: "hostKey", OtherHostKey: fit(word(1))}
	case "connection":
		return nil, fails("noAnswer", word(1))
	case "ended":
		return nil, fails("noRepository", word(1))
	case "notLetIn", "noBranch", "notAFile", "submodule", "tooLarge", "unsure", "git":
		return nil, fails(word(0), word(1))
	default:
		return nil, unasked(words)
	}
}

// unasked is what the git client says to a question that is none: "name" and which one of a place
// is no name, or "misuse". To a person it says nothing: names were checked, the rest is a fault here.
type unasked []string

func (u unasked) Error() string { return fmt.Sprintf("the git client: %q", []string(u)) }

// wrongName asks which name of a place the git client does not take: "repository", "branch",
// "file" or none. Not connected, it looks at the names and no further.
func (i *instance) wrongName(repository, branch, file string) (string, error) {
	_, err := i.git("tip", repository, branch, file)
	var said unasked
	switch {
	case errors.As(err, &said) && len(said) > 1 && said[0] == "name":
		return said[1], nil
	case errors.As(err, &said) && said[0] == "misuse":
		return "", nil
	case err == nil:
		err = errors.New("the git client answered without a host")
	}
	return "", err
}
