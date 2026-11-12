# Split into packages with one-way dependencies

The code was one `src/` tree, and nothing stopped a test or a module from importing anything. We split it into `@pairtty/store` <- `@pairtty/ui` <- `@pairtty/viewer` <- `pairtty` (`packages/cli`), plus `@pairtty/e2e`, which imports none of them. `test/boundaries.test.ts` fails on an import against that direction or one a package does not declare.

More e2e tests did not strictly need the split. It earned its place because the e2e package cannot reach internals, and because it removed the two imports that pointed backwards: the `Key` type moved to `ui/library`, and the kitty encoding moved from `viewer` to `ui`.

## Considered options

- **Barrel files.** Each package lists one `exports` entry per module instead. `pairtty feedback` must not load React and Ink just to read a file, and a barrel in `ui` would load them on any import.
- **More packages, such as the pure text renderers on their own.** Nothing imports them apart from `ui` and `viewer`, so a further split adds manifests without adding a boundary anyone needs.
