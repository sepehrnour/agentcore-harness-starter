// Minimal SSE parser: only the subset the proxy emits (data fields, comments).
export function createSseParser(onData: (json: string) => void) {
  let buffer = "";
  return {
    push(chunk: string) {
      buffer += chunk;
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const rawEvent = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const dataLines = rawEvent
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart());
        if (dataLines.length > 0) onData(dataLines.join("\n"));
      }
    },
  };
}
