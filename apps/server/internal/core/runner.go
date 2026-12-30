// Package core runs a tool of an agent on a workspace's log (J201), with Drillgram's core
// (packages/core) as a WebAssembly module in wazero: the same code the apps edit with.
package core

import (
	"bytes"
	"cmp"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/tetratelabs/wazero/experimental"
)

// built holds the module once it is built, and else a file that says so: Go takes in a folder that has
// a file, so the server compiles without the module.
//
//go:embed module
var built embed.FS

func module() []byte {
	module, err := built.ReadFile("module/drillgram_core.wasm")
	if err != nil {
		return nil
	}
	return module
}

// atOnce is how many calls run at a time, for everybody together.
const atOnce = 2

// Limits is what a call is held to, so that no person, workspace or call holds up the server.
type Limits struct {
	// Wait is how long a call waits for its turn, Timeout how long it may take then.
	Wait    time.Duration
	Timeout time.Duration
}

var (
	// ErrBusy: others had their turn all the time.
	ErrBusy = errors.New("the core is busy")
	// ErrTooLong: the call took longer than it may.
	ErrTooLong = errors.New("the core took too long")
	// ErrNoModule: this server was built without the core.
	ErrNoModule = errors.New("this server was built without the core (packages/core/bin/build server)")
	// ErrUnread: the log holds what this version of the core does not know.
	ErrUnread = errors.New("the log cannot be read")
	// ErrNoRoom: it needs more memory than a call may take, which is memoryBytes.
	ErrNoRoom = errors.New("the core has no room for it")
)

// Runner runs tools. One call has a memory of its own, which goes with it: nothing of one workspace is
// there when the next one is read.
type Runner struct {
	limits Limits
	slots  chan struct{}

	mu     sync.Mutex
	people map[string]*person
}

// person is somebody with calls under way or waiting: one at a time has the slot.
type person struct {
	slot  chan struct{}
	calls int
}

func New(limits Limits) *Runner {
	return &Runner{limits: limits, slots: make(chan struct{}, atOnce), people: map[string]*person{}}
}

// turn waits for a person's turn: first for their own calls, then for everybody's, so that the calls of
// one do not stand in the way of the others. done ends it.
func (r *Runner) turn(ctx context.Context, who string) (done func(), err error) {
	ctx, cancel := context.WithTimeout(ctx, r.limits.Wait)
	defer cancel()
	r.mu.Lock()
	p := r.people[who]
	if p == nil {
		p = &person{slot: make(chan struct{}, 1)}
		r.people[who] = p
	}
	p.calls++
	r.mu.Unlock()
	leave := func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if p.calls--; p.calls == 0 {
			delete(r.people, who)
		}
	}
	select {
	case p.slot <- struct{}{}:
	case <-ctx.Done():
		leave()
		return nil, ErrBusy
	}
	select {
	case r.slots <- struct{}{}:
	case <-ctx.Done():
		<-p.slot
		leave()
		return nil, ErrBusy
	}
	return func() {
		<-r.slots
		<-p.slot
		leave()
	}, nil
}

// engine compiles the module once for the whole program, when it is first needed: that takes seconds.
var engine struct {
	mu     sync.Mutex
	run    wazero.Runtime
	module wazero.CompiledModule
}

func compiled() (wazero.Runtime, wazero.CompiledModule, error) {
	engine.mu.Lock()
	defer engine.mu.Unlock()
	if engine.module != nil {
		return engine.run, engine.module, nil
	}
	code := module()
	if len(code) == 0 {
		return nil, nil, ErrNoModule
	}
	// Not the caller's context: what is compiled is for everybody. That a call ends with its context makes
	// it up to five times as slow, and is what holds it to its time.
	ctx := context.Background()
	run := wazero.NewRuntimeWithConfig(ctx, wazero.NewRuntimeConfig().WithCloseOnContextDone(true))
	made, err := run.CompileModule(ctx, code)
	if err != nil {
		return nil, nil, errors.Join(err, run.Close(ctx))
	}
	engine.run, engine.module = run, made
	return run, made, nil
}

// Prepare compiles the module now and not at the first call, for a test whose client does not wait that long.
func Prepare() error {
	_, _, err := compiled()
	return err
}

// overview is the view of a workspace that no view is named of.
const overview = "landscape"

