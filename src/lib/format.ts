export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes;
  let unit = "B";
  for (const next of units) {
    value /= 1024;
    unit = next;
    if (value < 1024) break;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
}

export function formatModified(modifiedUnix: number | null): string {
  if (modifiedUnix === null) return "-";
  return new Date(modifiedUnix * 1000).toLocaleString("ko-KR");
}
