import { describe, expect, it } from "vitest";
import { chunkSections } from "@/lib/documents/chunk";

const sentence = (i: number) => `Sentence ${i} explains one fact about the clinic in plain words.`;

describe("chunkSections", () => {
  it("keeps a short document as one chunk", () => {
    const chunks = chunkSections([{ text: "Opening hours\n\nMonday to Friday, 8am to 6pm." }]);
    expect(chunks).toEqual([{ index: 0, content: "Opening hours\n\nMonday to Friday, 8am to 6pm.", page: undefined }]);
  });

  it("never exceeds the size limit and loses no text", () => {
    const text = Array.from({ length: 12 }, (_, p) =>
      Array.from({ length: 6 }, (_, s) => sentence(p * 10 + s)).join(" "),
    ).join("\n\n");
    const chunks = chunkSections([{ text }], { maxChars: 500, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(500);
    for (let i = 0; i < 120; i++) {
      if (text.includes(sentence(i))) expect(chunks.some((c) => c.content.includes(sentence(i)))).toBe(true);
    }
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it("repeats the end of each chunk at the start of the next (overlap)", () => {
    const text = Array.from({ length: 20 }, (_, i) => sentence(i)).join(" ");
    const [first, second] = chunkSections([{ text }], { maxChars: 400, overlapChars: 120 });
    const lastSentenceOfFirst = first.content.split(/(?<=\.)\s+/).pop()!;
    expect(second.content.startsWith(lastSentenceOfFirst)).toBe(true);
  });

  it("never mixes two PDF pages in one chunk", () => {
    const chunks = chunkSections([
      { text: "Page one text.", page: 1 },
      { text: "Page two text.", page: 2 },
    ]);
    expect(chunks.map((c) => [c.page, c.content])).toEqual([
      [1, "Page one text."],
      [2, "Page two text."],
    ]);
  });

  it("cuts text with no sentence breaks at word boundaries", () => {
    const text = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
    const chunks = chunkSections([{ text }], { maxChars: 300, overlapChars: 0 });
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(300);
      expect(c.content).not.toMatch(/^\S*\d \S*$/); // sanity: real words, not fragments
    }
    expect(chunks.map((c) => c.content).join(" ")).toBe(text);
  });

  it("keeps line breaks when splitting long blocks (PDF headings stay on their own line)", () => {
    const text = `Complaints\n${Array.from({ length: 30 }, (_, i) => sentence(i)).join(" ")}`;
    const [first] = chunkSections([{ text, page: 1 }], { maxChars: 400, overlapChars: 0 });
    expect(first.content.startsWith("Complaints\nSentence 0")).toBe(true);
  });
});
