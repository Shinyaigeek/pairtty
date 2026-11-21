# A light palette, picked once per viewer

The viewer's colours were Tokyo Night's dark palette. On a light terminal background the muted text and the borders lost almost all contrast. Every component and the viewer chrome already draw through palette tokens (`color("muted")`, `sgr("accent")`, span `fg`/`bg`), and the drag selection is reverse video, which works on any background. So a theme is a second table with the same tokens. `packages/ui/src/ink/lines.tsx` holds `DARK` and `LIGHT`, and `LIGHT` is typed as a record of `DARK`'s keys, so a token added to one table fails the typecheck until the other has it. `PALETTE` stays the live table that `color()` reads, and the viewer calls `setTheme` once before its first frame. Anything that renders without a viewer (`show`, golden tests) stays dark, so golden renders do not change. The unused `focusBg` token is gone.

`PAIRTTY_THEME` (`auto`, `dark`, `light`) wins over `[viewer] theme` in the config file, which defaults to `auto`. `auto` sends OSC 11 in the same write as the kitty graphics query, before the DA1 request that ends the wait, so it adds no round trip. The reply is light when its relative luminance is above 0.179, the point where black text has more contrast than white. No reply before DA1, or a reply the parser does not take, means dark. In tmux 3.0a, with or without `window-style`, and in herdr, the viewer saw only the DA1 answer. tmux's changelog says tmux answers OSC 11 from 3.2 when it has a colour for the pane and asks the outer terminal from 3.4. Those versions were not tried here.

The light values were chosen so each text token reaches 4.5:1 on white and on `#e1e2e7`, and borders reach 2.5:1. Today's dark palette already meets the same bar on black and on `#1a1b26`. `packages/ui/test/palette.test.ts` checks both themes, including text on the header bar and on Diff's added and removed lines.

## Consequences

`pairtty view` now reads the config file. A config with errors stops the viewer with those errors, as it already stopped `show` and `guide`. `@pairtty/ui` declares `chalk`, because the one colour golden (`code.light.80.ansi`) has to force truecolor output in a test without a TTY.
