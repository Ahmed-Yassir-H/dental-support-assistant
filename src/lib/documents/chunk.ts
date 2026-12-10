// Splits a document's text into short passages ("chunks").
//
// Why chunk at all?
// - Search works on meaning, and one embedding can only describe a passage
//   well if the passage is about one thing. A whole price list as a single
//   vector would match everything a little and nothing well.
// - Citations should point at the exact passage, not "somewhere in the PDF".
// - We send only the best few chunks to the chat model: less text, lower cost.
//
// How: keep paragraphs whole when they fit; split long paragraphs at sentence
// ends; split giant sentences at word boundaries. Each chunk starts with the
// last sentence or so of the previous one ("overlap"), so a fact that falls on
// a boundary is still complete in at least one chunk. Chunks never span two
// PDF pages, so every citation has one page number.
import type { TextSection } from "./extract";

export type Chunk = { index: number; content: string; page?: number };

export const CHUNK_DEFAULTS = { maxChars: 1000, overlapChars: 150 };

/** Breaks one paragraph into pieces no longer than maxChars. */
function splitLong(paragraph: string, maxChars: number): string[] {
  if (paragraph.length <= maxChars) return [paragraph];
  const pieces: string[] = [];
  let current = "";
  const push = () => {
    if (current) pieces.push(current);
    current = "";
  };
  const append = (text: string, separator: string) => {
    if (current && current.length + separator.length + text.length > maxChars) push();
    current = current ? `${current}${separator}${text}` : text;
  };

  // Keep line breaks (PDF pages and lists rely on them); split lines into
  // sentences at . ! ? followed by whitespace.
  for (const line of paragraph.split("\n")) {
    line.split(/(?<=[.!?])\s+/).forEach((sentence, i) => {
      const separator = i === 0 ? "\n" : " ";
      if (sentence.length <= maxChars) return append(sentence, separator);
      // A "sentence" longer than a whole chunk: cut at word boundaries.
      push();
      for (const word of sentence.split(/\s+/)) append(word.slice(0, maxChars), " ");
      push();
    });
  }
  push();
  return pieces;
}

/** The end of a chunk to repeat at the start of the next: whole sentences if possible. */
function overlapTail(chunk: string, overlapChars: number) {
  if (overlapChars <= 0 || chunk.length <= overlapChars) return "";
  const tail = chunk.slice(-overlapChars);
  const sentenceStart = tail.search(/(?<=[.!?])\s+\S/);
  if (sentenceStart >= 0) return tail.slice(sentenceStart).trim();
  const wordStart = tail.indexOf(" ");
  return wordStart >= 0 ? tail.slice(wordStart + 1) : "";
}

export function chunkSections(
  sections: TextSection[],
  { maxChars, overlapChars } = CHUNK_DEFAULTS,
): Chunk[] {
  const chunks: Chunk[] = [];

  // Long paragraphs are cut into pieces that leave room for the overlap, so a
  // piece plus the previous chunk's tail still fits in one chunk.
  const pieceLimit = Math.max(1, maxChars - overlapChars - 2);

  for (const section of sections) {
    const pieces = section.text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .flatMap((p) => (p.length <= maxChars ? [p] : splitLong(p, pieceLimit)));

    let current = "";
    const emit = () => {
      if (current) chunks.push({ index: chunks.length, content: current, page: section.page });
    };

    for (const piece of pieces) {
      if (!current) {
        current = piece;
      } else if (current.length + 2 + piece.length <= maxChars) {
        current = `${current}\n\n${piece}`;
      } else {
        emit();
        const tail = overlapTail(current, overlapChars);
        current = tail && tail.length + 2 + piece.length <= maxChars ? `${tail}\n\n${piece}` : piece;
      }
    }
    emit();
  }
  return chunks;
}
