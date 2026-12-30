// Prefix formula-like cells so spreadsheet apps treat them as text.
const cell = value => {
  const text = String(value ?? '');
  const safe = /^\s*[=+\-@]|^[\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};
export const toCsv = rows => rows.map(row => row.map(cell).join(',')).join('\r\n');
