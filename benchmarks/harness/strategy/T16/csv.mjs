// Matrix of string cells -> CSV with LF records and no final LF.
export function encode(rows) { return rows.map(row => row.join(",")).join("\n"); }
