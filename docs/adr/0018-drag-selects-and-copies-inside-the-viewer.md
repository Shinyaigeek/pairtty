# Drag selects and copies inside the viewer

The viewer turned on any-motion mouse reporting for hover, so a drag went to the viewer and the terminal selected nothing unless the user held Shift. Users could not copy what the agent drew. The viewer now selects text itself. A left press in the body sets an anchor, each drag report moves the head, and the release copies the text between them and keeps it in reverse video until the next key or press. A press without motion is still a plain click and copies nothing. `y` copies the focused statement's text, or the whole doc, so copying also works from the keyboard.

A selection is held in display rows and content cells, the same rows that scrolling, painting and clicks count. The wheel therefore keeps the highlight on its text. A resize or a new doc clears it, because the rows change under it. The cell under the release is included, as a terminal includes the cell under the pointer, so a drag from the first to the last letter of a word copies the whole word. A wide character belongs to the selection when its first cell does. Each copied line drops trailing spaces.

## Consequences

A copy takes two paths. The viewer writes OSC 52, which reaches the user's terminal even over ssh, and also pipes the text to `wl-copy`, `xclip`, `xsel` or `pbcopy` when one is installed. Many setups drop OSC 52: tmux's default `set-clipboard external` ignores it from an application, and some terminals turn it off. The local tool covers those cases on the user's own machine. `PAIRTTY_CLIPBOARD` names another command, and `0` turns the tool off. The tool runs in the background with its output ignored, and a missing or failing tool is ignored, so a copy never blocks or crashes the viewer.

The e2e sandbox now starts its tmux server with its own config, `set -g set-clipboard on`, so a test reads the OSC 52 copy back with `tmux show-buffer`. The config also keeps the developer's `~/.tmux.conf` out of the tests. The sandbox sets `PAIRTTY_CLIPBOARD=0` so a test never writes to the developer's clipboard.
