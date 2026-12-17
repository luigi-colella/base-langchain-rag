/**
 * Narrowing of values that the program's logic guarantees, such as an array item at an index in
 * range or a regular expression group that always matches. A violation is a bug: it throws.
 */
export function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new TypeError('a value expected by the program is missing')
  }
  return value
}
