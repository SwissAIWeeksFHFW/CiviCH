// Co-authored-by: Claude Code <noreply@anthropic.com>
// Fill {name} placeholders in catalogue strings. Unknown names stay as-is so
// a missing value is visible instead of silently dropped.
export function format(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? (values[name] ?? match) : match,
  );
}
