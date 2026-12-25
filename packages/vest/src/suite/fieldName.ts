/** `rows[0].s` and `rows.0.s` name the same field. */
export function normalizeFieldName(name: string): string {
  return name.replace(/\[(\d+)\]/g, '.$1').replace(/^\./, '');
}

// The number of spellings doubles with every numeric part.
const MAX_MIXED_PARTS = 6;

/**
 * The ways a test may spell these names. Tests are matched by exact name, so
 * a changed() or blocked `rows.0.s` must also list `rows[0].s`. A name with
 * more than six numeric parts is listed as given, with dots only and with
 * brackets only, not in every mix of the two.
 */
export function fieldSpellings(names: string[]): string[] {
  return [...new Set(names.flatMap(name => [name, ...spellings(name)]))];
}

function spellings(name: string): string[] {
  const dotted = normalizeFieldName(name);
  const parts = dotted.split('.');
  if (parts.filter(isIndex).length > MAX_MIXED_PARTS) {
    return [dotted, parts.reduce(bracketed, '')];
  }
  return parts.reduce(
    (prefixes, part) =>
      prefixes.flatMap(prefix =>
        isIndex(part)
          ? [joined(prefix, part), bracketed(prefix, part)]
          : [joined(prefix, part)],
      ),
    [''],
  );
}

function isIndex(part: string): boolean {
  return /^\d+$/.test(part);
}

function joined(prefix: string, part: string): string {
  return prefix ? `${prefix}.${part}` : part;
}

function bracketed(prefix: string, part: string): string {
  return isIndex(part) ? `${prefix}[${part}]` : joined(prefix, part);
}
