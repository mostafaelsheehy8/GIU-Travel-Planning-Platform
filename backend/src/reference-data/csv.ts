/**
 * A small CSV reader for the official reference datasets: a header row, comma
 * separators, optional double quotes ("" is a literal quote), CRLF or LF line
 * ends. Values are trimmed but otherwise kept exactly as written.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = splitRows(text.replace(/^\uFEFF/, ''));
  if (rows.length === 0) return [];

  const header = rows[0].map((name) => name.trim());
  return rows.slice(1).map((cells, index) => {
    if (cells.length !== header.length) {
      throw new Error(
        `Row ${index + 2} has ${cells.length} values; the header has ${header.length}`,
      );
    }
    return Object.fromEntries(header.map((name, i) => [name, cells[i].trim()]));
  });
}

function splitRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error('A quoted value is not closed');
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Ignore blank lines, such as a trailing newline.
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}
