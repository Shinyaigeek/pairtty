// Ink, wrap-ansi, cli-truncate and widest-line measure every cell with the `string-width` package,
// whose per-grapheme \p{RGI_Emoji} regex test was half of a frame's CPU time under Bun.
// tsconfig.json points "string-width" here; Bun.stringWidth is Bun's native drop-in for it.
type Options = { ambiguousIsNarrow?: boolean; countAnsiEscapeCodes?: boolean };

export default function stringWidth(text: string, options: Options = {}): number {
  return Bun.stringWidth(text, { ambiguousIsNarrow: options.ambiguousIsNarrow ?? true, countAnsiEscapeCodes: options.countAnsiEscapeCodes ?? false });
}
