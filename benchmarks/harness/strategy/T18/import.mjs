// preview(format, text, existing) -> { rows, errors: [{row,field}], skipped }
// commit(repo, previewResult) -> added count
export function preview(format, text, existing) {
  return { rows: JSON.parse(text), errors: [], skipped: 0 };
}
export function commit(repo, result) { return 0; }
