package gitsync

import (
	"encoding/json"
	"testing"
	"time"
)

func set[T any](t *testing.T, one *T, to T) {
	was := *one
	*one = to
	t.Cleanup(func() { *one = was })
}

// Moment is called after the log was read and before anything is brought into it.
func Moment(t *testing.T, does func()) { set(t, &logRead, does) }

// Silence is how long a host may say nothing.
func Silence(t *testing.T, d time.Duration) { set(t, &silence, d) }

// Within is the longest a sync may take.
func Within(t *testing.T, d time.Duration) { set(t, &syncWithin, d) }

// Tick is how often the worker looks for what is due.
func Tick(t *testing.T, d time.Duration) { set(t, &tick, d) }

// LargestFile is the most bytes of a file that is written.
func LargestFile(t *testing.T, bytes int) { set(t, &largestFile, bytes) }

// ShortNotice is a notice of the core's as it is kept.
func ShortNotice(text string) (string, error) {
	var notice told
	if err := json.Unmarshal([]byte(text), &notice); err != nil {
		return "", err
	}
	short, err := notice.short()
	return string(short), err
}

// Answered reads an answer of the git client.
func Answered(answer []byte) ([]string, error) { return answered(answer) }
