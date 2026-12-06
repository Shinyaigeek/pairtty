# A doc that fails to render is drawn as an error, and show refuses a program it cannot draw

`renderDoc` throws when a component throws or when the renderer rejects the source. The viewer did not catch it, so one such doc ended `pairtty view` with a stack trace, and the viewer could not start again while that doc was the newest. A bug in `Flow` did this with a program that `pairtty show` had accepted. A doc file written by another version of pairtty can do it too, because the viewer does not validate what it loads. The viewer now catches the throw in `view` in `doc.view.ts`, the one place it calls `renderDoc`, and returns a layout that holds a red bar, the line `This doc could not be drawn`, and the message. Every other part of the viewer reads that layout as it reads any doc with no statements, so history, following, the session switch, asking the agent and quitting need no change. The viewer builds the lines itself, the way it builds its text fields, so the error does not go through the code that just failed.

`check` now draws a valid program once at 80 columns before it reports success, and returns `the program is valid but pairtty could not draw it: …` at the line of `root` when that throws. `pairtty show` and `render_ui` then store nothing and the agent gets the reason while it can still change the program. The draw takes 5 to 20 ms for the example files. The config check runs it for each custom component's example too. The renderer's message names the component but not the statement, so the line is the line of `root`.

## Considered options

- **Draw the parts that did not fail.** react-lang keeps rendering around a component that throws, so `renderDoc` could return the rest of the doc with its errors. The user would then read a doc with a part missing and might not see that it is missing, and a doc the renderer rejects has no such parts.
- **Catch in the viewer's loop** (`tui.command.ts`). The reducer calls `view` before any frame is drawn, so a catch there would have to throw away the event and leave the state on the doc before it.
- **Draw the error with `Callout` through `renderDoc`.** `Callout` reads inline markup, and a message such as `Table(columns*: array, rows*: array)` would lose its asterisks.

## Consequences

- A component that fails only at some widths can still pass `show`, because the trial draws at one width. The viewer then shows the error at that width and the doc again when the pane is resized.
- A doc drawn as an error has no statements, so it takes no comment and no focus. Asking the agent still works.
