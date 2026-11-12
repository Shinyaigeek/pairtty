# Unsent text stays with its doc

Moving to another doc or session threw away any text left in a box. That text now stays with its doc and comes back on return, through `draftsOfLeftDocs`, keyed by doc id because ids are unique across sessions. The viewer goes back to a doc with a draft after a session switch only if that doc was on screen when the user left. Otherwise a draft on an old doc would pull the user away from the doc they were reading and stop them following new docs.

Empty boxes are not kept, because a kept box holds the viewer on its doc when new docs arrive.

## Considered options

- **Writing drafts to disk.** Not built. The request was to keep drafts while moving between docs and sessions, so drafts stay in the viewer's memory and `q` drops them. Revisit this if losing a draft on quit turns out to hurt.
