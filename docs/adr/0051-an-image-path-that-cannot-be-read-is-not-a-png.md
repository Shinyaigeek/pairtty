# An image path that cannot be read is not a PNG

`pngSize` answers one question for `Image`: the size of the PNG at a path, or `null` when the file is not a PNG. It threw when the path could not be read as a file, so `pairtty show` with an `Image` path that named a directory ended with an `EISDIR` stack trace and no line number, and so did a file without read permission. `pngSize` now gives `null` for those paths too. `show` then refuses the program with `not a PNG file` at the statement's line, as it does for any other file that is not a PNG, and a viewer that meets such a path later draws the labelled box.

## Considered options

- A message of its own for a directory and for a file without permission. `Image`'s check has two answers today, not found and not a PNG, and both tell the agent to give another path. A third would say the same.
