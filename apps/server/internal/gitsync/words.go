package gitsync

import (
	"strings"
	"unicode"

	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// Failure is why a sync did not come through. It is kept (workspace_git) and shown.
type Failure struct {
	// Code is one of those of sentences.
	Code string
	// Words are the other side's own, or a name in its file, made fit to show (fit). Of "unreadable" they are ours.
	Words string
	// OtherHostKey is the fingerprint of a host's key that is not the one accepted.
	OtherHostKey string
}

func (f *Failure) Error() string { return "git: " + f.Code + ": " + f.Words }

func fails(code, words string) *Failure { return &Failure{Code: code, Words: fit(words)} }

// fit makes one line to show of what somebody else wrote, without what would steer a screen, and
// not a long one. Bytes that are no UTF-8 become signs that say so (strings.Map).
func fit(words string) string {
	words = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.IsSpace(r) {
			return ' '
		}
		return r
	}, words)
	letters := []rune(strings.Join(strings.Fields(words), " "))
	if len(letters) > store.LongestGitWords {
		letters = append(letters[:store.LongestGitWords-1], '…')
	}
	return string(letters)
}

// What a person reads of a failure. HOST is the host's name.
var sentences = map[string]string{
	"private":      "This server does not connect to private addresses. Whoever runs it can allow this one.",
	"noAnswer":     "HOST did not answer.",
	"hostKey":      "HOST shows another key than the one accepted. Nothing is sent until an owner accepts it.",
	"notLetIn":     "HOST did not let the key in. Add it there with the right to write.",
	"noRepository": "HOST did not open the repository.",
	"noBranch":     "The repository has no such branch.",
	"notAFile":     "In the repository there is no file at this path, but something else.",
	"submodule":    "The repository has a submodule, and such a one cannot be used.",
	"tooLarge":     "This is too large: a workspace's file may have 32 MB, and all files of the repository together 256 MB.",
	"tooLong":      "It took too long, and was given up.",
	"gone":         "The file is not in the repository any more. It is not written anew: bring it back there, or disconnect.",
	"unreadable":   "The file in the repository cannot be read.",
	"another":      "This file is another workspace.",
	"taken":        "Another workspace of this server is kept in this file already.",
	"crowded":      "Other workspaces were being synced all the time. Try it again.",
	"apart":        "The file and this workspace went apart, and cannot be brought together.",
	"refused":      "HOST did not take the change.",
	"unsure":       "HOST did not say whether it took the change. It is looked up at the next try.",
	"busy":         "Others wrote to the repository or the workspace each time. It is tried again.",
	"git":          "HOST answered in a way that is not understood.",
	"secret":       "The key of this workspace cannot be read, as the server's secret was changed. Disconnect, and connect again.",
	"failed":       "Something went wrong on the server.",
}

// Say is a failure in a sentence, with the repository's address for its host.
func Say(code, words, address string) string {
	if code == "another" && words != "" {
		return `This file is another workspace, "` + words + `".`
	}
	said, ok := sentences[code]
	if !ok {
		said = sentences["failed"]
	}
	host := "The git host"
	if read, err := ParseAddress(address); err == nil {
		host = read.Host
	}
	return strings.Replace(said, "HOST", host, 1)
}
