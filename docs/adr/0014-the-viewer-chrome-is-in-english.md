# The viewer chrome is in English

The viewer's buttons were in Japanese (`[送信]`, `[キャンセル]`, `[◀ 前]`, `[次 ▶]`, `[質問]`, `[解除]`) while the README, the usage text, the hints in the footer and the guide were in English. A public project with an English README should not greet a user with buttons they may not read, and the skill told the agent to tell the user to click `送信`. The labels are now `[Send]`, `[Cancel]`, `[Prev]`, `[Next]`, `[Ask]` and `[Unfocus]`. The labels live in two tables, `BUTTONS` in `packages/viewer/src/view.ts` and `footerButtons` in `packages/viewer/src/frame.ts`, plus the Choice button in `packages/ui/src/components/interactive.tsx`, so a translation layer was not added. If localisation is ever wanted, those three places are where it goes.

The examples and tests keep their Japanese content on purpose. Wide characters count as two cells, and the golden renders at 40, 80 and 160 columns and the e2e that types Japanese through tmux are what hold the width table and the text field to that. The one personal handle in the examples became a generic one.

`pairtty --version` (and `-v`) now prints the version from `packages/cli/package.json`, which Bun inlines into the compiled binary. The usage text shows the same version, so a bug report can name the build.
