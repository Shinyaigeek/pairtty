# A version that is already staged is a 409 from npm

ADR 0053 guessed that npm's refusal of a version that is already staged has the word `staged` in it. The `v0.1.2` release gave the real text. Staging `pairtty-linux-x64@0.1.2` a second time, while the first was waiting for approval, answered `npm error code E409` and `409 Conflict - POST https://registry.npmjs.org/-/stage/package/pairtty-linux-x64 - Cannot stage previously published version "0.1.2".` The word `staged` is not in it, so a run that was run again before the approval would have stopped there.

`scripts/npm-publish.ts` now takes `E409`, or that sentence, for a version that is already staged, and goes on to the wait. The test holds the refusal as npm printed it.

## Consequences

- npm gives the same 409 for a version that is published, and the script asks the registry about that before it stages, so the 409 is left for the staged case.
- The text is npm's and can change. A change makes such a rerun fail with npm's message, and the rerun after the approval still passes.
