import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extractSections, normalizeText } from "@/lib/documents/extract";
import { buildDocx, buildPdf } from "../scripts/lib/doc-builders";

const utf8 = (s: string) => new TextEncoder().encode(s);

describe("PDF", () => {
  it("extracts text page by page, with page numbers", async () => {
    const paragraphs = Array.from({ length: 30 }, (_, i) => ({ text: `Paragraph number ${i + 1} about fillings.` }));
    const sections = await extractSections("pdf", buildPdf(paragraphs, { linesPerPage: 20 }));
    expect(sections.map((s) => s.page)).toEqual([1, 2, 3]);
    expect(sections[0].text).toContain("Paragraph number 1 about fillings.");
    expect(sections[2].text).toContain("Paragraph number 30");
  });

  it("rejects a damaged PDF and a PDF with no text", async () => {
    const damaged = utf8("%PDF-1.4\nthis is not really a pdf");
    await expect(extractSections("pdf", damaged)).rejects.toThrow(/couldn't be read|No text found/);
    await expect(extractSections("pdf", buildPdf([{ text: "" }]))).rejects.toThrow(/No text found/);
  });
});

describe("DOCX", () => {
  it("extracts paragraphs", async () => {
    const sections = await extractSections(
      "docx",
      buildDocx([{ text: "Prices", heading: true }, { text: "A check-up costs $60 & takes 30 minutes." }]),
    );
    expect(sections[0].text).toBe("Prices\n\nA check-up costs $60 & takes 30 minutes.");
  });

  it("rejects a ZIP that isn't a Word document", async () => {
    const zip = zipSync({ "hello.txt": strToU8("hello") });
    await expect(extractSections("docx", zip)).rejects.toThrow(/isn't a real Word document/);
  });

  it("rejects a macro-enabled document renamed to .docx", async () => {
    const docm = buildDocx(
      [{ text: "Hi" }],
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>',
    );
    await expect(extractSections("docx", docm)).rejects.toThrow(/isn't a real Word document/);
  });

  it("rejects a zip bomb before unpacking it", async () => {
    // 60 MB of zeros compresses to about 60 KB: small upload, huge when unpacked.
    const bomb = zipSync({
      "[Content_Types].xml": strToU8("x"),
      "word/document.xml": new Uint8Array(60 * 1024 * 1024),
    });
    expect(bomb.length).toBeLessThan(200 * 1024);
    await expect(extractSections("docx", bomb)).rejects.toThrow(/far too large/);
  });

  it("can't be fooled by a ZIP that lies about its unpacked size", () => {
    // The safety argument in extract.ts: fflate never writes more than the
    // size an entry declares, so a lie only truncates that entry.
    const zip = zipSync({ "word/document.xml": new Uint8Array(5_000_000).fill(97) });
    const view = new DataView(zip.buffer);
    view.setUint32(22, 100, true); // local header: "uncompressed size = 100"
    for (let i = zip.length - 22; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x02014b50) {
        view.setUint32(i + 24, 100, true); // central directory: same lie
        break;
      }
    }
    const files = unzipSync(zip);
    expect(files["word/document.xml"].length).toBe(100);
  });
});

describe("TXT", () => {
  it("reads UTF-8 (with or without a byte-order mark) and UTF-16", async () => {
    expect((await extractSections("txt", utf8("Café opening hours: 8am")))[0].text).toBe("Café opening hours: 8am");
    expect((await extractSections("txt", utf8("﻿With a BOM marker here")))[0].text).toBe("With a BOM marker here");
    const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([..."Notepad Unicode file"].map((c) => c.charCodeAt(0))).buffer)]);
    expect((await extractSections("txt", utf16))[0].text).toBe("Notepad Unicode file");
  });

  it("rejects invalid UTF-8 and binary data", async () => {
    await expect(extractSections("txt", new Uint8Array([0x68, 0x69, 0xff, 0xfe, 0xfd, 0x20, 0x61, 0x62]))).rejects.toThrow(/isn't readable text/);
    await expect(extractSections("txt", utf8("looks like text\u0000but has NUL bytes in it"))).rejects.toThrow(/binary/);
  });

  it("rejects near-empty and overly long documents", async () => {
    await expect(extractSections("txt", utf8("hi"))).rejects.toThrow(/no text/);
    await expect(extractSections("txt", utf8("word ".repeat(70_000)))).rejects.toThrow(/too long/);
  });
});

describe("normalizeText", () => {
  it("tidies whitespace but keeps paragraph breaks", () => {
    expect(normalizeText("  a \t b\r\n\r\n\r\n\r\nc  \n d\u0007")).toBe("a b\n\nc\nd");
  });
});