// Call is a tool to run.
type Call struct {
	// Person is who it is for: one call of theirs runs at a time.
	Person string
	// Log reads the workspace's log, once it is the call's turn: its entries in their order.
	Log func(context.Context) ([]json.RawMessage, error)
	// Own, for move_history: what the entries say as who made them where the caller did. It moves over no other.
	Own string
	// Name is the workspace's, View the view it opens; "" is the Overview.
	Name string
	View string
	Tool string
	Args json.RawMessage
	At   time.Time
	// Titles are what the app's icons are called, an object by their names; nil where nobody knows. It is asked
	// where the log names an icon.
	Titles func() json.RawMessage
	// Give gives what the tool wants of a client; nil for what this server has not.
	Give func(context.Context, Want) (any, error)
}

// Want is something a tool wants of its client, before it changes anything (packages/core/src/session/client.rs).
type Want struct {
	Want string `json:"want"`
	// Names, for iconUrls: the icons of the app's whose pictures it shows.
	Names []string `json:"names"`
	// Prefix and Name, for iconPicture: the custom icon of a library.
	Prefix string `json:"prefix"`
	Name   string `json:"name"`
}

// rounds is how often a tool may want something: its lists, then what it chose from them.
const rounds = 6

// Answer is what a tool said: a value, or in words why it did nothing.
type Answer struct {
	Value   json.RawMessage
	Refused string
	// Needs says that the tool needs what only a browser has, a text measured or a picture painted.
	Needs bool
	// Entries are what it changed, for the end of the log: they are nowhere but in this answer.
	Entries []json.RawMessage
	// View is where it ended, when that is not where it began.
	View string
	// NotOwn: it would have moved over a change that is not the caller's. It says nothing else then.
	NotOwn bool
	// wants is what it asked for instead of doing something.
	wants []Want
}

