// Co-authored-by: Claude Code <noreply@anthropic.com>
// Test helper. Intl's separators and spaces depend on the ICU build: CHF
// grouping is "'" on some Node versions and "’" on others, and spaces may be
// no-break (U+00A0, U+202F). Tests compare plainLabel(x), so they check the
// label rather than which code point this ICU picked (#150).

/** The label with ICU's no-break spaces and typographic apostrophe made plain. */
export function plainLabel(label: string): string {
  return label.replace(/[  ]/g, " ").replace(/’/g, "'");
}
