// Package linear is the memory of an instance of a WebAssembly module, outside of Go's own.
package linear

import (
	"syscall"

	"github.com/tetratelabs/wazero/experimental"
)

// Memory is what an instance has for itself. It is the system's and not Go's: Go would copy it whole each time
// it grows, and hold on to it all, copies and those of calls long over, until its garbage collector comes round.
// This grows in its place, takes no more than was written to, and is gone with the instance.
type Memory struct {
	reserved []byte
	// may says whether it may be that large, where somebody counts.
	may func(size int64) bool
	// Full: it asked for more than it may have.
	Full bool
}

// Reserve gives a memory of at most that many bytes. may, unless it is nil, is asked before each step it grows.
func Reserve(most int, may func(size int64) bool) (*Memory, error) {
	reserved, err := syscall.Mmap(-1, 0, most, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_ANON|syscall.MAP_PRIVATE)
	return &Memory{reserved: reserved, may: may}, err
}

// Allocate gives an instance this memory: it has one.
func (m *Memory) Allocate(uint64, uint64) experimental.LinearMemory { return m }

// Reallocate gives it that much of it, and nothing where there is no more.
func (m *Memory) Reallocate(size uint64) []byte {
	if size > uint64(len(m.reserved)) || m.may != nil && !m.may(int64(size)) {
		m.Full = true
		return nil
	}
	return m.reserved[:size]
}

// Free gives it back, however often it is called.
func (m *Memory) Free() {
	if m.reserved != nil {
		_ = syscall.Munmap(m.reserved)
		m.reserved = nil
	}
}
