package core

import (
	"syscall"

	"github.com/tetratelabs/wazero/experimental"
)

// memoryBytes is the most memory an instance may take: 256 MiB. 2,000 boxes take 32.
const memoryBytes = 256 << 20

// memory is what an instance has for itself. It is the system's and not Go's: Go would copy it whole each time
// it grows, and hold on to it all, copies and those of calls long over, until its garbage collector comes round.
// This grows in its place, takes no more than was written to, and is gone with the instance.
type memory struct {
	reserved []byte
	// full: it asked for more than it may have.
	full bool
}

func reserve() (*memory, error) {
	reserved, err := syscall.Mmap(-1, 0, memoryBytes, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_ANON|syscall.MAP_PRIVATE)
	return &memory{reserved: reserved}, err
}

// Allocate gives an instance this memory: it has one.
func (m *memory) Allocate(uint64, uint64) experimental.LinearMemory { return m }

// Reallocate gives it that much of it, and nothing where there is no more.
func (m *memory) Reallocate(size uint64) []byte {
	if size > uint64(len(m.reserved)) {
		m.full = true
		return nil
	}
	return m.reserved[:size]
}

// Free gives it back, however often it is called.
func (m *memory) Free() {
	if m.reserved != nil {
		_ = syscall.Munmap(m.reserved)
		m.reserved = nil
	}
}
