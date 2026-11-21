# Markdown is a hand-written block parser over the existing renderers

Agents write Markdown by reflex. Asking them to split prose into `Heading`, `Text`, `List` and `Code` statements was friction, and a reason not to draw at all. `Markdown(text)` takes a Markdown string. A pure block parser in `packages/ui/src/text/markdown.ts` turns it into a small typed model (heading, paragraph, bullet or numbered list, fenced code, blockquote, rule, pipe table) whose text already carries pairtty's inline markup, and the component draws each block with what the matching statement draws with: `HeadingView`, `Para`, `ListView`, `drawCode`, `drawTable` and `Rule`, which `Heading`, `Text`, `List`, `Code`, `Table` and `Separator` now render through too. A Markdown document and the equivalent statements therefore produce the same cells, and a change to one renderer changes both. The parser is written by hand because `show` imports every component module for its zod schema, so a Markdown library on that path would cost startup on every render (README "Numbers"), and the subset above fits in under 200 lines. `Markdown` sits in the `layout` group, next to `Heading` and `Text`, which is where an agent looks for prose, and because the render test wants an example file named after every group.

## Considered options

- A Markdown library (`marked`, `micromark`, `markdown-it`). Rejected: it would load on the `show` path for every doc, and most of what it parses (HTML, reference links, footnotes) has no terminal rendering here.
- Links as their text alone. Rejected: in a terminal the URL is what the user wants to copy, so a link draws as `text (url)`.
- A new `prose` group. Rejected: it would need its own example file and would move the one prose component away from `Text` in the guide.
- Escapes handled inside the parser only, by having it emit spans and giving `Para`, `ListView` and `drawTable` a span input. Rejected: three renderers would gain a second input type for one caller, while the escape in `inline` is four lines and gives every text argument the same ability.

## Consequences

- A Markdown statement is one focus and comment target, the same as `Text`. Content the user may want to discuss row by row still belongs in `Table`, `List`, `Steps` or `Choice` statements, and the skill says so.
- pairtty's inline markup gained a backslash escape for `*`, `_`, `` ` `` and `\`, because a Markdown escape has to reach the screen as a literal character and the parser hands `Para` a markup string. `Text` and every other text argument take the same escape, so a program that wrote `\*`, `\_`, `` \` `` or `\\` in text now draws it without the backslash. A link's URL is escaped the same way, so `src/__init__.py` draws as written.
- Nested emphasis is lossy on purpose: the outer marker wins and the inner one is dropped, so `*a **b** c*` draws as italic `a b c` rather than as italic text with raw asterisks, because `inline` does not nest.
- List items carry their own number, so numbered steps with bullet sub-points draw both markers and a list that starts at 3 draws 3. A fenced block inside a list item ends the list, draws as a top-level code block, and the next item continues from its written number.
- The subset is what the parser knows. Indented code blocks, blocks nested inside a blockquote and HTML render as paragraphs or literal text. Soft line breaks join with a space, so prose wrapped at 80 columns in the source rewraps at the pane width; a line that ends in a backslash or two spaces is a hard break.
- Blockquote is the one drawing with no component of its own: the `Bar` view `Callout` draws with, in the border colour, with muted text.
