/**
 * Zero-dependency RFC 8259 JSON raw numeric lexeme extractor.
 *
 * The Solvemoor Client API serializes USD amounts (`balance`, `cost`, `prices`,
 * `price_usd`) as JSON numbers with up to 8 decimal places (NUMERIC(18,8)).
 * Parsing through IEEE-754 `number` can drop trailing precision or drift on
 * large values; this scanner extracts the exact numeric lexemes directly from
 * the raw JSON text without touching `Number`.
 */

export type RawNumberMap = Map<string, string>;

const PATH_SEP = "\u0000";

export function makeJsonPath(...segments: ReadonlyArray<string | number>): string {
  return segments.map(String).join(PATH_SEP);
}

/**
 * Walks a valid JSON text and records every JSON number token keyed by its
 * structural path (encoded via `makeJsonPath`).
 */
export function extractJsonNumbers(raw: string): RawNumberMap {
  const out: RawNumberMap = new Map();
  let pos = 0;
  const len = raw.length;

  function skipWs(): void {
    while (pos < len) {
      const ch = raw.charCodeAt(pos);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
        pos++;
      } else {
        break;
      }
    }
  }

  function readString(): string {
    // Assumes raw[pos] === '"'
    const start = pos;
    pos++;
    while (pos < len) {
      const ch = raw.charCodeAt(pos);
      if (ch === 92 /* \ */) {
        pos += 2;
        continue;
      }
      if (ch === 34 /* " */) {
        pos++;
        return JSON.parse(raw.slice(start, pos)) as string;
      }
      pos++;
    }
    throw new SyntaxError("Unterminated JSON string");
  }

  function readNumber(): string {
    const start = pos;
    if (pos < len && raw.charCodeAt(pos) === 45 /* - */) pos++;
    while (pos < len && isDigit(raw.charCodeAt(pos))) pos++;
    if (pos < len && raw.charCodeAt(pos) === 46 /* . */) {
      pos++;
      while (pos < len && isDigit(raw.charCodeAt(pos))) pos++;
    }
    if (pos < len && (raw.charCodeAt(pos) === 101 /* e */ || raw.charCodeAt(pos) === 69 /* E */)) {
      pos++;
      if (pos < len && (raw.charCodeAt(pos) === 43 /* + */ || raw.charCodeAt(pos) === 45 /* - */)) {
        pos++;
      }
      while (pos < len && isDigit(raw.charCodeAt(pos))) pos++;
    }
    return raw.slice(start, pos);
  }

  function parseValue(path: string[]): void {
    skipWs();
    if (pos >= len) return;
    const ch = raw.charCodeAt(pos);

    if (ch === 123 /* { */) {
      pos++;
      skipWs();
      if (pos < len && raw.charCodeAt(pos) === 125 /* } */) {
        pos++;
        return;
      }
      while (pos < len) {
        skipWs();
        if (raw.charCodeAt(pos) !== 34) {
          throw new SyntaxError("Expected string key in JSON object");
        }
        const key = readString();
        skipWs();
        if (raw.charCodeAt(pos) !== 58 /* : */) {
          throw new SyntaxError("Expected ':' after JSON object key");
        }
        pos++;
        path.push(key);
        parseValue(path);
        path.pop();
        skipWs();
        const next = raw.charCodeAt(pos);
        if (next === 44 /* , */) {
          pos++;
          continue;
        }
        if (next === 125 /* } */) {
          pos++;
          return;
        }
        throw new SyntaxError("Expected ',' or '}' in JSON object");
      }
      return;
    }

    if (ch === 91 /* [ */) {
      pos++;
      skipWs();
      if (pos < len && raw.charCodeAt(pos) === 93 /* ] */) {
        pos++;
        return;
      }
      let idx = 0;
      while (pos < len) {
        path.push(String(idx));
        parseValue(path);
        path.pop();
        idx++;
        skipWs();
        const next = raw.charCodeAt(pos);
        if (next === 44 /* , */) {
          pos++;
          continue;
        }
        if (next === 93 /* ] */) {
          pos++;
          return;
        }
        throw new SyntaxError("Expected ',' or ']' in JSON array");
      }
      return;
    }

    if (ch === 34 /* " */) {
      readString();
      return;
    }

    if (ch === 116 /* t */ && raw.startsWith("true", pos)) {
      pos += 4;
      return;
    }
    if (ch === 102 /* f */ && raw.startsWith("false", pos)) {
      pos += 5;
      return;
    }
    if (ch === 110 /* n */ && raw.startsWith("null", pos)) {
      pos += 4;
      return;
    }

    if (ch === 45 /* - */ || isDigit(ch)) {
      const lexeme = readNumber();
      if (path.length > 0) {
        out.set(path.join(PATH_SEP), lexeme);
      }
      return;
    }

    throw new SyntaxError(`Unexpected token in JSON at position ${pos}`);
  }

  try {
    parseValue([]);
  } catch {
    // Caller parses the full payload with JSON.parse and handles syntax errors.
  }

  return out;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}
