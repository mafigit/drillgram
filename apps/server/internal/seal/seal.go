// Package seal keeps a secret of a workspace in the database so that the database alone does not
// give it away: sealed with a secret the server is told at its start, for one workspace.
package seal

import (
	"crypto/aes"
	"crypto/cipher"
	"errors"
	"fmt"
)

// SecretSize is how many bytes the server's secret has: a key of AES-256.
const SecretSize = 32

// form is the first byte of what is sealed: a later way to seal has another one.
const form = 1

var errClosed = errors.New("what was sealed does not open: it was sealed with another secret, for another workspace, or was changed")

// Box seals and opens.
type Box struct {
	now cipher.AEAD
	// old opens what was sealed before the secret was changed; nil: nothing.
	old cipher.AEAD
}

// New makes a box of the server's secret and, while that is being changed, the old one. old may
// be nil.
func New(secret, old []byte) (*Box, error) {
	now, err := gcm(secret)
	if err != nil {
		return nil, err
	}
	box := &Box{now: now}
	if old != nil {
		if box.old, err = gcm(old); err != nil {
			return nil, err
		}
	}
	return box, nil
}

func gcm(secret []byte) (cipher.AEAD, error) {
	if len(secret) != SecretSize {
		return nil, fmt.Errorf("a secret has %d bytes, this one %d", SecretSize, len(secret))
	}
	block, err := aes.NewCipher(secret)
	if err != nil {
		return nil, err
	}
	// It draws the nonce itself and puts it in front of what it sealed.
	return cipher.NewGCMWithRandomNonce(block)
}

// bound is what is sealed along with the secret and must be the same to open it.
func bound(workspace string) []byte {
	return append([]byte{form}, "drillgram git key of workspace "+workspace...)
}

// Seal seals a secret for a workspace, by its id.
func (b *Box) Seal(workspace string, plain []byte) []byte {
	return b.now.Seal([]byte{form}, nil, plain, bound(workspace))
}

// Open opens what was sealed for this workspace. old: it took the old secret, and is to be
// sealed anew.
func (b *Box) Open(workspace string, sealed []byte) (plain []byte, old bool, err error) {
	if len(sealed) == 0 || sealed[0] != form {
		return nil, false, errClosed
	}
	if plain, err = b.now.Open(nil, nil, sealed[1:], bound(workspace)); err == nil {
		return plain, false, nil
	}
	if b.old != nil {
		if plain, err = b.old.Open(nil, nil, sealed[1:], bound(workspace)); err == nil {
			return plain, true, nil
		}
	}
	return nil, false, errClosed
}
