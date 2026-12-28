package api

// IconCaps are the caps of a space's library of icons (icons.go): a test lowers them, so that it
// need not send megabytes to reach them, and puts them back.
var IconCaps = &iconCaps

// The moments on somebody's way into the room of a workspace (live.go), and what is told of them.
const (
	LiveChecked        = liveChecked
	LiveSeatedAndAsked = liveSeatedAndAsked
)

// LiveMoment is told of each moment: a test puts its own there before it starts a server, and
// holds somebody's way there while something else happens.
var LiveMoment = &liveMoment

// How long the answers to "Sync now" and to "Next" wait (git.go).
var (
	GitAnswersWithin = &gitAnswersWithin
	GitAsksWithin    = &gitAsksWithin
)
