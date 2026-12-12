// Match complete literal values within one operation. A replacement must never
// become input for another match, even when two keys share a prefix.
export function credentialFilter(values: readonly string[]) {
  const keys = [...new Set(values.filter(Boolean))].sort((a, b) => b.length - a.length);
  function contains(value: string | Buffer) {
    return keys.some(key => value.includes(key));
  }
  function redact(text: string) {
    if (keys.length === 1) return text.replaceAll(keys[0]!, "[REDACTED]");
    if (!contains(text)) return text;
    let output = "", start = 0;
    for (let offset = 0; offset < text.length; offset++) {
      const match = keys.find(key => text.startsWith(key, offset));
      if (!match) continue;
      output += text.slice(start, offset) + "[REDACTED]";
      offset += match.length - 1;
      start = offset + 1;
    }
    return output + text.slice(start);
  }
  return { contains, redact };
}

export function modelDiagnostic(message: string, ...keys: (string | undefined)[]) {
  // Do not reproduce dumps of request headers in a model error.
  if (/\b(?:authorization|x-api-key|api[_-]?key|cookie)["']?\s*[:=]/i.test(message))
    return "[REDACTED]";
  const values = keys.flatMap(key => key ? [key, JSON.stringify(key).slice(1, -1)] : []);
  return credentialFilter(values).redact(message);
}
