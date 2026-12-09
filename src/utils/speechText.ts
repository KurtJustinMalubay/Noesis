export function splitNativeSpeechText(text: string, maxBytes = 3_500): string[] {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  let chunk = "";
  let chunkBytes = 0;

  for (const token of text.match(/\s+|\S+/gu) ?? []) {
    const tokenBytes = encoder.encode(token).length;
    if (chunkBytes + tokenBytes <= maxBytes) {
      chunk += token;
      chunkBytes += tokenBytes;
      continue;
    }

    if (chunk) {
      chunks.push(chunk);
      chunk = "";
      chunkBytes = 0;
    }

    if (tokenBytes <= maxBytes) {
      chunk = token;
      chunkBytes = tokenBytes;
      continue;
    }

    for (const character of token) {
      const characterBytes = encoder.encode(character).length;
      if (chunkBytes + characterBytes > maxBytes && chunk) {
        chunks.push(chunk);
        chunk = "";
        chunkBytes = 0;
      }
      chunk += character;
      chunkBytes += characterBytes;
    }
  }

  if (chunk) chunks.push(chunk);
  return chunks;
}
