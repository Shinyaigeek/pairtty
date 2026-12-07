# The first picture shows the agent pane next to the viewer

The first image of the README was `pairtty view` alone. It shows what pairtty draws and not the thing pairtty is for: a person asks their agent for a diagram or a table in one pane, and it appears in the pane next to it. The site's first picture had two panes, and its agent pane showed a `pairtty show` heredoc, which is what the agent runs and not what the person types.

`bun run screenshots` now also writes `docs/screenshots/pair.svg`, and the README opens with it. The right half is the viewer, captured as in ADR 0019, 86 columns wide, showing `hero.oui`. The left half is an exchange written in `scripts/screenshots.ts`: the request in plain words, the `render_ui` call, the agent's answer, the `await_feedback` call and what the agent does with the pick. The site's agent pane tells the same exchange in HTML and keeps the program, now as what `render_ui` was sent.

## Considered options

- Capture a real agent session. Its output depends on the model, the agent's version and its interface, so the image would differ on every run and could not be regenerated. The README says which half is real.
- A screen recording. ADR 0019 left recordings out of scope, and a still image of both panes carries the point.
- Draw the left half in the look of one agent. pairtty works with several, and a copy of one product's interface goes stale when that interface changes.

## Consequences

- `pair.svg` is 134 columns wide, so on GitHub it is scaled to about three quarters and its text is smaller than in the other images.
- The exchange is text in the script. A change to the hero doc that makes the exchange untrue, such as another question or another pick, needs the text changed with it, and nothing checks that.
