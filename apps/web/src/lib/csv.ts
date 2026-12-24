// A small, dependency-free CSV parser (RFC 4180). Little Hotelier's export
// quotes any field containing a comma — e.g. a multi-room booking's room list
// "204, 205" or room types "Cuádruple Jacuzzi,Quíntuple Balcón" — so a naive
// split on commas would corrupt those rows. This handles quoted fields,
// escaped quotes (""), and commas/newlines inside quotes.

export interface ParsedCsv {
  headers: string[];
  // One object per data row, keyed by header. Extra/short rows are tolerated.
  rows: Record<string, string>[];
}

// Tokenize into a grid of string cells, honouring quotes.
function toGrid(text: string): string[][] {
  // Normalise newlines and strip a UTF-8 BOM if present.
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const grid: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++; // skip the escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      grid.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  // Flush the trailing field/row unless the file ended on a clean newline.
  if (field !== "" || row.length > 0) {
    row.push(field);
    grid.push(row);
  }
  return grid;
}

export function parseCsv(text: string): ParsedCsv {
  const grid = toGrid(text).filter(
    // Drop fully blank lines (a single empty cell).
    (r) => !(r.length === 1 && r[0].trim() === ""),
  );
  if (grid.length === 0) return { headers: [], rows: [] };

  const headers = grid[0].map((h) => h.trim());
  const rows = grid.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cells[idx] ?? "").trim();
    });
    return obj;
  });
  return { headers, rows };
}
