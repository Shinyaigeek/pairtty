# Text and fixtures are English, and wide text is tested with fullwidth forms

The repository is going public, and its contributors should need one language to read it. Until now the examples, the component examples, the golden renders, the README screenshots and many tests used Japanese, because Japanese was the wide text at hand. ADR-0014 kept that Japanese on purpose. This replaces that part of ADR-0014. The working tree now has no Japanese text. Git history is not rewritten.

Wide-character behaviour is still tested, with fullwidth forms (U+FF01 to U+FF5E, for example `ＷＩＤＥ ｔｅｘｔ`). They have East Asian Width "F", so the width table, `Bun.stringWidth` and tmux all draw them in 2 cells, and they read as English. Each stand-in keeps the property its test needs. A string that must wrap mid-word has no spaces, a mixed string stays mixed, and a column number in an expectation keeps its cell count. Fullwidth letters have case and NFKC maps them to ASCII, which Japanese does not. Search folds case, so the search tests use fullwidth digits, which have no case. The guide and the component descriptions say that wide text (CJK, fullwidth letters, emoji) is measured as 2 cells. pairtty still supports Japanese and other CJK input. Only the examples changed.

## Considered options

- Keep Japanese in the tests as wide-character fixtures. Real CJK is the most realistic input, but it is the text a contributor cannot read, and the tests are where a contributor reads most.
- Use emoji or Hangul. Emoji widths vary between terminals and fonts more than fullwidth forms do, and Hangul is no easier to read than Japanese for most contributors. Emoji stay in the tests that were already about emoji.
