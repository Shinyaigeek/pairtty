# One root tsconfig and a hoisted install

react-lang draws through Ink because `tsconfig.json` aliases `@openuidev/react-lang`, `react-native`, `react-devtools-core` and `string-width`, and Bun applies those aliases at runtime and at compile time. Bun takes the nearest tsconfig above the importing file. A workspace would normally give each package its own tsconfig, which would hide the aliases from that package. So the workspace keeps exactly one `tsconfig.json`, at the root.

`bunfig.toml` sets `linker = "hoisted"`, because the aliases must also apply to Ink and react-lang inside the root `node_modules`, and one alias target is a path in that directory.

## Consequences

Do not add a `tsconfig.json` to a package, and do not switch to the isolated linker. `packages/ui/test/seams.test.tsx` fails if an alias stops applying.
