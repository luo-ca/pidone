const cell = v => /[",\r\n]/.test(v) ? '"' + v.replaceAll('"','""') + '"' : v;
export function encode(rows) { return rows.map(row => row.map(cell).join(",")).join("\n"); }
