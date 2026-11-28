---
id: NNNN
title: What was decided, in terms of state and invariants
status: proposed
date: YYYY-MM-DD
supersedes:
governs:
  - packages/store/src/feedback/feedback.repository.ts
checks:
  - tlc tla/Xxx/Xxx.tla tla/Xxx/Holds.cfg holds TypeOK SomeInvariant
  - tlc tla/Xxx/Xxx.tla tla/Xxx/Rejected.cfg violates SomeInvariant
  - quint verify quint/Xxx/xxx.qnt XxxSmall holds SomeInvariant
  - quint run quint/Xxx/xxx.qnt XxxSmall holds SomeInvariant
  - quint test quint/Xxx/xxx.qnt XxxTests
  - bun packages/store/test/xxx.test.ts :: the test's exact title
---

# NNNN. Title

## Context

What happened and what has to hold. How the hole was found (which model, which counterexample) and the steps on the real code.

## Decision

Each property, under the same name as the spec's invariant.

| Property | Where it is guaranteed | Result |
| -------- | ---------------------- | ------ |
|          |                        |        |

## Rejected designs

One per `violates` check, with its counterexample in a few lines.

## Model and code

Which lines of the code each action of the model stands for. What the model leaves out, and what that assumes.

## Consequences

What this decision rules out from now on, and what should make someone revisit it.
