package seal_test

import (
	"bytes"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/seal"
)

const (
	shop = "0b0f4a52-3f0e-4a57-9f0c-2f9d1c1a0001"
	bank = "0b0f4a52-3f0e-4a57-9f0c-2f9d1c1a0002"
)

var plain = []byte("the private half of a key")

func secret(filled byte) []byte { return bytes.Repeat([]byte{filled}, seal.SecretSize) }

func box(t *testing.T, secret, old []byte) *seal.Box {
	t.Helper()
	box, err := seal.New(secret, old)
	if err != nil {
		t.Fatal(err)
	}
	return box
}

func TestWhatIsSealedOpensForItsWorkspaceAndSaysNothingClosed(t *testing.T) {
	b := box(t, secret(1), nil)
	sealed := b.Seal(shop, plain)
	if bytes.Contains(sealed, plain) {
		t.Fatal("what was sealed is there to read")
	}
	opened, old, err := b.Open(shop, sealed)
	if err != nil || old || !bytes.Equal(opened, plain) {
		t.Fatalf("opened %q, with the old secret %v: %v", opened, old, err)
	}
	if bytes.Equal(sealed, b.Seal(shop, plain)) {
		t.Fatal("the same was sealed to the same bytes twice")
	}
}

// Somebody who can write to the database puts one workspace's key into the row of their own.
func TestItOpensForNoOtherWorkspace(t *testing.T) {
	b := box(t, secret(1), nil)
	if opened, _, err := b.Open(bank, b.Seal(shop, plain)); err == nil {
		t.Fatalf("opened %q for another workspace", opened)
	}
}

func TestItOpensWithNoOtherSecretAndNotWhenAnyByteIsAnother(t *testing.T) {
	b := box(t, secret(1), nil)
	sealed := b.Seal(shop, plain)
	if _, _, err := box(t, secret(2), nil).Open(shop, sealed); err == nil {
		t.Fatal("opened with another secret")
	}
	for i := range sealed {
		changed := bytes.Clone(sealed)
		changed[i] ^= 1
		if _, _, err := b.Open(shop, changed); err == nil {
			t.Fatalf("opened with byte %d changed", i)
		}
	}
	for length := range sealed {
		if _, _, err := b.Open(shop, sealed[:length]); err == nil {
			t.Fatalf("opened the first %d bytes", length)
		}
	}
}

// While the secret is changed the old one still opens; what it opened is to be sealed anew.
func TestTheOldSecretOpensAndSaysSo(t *testing.T) {
	sealed := box(t, secret(1), nil).Seal(shop, plain)
	changing := box(t, secret(2), secret(1))
	opened, old, err := changing.Open(shop, sealed)
	if err != nil || !old || !bytes.Equal(opened, plain) {
		t.Fatalf("opened %q, with the old secret %v: %v", opened, old, err)
	}
	anew := changing.Seal(shop, opened)
	if _, old, err := changing.Open(shop, anew); err != nil || old {
		t.Fatalf("sealed anew it still needs the old secret (%v): %v", old, err)
	}
	if _, _, err := box(t, secret(2), nil).Open(shop, anew); err != nil {
		t.Fatalf("sealed anew it does not open without the old secret: %v", err)
	}
}

func TestASecretHasItsLength(t *testing.T) {
	for _, length := range []int{0, 16, 31, 33} {
		if _, err := seal.New(make([]byte, length), nil); err == nil {
			t.Fatalf("a secret of %d bytes was taken", length)
		}
	}
	if _, err := seal.New(secret(1), make([]byte, 16)); err == nil {
		t.Fatal("an old secret of 16 bytes was taken")
	}
}
