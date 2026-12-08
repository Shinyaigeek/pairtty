# The viewer paints only the rows that differ from the frame on screen

The viewer wrote the whole frame on every change of state, inside synchronized output (mode 2026). For a doc that arrives in chunks that is one whole frame per chunk: `examples/structured.oui` streamed one line at a time into a 120 by 40 pane wrote 2044 bytes per chunk (median) and 116 KB in all, and a terminal that does not know mode 2026 shows each of those as a repaint of the pane.

`paint` in `paint.view.ts` is now a pure function from the frame last painted and the next frame to the bytes to write. It writes each row that differs at its own position and nothing for a frame that is already on screen. It paints the whole frame when there is no frame before it, and when the next frame has another width or another number of rows. The loop in `tui.command.ts` keeps the frame it last painted and forgets it on a resize, because the terminal may have moved what it shows. The same stream now writes 73 bytes per chunk (median) and 13.7 KB in all while the reader follows the end, and 8.1 KB while the reader stays at the top (`bun run bench:stream`). Synchronized output stays around each paint.

A row can be written alone because every line of a frame fills its row and ends on an SGR reset. A whole paint relied on the second already, since it writes the rows one after another. `paint.test.ts` asserts both for every frame of a stream, and checks that painting each frame over the one before leaves on screen what a whole paint of it writes.

## Considered options

- **Diff the cells inside a row.** A chunk's paint is 73 bytes at the median, most often one row. Finding the changed cells needs a parser for the SGR codes in both lines and saves part of one row.
- **Scroll the terminal** with a scroll region when a reader follows a doc longer than the pane. Then every row moves up and every row differs, and a paint costs what a whole paint cost (2534 bytes against 2461 for the largest chunk of the example). A scroll region would cut that to the new rows, at the price of a second way to change the screen that the pure function could not describe as rows. It happens once per chunk at most, inside synchronized output.

## Consequences

- The viewer trusts that the terminal still shows what it painted. Text another program writes into the pane stays until a resize or until those rows change. Before, the next paint covered it.
- A paint whose rows all differ is about ten bytes a row longer than a whole paint, for the cursor position in front of each row.
- Every e2e test now reaches the terminal through the diff, so a row that is wrong after a partial paint fails the suite that watches a real viewer in tmux.
