The newest builds of the app for iPad and iPhone (iOS 18 or later), one for each change to it on `main`. It edits workspace files, without a server or an account.

They are **not signed**: a tool like Sidelight, SideStore or AltStore signs the app with your own Apple account, installs it and keeps it up to date. Give it this source:

`https://raw.githubusercontent.com/mafigit/drillgram/app-source/apps.json`

(The `apps.json` below is the same source. Sidelight takes none from github.com itself.)

With a free Apple account an app runs for 7 days; the tool renews it before that. Each version says which commit it was built from. The tag `app` stays where the first one was made, so the "Source code" below is not theirs.
