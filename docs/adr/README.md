# Architecture decision records

Each file records one decision and why it was made, so the next reader does not have to guess or undo it by accident.

Every pull request that changes code adds an ADR in the same pull request. A change with one small decision gets one paragraph. A pull request with several separate decisions gets one file for each.

## Add an ADR

1. Find the highest number in this directory and add one.
2. Create `NNNN-short-slug.md` from this template:

   ```md
   # Short title of the decision

   What the situation was, what was decided, and why. One paragraph is often enough.
   ```

3. Add a section only when it earns its place. `## Considered options` is for alternatives someone would otherwise suggest again. `## Consequences` is for effects that are not obvious from the code.

## Change a decision

Do not rewrite an old ADR to match new code. Add a new ADR, and put this frontmatter at the top of the old one:

```md
---
status: superseded by ADR-NNNN
---
```
