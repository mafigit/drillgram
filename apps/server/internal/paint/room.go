package paint

import (
	"context"
	"slices"
	"sync"
	"time"
)

// Pictures ahead of their painting, read or about to be: the core reads two at a time (internal/core), one for a
// person, so more would only wait there, and their SVGs would stand in memory.
const (
	aheadAll    = 4
	aheadPerson = 2
)

// shares is how many people's finished pictures, not yet sent, fit into the memory: who has as much as a share of
// them begins no other until some are sent. One who asks and does not fetch would else hold all of it, a minute at a time.
const shares = 4

// room counts the memory of all pictures together, from the SVG to the answer that is sent, and says whose turn
// it is. A picture waits twice at most: to begin, in turn with those of others, and, read, to be painted.
type room struct {
	bytes  int64
	atOnce int
	wait   time.Duration

	mu       sync.Mutex
	used     int64
	ahead    int
	painting int
	// unsent is what the finished pictures have that a person has asked for and not fetched yet.
	unsent map[string]int64
	// lines are the people with pictures that wait or are ahead, whose turn is next first.
	lines []*line
	// read are the pictures that wait to be painted, the oldest first.
	read []*place
}

type line struct {
	who     string
	waiting []*place
	ahead   int
}

// place is what one picture has of the room.
type place struct {
	room *room
	line *line
	// has is the memory that is counted for it, need what it waits to have for its painting.
	has, need int64
	stage     stage
	turn      chan struct{}
}

type stage int

const (
	waits stage = iota
	ahead
	paints
)

// begin waits until a picture of a person may be read.
func (r *room) begin(ctx context.Context, who string) (*place, error) {
	r.mu.Lock()
	at := slices.IndexFunc(r.lines, func(l *line) bool { return l.who == who })
	if at < 0 {
		at = len(r.lines)
		r.lines = append(r.lines, &line{who: who})
	}
	p := &place{room: r, line: r.lines[at], turn: make(chan struct{})}
	p.line.waiting = append(p.line.waiting, p)
	r.next()
	r.mu.Unlock()
	return p, p.await(ctx)
}

// paint waits until there is memory and a processor to paint it with. Then it has that much for sure.
func (p *place) paint(ctx context.Context, need int64) error {
	r := p.room
	r.mu.Lock()
	p.need, p.turn = min(need, r.bytes), make(chan struct{})
	r.read = append(r.read, p)
	r.next()
	r.mu.Unlock()
	return p.await(ctx)
}

// await waits for its turn, as long as anybody waits, and gives up its place where it does not come.
func (p *place) await(ctx context.Context) error {
	late := time.NewTimer(p.room.wait)
	defer late.Stop()
	var err error
	select {
	case <-p.turn:
		return nil
	case <-late.C:
		err = p.why()
	case <-ctx.Done():
		err = ctx.Err()
	}
	p.leave()
	return err
}

// why says what a picture waited for in vain.
func (p *place) why() error {
	r := p.room
	r.mu.Lock()
	defer r.mu.Unlock()
	if p.stage == waits && r.full(p.line.who) {
		return ErrNotFetched
	}
	return ErrBusy
}

// full says whether a person has their share of finished pictures.
func (r *room) full(who string) bool { return r.unsent[who] >= r.bytes/shares }

// may says whether its memory may be that large, and counts it. An SVG that is read has to stand somewhere; who
// paints has what was promised, and more while there is some, or while nobody else paints.
func (p *place) may(size int64) bool {
	r := p.room
	r.mu.Lock()
	defer r.mu.Unlock()
	more := size - p.has
	if more <= 0 {
		return true
	}
	if size > r.bytes || p.stage == paints && r.painting > 1 && r.used+more > r.bytes {
		return false
	}
	p.has, r.used = size, r.used+more
	return true
}

// leave gives back what it has, however far it came, and however often it is called.
func (p *place) leave() {
	r := p.room
	r.mu.Lock()
	defer r.mu.Unlock()
	if p.line == nil {
		return
	}
	switch p.stage {
	case waits:
		p.line.waiting = slices.DeleteFunc(p.line.waiting, func(one *place) bool { return one == p })
	case ahead:
		r.read = slices.DeleteFunc(r.read, func(one *place) bool { return one == p })
		p.pass()
	case paints:
		r.painting--
	}
	r.used -= p.has
	p.has = 0
	r.next()
	p.line = nil
}

// pass makes way for the next to be read.
func (p *place) pass() {
	p.room.ahead--
	p.line.ahead--
}

// hold counts a finished picture's memory until it is sent, and drop gives it back.
func (r *room) hold(size int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.used += size
}

func (r *room) drop(size int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.used -= size
	r.next()
}

// owes counts what a person has not fetched yet, and fetched takes it back.
func (r *room) owes(who string, size int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.unsent == nil {
		r.unsent = map[string]int64{}
	}
	r.unsent[who] += size
}

func (r *room) fetched(who string, size int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.unsent[who] -= size; r.unsent[who] <= 0 {
		delete(r.unsent, who)
	}
	r.next()
}

// next lets go on whoever may now.
func (r *room) next() {
	for len(r.read) > 0 && r.painting < r.atOnce {
		p := r.read[0]
		more := max(p.need-p.has, 0)
		if r.painting > 0 && r.used+more > r.bytes {
			break // Those behind it wait too: a small one would else go before it for ever.
		}
		p.has, r.used = p.has+more, r.used+more
		p.pass()
		p.stage = paints
		r.painting++
		r.read = r.read[1:]
		close(p.turn)
	}
	for r.ahead < aheadAll && r.used < r.bytes {
		at := slices.IndexFunc(r.lines, func(l *line) bool { return len(l.waiting) > 0 && l.ahead < aheadPerson && !r.full(l.who) })
		if at < 0 {
			break
		}
		l := r.lines[at]
		p := l.waiting[0]
		l.waiting = l.waiting[1:]
		l.ahead++
		r.ahead++
		p.stage = ahead
		close(p.turn)
		// To the end: the others are first now.
		r.lines = append(slices.Delete(r.lines, at, at+1), l)
	}
	r.lines = slices.DeleteFunc(r.lines, func(l *line) bool { return len(l.waiting) == 0 && l.ahead == 0 })
}
