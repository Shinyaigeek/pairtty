# A stalled paste waits one second

The viewer treated an unfinished paste like a lone Esc and flushed it after 30 ms. A paste split across reads therefore sent the box at its first line break, and the rest ran as viewer commands, so a `q` in the text could quit the viewer. An open paste, or a read that ends inside the start marker from `ESC [` onward, now waits up to 1 second for more input. A partial start marker that stalls is dropped instead of becoming keys.

The wait must end, because a terminal can lose the end marker and the viewer would then swallow every key. The 1 second value is a judgment and was not measured. It is long enough for the 100 ms gap in the e2e test and short enough that a lost end marker does not leave the viewer stuck for long.

## Consequences

The viewer cannot tell a paste that stalls for more than a second from one that lost its end marker, so what arrives after the second becomes keys. Alt+[ also waits the full second, and a key typed during that second is dropped. We accept that because the viewer binds nothing to Alt+[, and the old behaviour cancelled the box.
