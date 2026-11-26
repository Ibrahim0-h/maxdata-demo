// Consume complete events; keep the last partial event for the next chunk.
export function consumeEvents(buffer, onEvent) {
  const events = buffer.split(/\r?\n\r?\n/);
  const remaining = events.pop();
  for (const event of events) {
    const lines = event.split(/\r?\n/);
    const type = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
    const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
    if (data) onEvent(type, JSON.parse(data));
  }
  return remaining;
}