// Run runs a tool on a log. What it changes is written nowhere.
func (r *Runner) Run(ctx context.Context, call Call) (Answer, error) {
	done, err := r.turn(ctx, call.Person)
	if err != nil {
		return Answer{}, err
	}
	defer done()
	run, code, err := compiled()
	if err != nil {
		return Answer{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, r.limits.Timeout)
	defer cancel()
	answer, err := r.run(ctx, run, code, call)
	if err != nil && ctx.Err() != nil {
		return Answer{}, ErrTooLong
	}
	return answer, err
}

func (r *Runner) run(ctx context.Context, run wazero.Runtime, code wazero.CompiledModule, call Call) (answer Answer, err error) {
	entries, err := call.Log(ctx)
	if err != nil {
		return Answer{}, err
	}
	i, err := start(ctx, run, code)
	if err != nil {
		return Answer{}, err
	}
	defer func() { err = i.end(err) }()
	var titles json.RawMessage
	if call.Titles != nil && slices.ContainsFunc(entries, namesAnIcon) {
		titles = call.Titles()
	}

	var opened struct {
		Handle   *int   `json:"handle"`
		Unported string `json:"unported"`
		Odd      string `json:"odd"`
		Error    string `json:"error"`
	}
	if err := i.askOf("session_open", entries, map[string]any{"notes": true, "guess": true, "lines": true}, &opened); err != nil {
		return Answer{}, err
	}
	if opened.Handle == nil {
		return Answer{}, fmt.Errorf("%w: %s%s%s", ErrUnread, opened.Unported, opened.Odd, opened.Error)
	}
	session := *opened.Handle
	settings := map[string]any{"handle": session, "name": call.Name}
	if titles != nil {
		settings["platform"] = map[string]any{"iconTitles": titles}
	}
	if err := i.ask("session_set", settings, &struct{}{}); err != nil {
		return Answer{}, err
	}
	if call.View != "" {
		view, _ := json.Marshal(map[string]string{"view_id": call.View})
		if answer, err := i.tool(session, "open_view", view, call.At, nil); err != nil || answer.Value == nil {
			return answer, err
		}
	}
	var before, after struct {
		Position int `json:"position"`
	}
	if call.Own != "" {
		where, err := i.tool(session, "read_history", json.RawMessage(`{"limit":1}`), call.At, nil)
		if err != nil || where.Value == nil {
			return where, err
		}
		if err := json.Unmarshal(where.Value, &before); err != nil {
			return Answer{}, err
		}
	}
	answer, err = i.given(session, call)
	if err != nil || answer.Value == nil {
		// Refused, it changed nothing, whatever the session has of it: that goes with it.
		return answer, err
	}
	var noted struct {
		Left int `json:"left"`
	}
	if err := i.ask("session_noted", map[string]any{"handle": session}, &noted); err != nil {
		return Answer{}, err
	}
	if noted.Left == 0 && call.Tool != "open_view" {
		return answer, nil
	}
	if noted.Left > 0 {
		ids := make([]string, noted.Left)
		for n := range ids {
			ids[n] = uuid.NewString()
		}
		var made struct {
			Entries []json.RawMessage `json:"entries"`
			Left    int               `json:"left"`
		}
		if err := i.ask("session_noted", map[string]any{"handle": session, "ids": ids}, &made); err != nil {
			return Answer{}, err
		}
		if len(made.Entries) != len(ids) || made.Left != 0 {
			return Answer{}, fmt.Errorf("the core gave %d of %d changes, and has %d", len(made.Entries), len(ids), made.Left)
		}
		answer.Entries = made.Entries
	}
	from := 0
	if call.Own != "" {
		if err := json.Unmarshal(answer.Value, &after); err != nil {
			return Answer{}, err
		}
		from = min(before.Position, after.Position)
	}
	var now struct {
		View string `json:"view"`
		Log  []struct {
			Who string `json:"who"`
		} `json:"log"`
	}
	if err := i.ask("session_state", map[string]any{"handle": session, "from": from}, &now); err != nil {
		return Answer{}, err
	}
	if call.Own != "" {
		over := max(before.Position, after.Position) - from
		if over > len(now.Log) {
			return Answer{}, fmt.Errorf("%d changes were gone over, the core has %d", over, len(now.Log))
		}
		for _, one := range now.Log[:over] {
			if one.Who != call.Own {
				return Answer{NotOwn: true}, nil
			}
		}
	}
	if began := cmp.Or(call.View, overview); now.View != began {
		answer.View = now.View
	}
	return answer, nil
}

type instance struct {
	ctx    context.Context
	module api.Module
	memory *memory
}

func start(ctx context.Context, run wazero.Runtime, code wazero.CompiledModule) (instance, error) {
	memory, err := reserve()
	if err != nil {
		return instance{}, err
	}
	module, err := run.InstantiateModule(experimental.WithMemoryAllocator(ctx, memory), code, wazero.NewModuleConfig().WithName(""))
	if err != nil {
		memory.Free()
		return instance{}, err
	}
	return instance{ctx: ctx, module: module, memory: memory}, nil
}

// end gives its memory back, and says of what broke in it whether that was for want of room.
func (i instance) end(broke error) error {
	// Not the call's context, which may be over.
	_ = i.module.Close(context.Background())
	i.memory.Free()
	if broke != nil && i.memory.full {
		return fmt.Errorf("%w: %w", ErrNoRoom, broke)
	}
	return broke
}

// namesAnIcon says whether an entry of a log may name one, of a box or of a frame.
func namesAnIcon(entry json.RawMessage) bool { return bytes.Contains(entry, []byte(`"icon`)) }

// given runs the call's tool and gives it what it wants on the way. It changes nothing before it has all of that.
func (i instance) given(session int, call Call) (Answer, error) {
	gave := map[string]any{}
	for round := 0; ; round++ {
		answer, err := i.tool(session, call.Tool, call.Args, call.At, gave)
		delete(gave, "appIcons") // Some 6,000, which it keeps.
		if err != nil || len(answer.wants) == 0 {
			return answer, err
		}
		if round == rounds {
			return Answer{Refused: fmt.Sprintf("it asked %d times for more, and still needs %s", rounds, answer.wants[0].words()), Needs: true}, nil
		}
		for _, want := range answer.wants {
			var value any
			if call.Give != nil {
				if value, err = call.Give(i.ctx, want); err != nil {
					return Answer{}, err
				}
			}
			if value == nil {
				return Answer{Refused: "it needs " + want.words(), Needs: true}, nil
			}
			field := want.Want
			if field == "iconPicture" {
				field = "iconPictures"
			}
			gave[field] = value
		}
	}
}

func (i instance) tool(session int, name string, args json.RawMessage, at time.Time, given map[string]any) (Answer, error) {
	var said struct {
		Answer   json.RawMessage `json:"answer"`
		Refused  *string         `json:"refused"`
		Unported *string         `json:"unported"`
		Needs    json.RawMessage `json:"needs"`
		Wants    []Want          `json:"wants"`
		Error    string          `json:"error"`
	}
	asked := map[string]any{"handle": session, "name": name, "arguments": args, "at": at.UTC().Format("2006-01-02T15:04:05.000Z"),
		// A comment takes two. How somebody has their own Arrange is their browser's to know: as it is at first.
		"ids": []string{uuid.NewString(), uuid.NewString()}, "shortPaths": false}
	maps.Copy(asked, given)
	if err := i.ask("session_tool", asked, &said); err != nil {
		return Answer{}, err
	}
	switch {
	case said.Refused != nil:
		return Answer{Refused: *said.Refused}, nil
	case said.Unported != nil:
		return Answer{Refused: *said.Unported, Needs: true}, nil
	case said.Needs != nil:
		// Only an SVG: whatever else lacks a width guesses it (packages/core/src/text/guess.rs).
		return Answer{Refused: "it has no font for some of the signs in this diagram, so an SVG of it would have its lines in the wrong places. Export it as Mermaid or D2 instead, which need none", Needs: true}, nil
	case len(said.Wants) > 0:
		return Answer{wants: said.Wants}, nil
	case said.Answer != nil:
		return Answer{Value: said.Answer}, nil
	}
	return Answer{}, fmt.Errorf("the core's answer to %s: %s", name, said.Error)
}

// words say what it is.
func (w Want) words() string {
	switch w.Want {
	case "appIcons", "iconSets", "iconPicture", "iconUrls":
		return "the library of icons"
	case "workspaces", "landscapes":
		return "other workspaces of the user"
	case "courses", "tutorials":
		return "the courses"
	}
	return "something that only a browser has"
}

func (i instance) call(name string, words ...uint64) (uint64, error) {
	said, err := i.module.ExportedFunction(name).Call(i.ctx, words...)
	if err != nil {
		return 0, fmt.Errorf("the core in %s: %w", name, err)
	}
	if len(said) == 0 {
		return 0, nil
	}
	return said[0], nil
}

// ask asks a function of the core, in JSON (packages/core/src/crossing.rs).
func (i instance) ask(name string, asked, answer any) error {
	text, err := json.Marshal(asked)
	if err != nil {
		return err
	}
	return i.said(name, answer, text)
}

// askOf asks it of the entries of a log, beside the fields of asked. A log may be large: it is written into the
// core's memory an entry at a time, and stands nowhere else as one text. It is the core's then, and entries is empty.
func (i instance) askOf(name string, entries []json.RawMessage, asked map[string]any, answer any) error {
	rest, err := json.Marshal(asked)
	if err != nil {
		return err
	}
	text := make([][]byte, 0, 2*len(entries)+3)
	text = append(text, []byte(`{"entries":[`))
	for n, entry := range entries {
		if n > 0 {
			text = append(text, []byte{','})
		}
		text = append(text, entry)
	}
	clear(entries)
	return i.said(name, answer, append(text, []byte("],"), rest[1:])...)
}

// said gives a function the parts of one text, and reads its answer.
func (i instance) said(name string, answer any, text ...[]byte) error {
	length := 0
	for _, part := range text {
		length += len(part)
	}
	at, err := i.call("alloc", uint64(length))
	if err != nil {
		return err
	}
	to := uint32(at)
	for n, part := range text {
		if !i.module.Memory().Write(to, part) {
			return errors.New("the core gave no room")
		}
		to += uint32(len(part))
		text[n] = nil
	}
	where, err := i.call(name, at, uint64(length))
	if err != nil {
		return err
	}
	said, ok := i.module.Memory().Read(uint32(where>>32), uint32(where))
	if !ok {
		return errors.New("the core named no answer")
	}
	// It copies what it keeps. Neither text is given back: the memory goes with the call.
	if err := json.Unmarshal(said, answer); err != nil {
		return fmt.Errorf("the core's answer to %s: %w", name, err)
	}
	return nil
}
