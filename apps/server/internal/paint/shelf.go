package paint

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sync"
)

// Key says which picture: of what a workspace's log had, in one view. Its name stands in no picture of a view, and in that
// of the file.
type Key struct {
	Workspace string
	Head      int64
	Name      string
	View      string
	// Part says what of the view, as whoever orders it writes that.
	Part string
	Full bool
}

// Picture is a finished one.
type Picture struct {
	// Base64 is the PNG, in parts that belong together; whoever has it changes nothing in them.
	Base64 [][]byte
	Size   Size
	// Without are the signs that no font here has, each once: a frame stands in their place.
	Without []string
	// About is what else the drawing said.
	About json.RawMessage

	room  *room
	bytes int64
	mu    sync.Mutex
	// users says how often each person has it.
	users map[string]int
}

// take counts that a person has it once more. Its memory is there once, for all, and once in what each has not fetched.
func (p *Picture) take(who string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.users) == 0 {
		p.users = map[string]int{}
		p.room.hold(p.bytes)
	}
	if p.users[who]++; p.users[who] == 1 {
		p.room.owes(who, p.bytes)
	}
}

// Drop says that it was sent to a person, or never will be.
func (p *Picture) Drop(who string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.users[who]--; p.users[who] > 0 {
		return
	}
	delete(p.users, who)
	p.room.fetched(who, p.bytes)
	if len(p.users) == 0 {
		p.room.drop(p.bytes)
	}
}

// shelf makes each picture once for all who want it at the same time, and keeps the last ones: the same diagram is
// often asked for again, and reading it takes longer than painting it.
type shelf struct {
	most int64

	mu    sync.Mutex
	under map[Key]*making
	kept  map[Key]*Picture
	// order are the keys of kept, the one asked for last at the end; bytes is what they have together.
	order []Key
	bytes int64
}

// making is a picture that is being made, for as many as wait for it.
type making struct {
	done    chan struct{}
	stop    context.CancelFunc
	waiting int
	picture *Picture
	err     error
}

// get gives a person a picture that is there or being made, or has it made by work, which is told to stop once nobody waits.
func (s *shelf) get(ctx context.Context, who string, key Key, work func(context.Context) (*Picture, error)) (*Picture, error) {
	for again := false; ; again = true {
		began := false
		s.mu.Lock()
		if picture := s.kept[key]; picture != nil {
			picture.take(who)
			s.touch(key)
			s.mu.Unlock()
			return picture, nil
		}
		m := s.under[key]
		if m == nil {
			began = true
			m = s.begin(key, work)
		}
		m.waiting++
		s.mu.Unlock()

		select {
		case <-m.done:
		case <-ctx.Done():
			s.mu.Lock()
			if m.waiting--; m.waiting == 0 {
				m.stop()
				if s.under[key] == m {
					delete(s.under, key) // Who comes now is not to wait for what ends.
				}
			}
			s.mu.Unlock()
			return nil, ctx.Err()
		}
		if (errors.Is(m.err, ErrBusy) || errors.Is(m.err, ErrNotFetched)) && !began && !again {
			continue // Whoever began it had no turn. This one may have.
		}
		if m.err != nil {
			return nil, m.err
		}
		m.picture.take(who)
		return m.picture, nil
	}
}

func (s *shelf) begin(key Key, work func(context.Context) (*Picture, error)) *making {
	// Not of the one who began it: they may go while others wait.
	ctx, stop := context.WithCancel(context.Background())
	m := &making{done: make(chan struct{}), stop: stop}
	s.under[key] = m
	go func() {
		defer stop()
		picture, err := work(ctx)
		s.mu.Lock()
		m.picture, m.err = picture, err
		if s.under[key] == m {
			delete(s.under, key)
		}
		if err == nil {
			s.keep(key, picture)
		}
		s.mu.Unlock()
		close(m.done)
	}()
	return m
}

func (s *shelf) touch(key Key) {
	s.order = append(slices.DeleteFunc(s.order, func(one Key) bool { return one == key }), key)
}

func (s *shelf) keep(key Key, picture *Picture) {
	if picture.bytes > s.most || s.kept[key] != nil {
		return
	}
	s.kept[key] = picture
	s.bytes += picture.bytes
	s.touch(key)
	for s.bytes > s.most {
		oldest := s.order[0]
		s.order = s.order[1:]
		s.bytes -= s.kept[oldest].bytes
		delete(s.kept, oldest)
	}
}
