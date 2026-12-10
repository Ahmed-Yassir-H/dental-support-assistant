import { describe, expect, it } from "vitest";
import { checkUpload, cleanFilename, MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";
import { buildDocx, buildPdf } from "../scripts/lib/doc-builders";

const text = (s: string) => new TextEncoder().encode(s);
const pdf = buildPdf([{ text: "Opening hours: 8am to 6pm." }]);
const docx = buildDocx([{ text: "Prices" }]);

describe("checkUpload: the real type must match the name", () => {
  it("accepts real PDF, DOCX and TXT files", () => {
    expect(checkUpload("hours.pdf", pdf).type).toBe("pdf");
    expect(checkUpload("prices.DOCX", docx).type).toBe("docx");
    expect(checkUpload("notes.txt", text("Hello")).type).toBe("txt");
  });

  it("rejects files whose contents don't match their extension", () => {
    expect(() => checkUpload("notes.txt", pdf)).toThrow(/really a PDF/);
    expect(() => checkUpload("report.pdf", text("<html><script>alert(1)</script></html>"))).toThrow(
      /not a PDF/,
    );
    expect(() => checkUpload("prices.docx", pdf)).toThrow(/not a Word document/);
    expect(() => checkUpload("setup.txt", new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toThrow(/Windows program/);
    expect(() => checkUpload("photo.txt", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toThrow(/PNG/);
  });

  it("rejects types that aren't on the allow-list, whatever their contents", () => {
    for (const name of ["page.html", "logo.svg", "script.js", "old.doc", "noextension"]) {
      expect(() => checkUpload(name, text("hello")), name).toThrow(/Only PDF, DOCX and TXT/);
    }
    // A trick name: the real extension is the last one.
    expect(() => checkUpload("hours.pdf.html", pdf)).toThrow(/Only PDF, DOCX and TXT/);
  });

  it("rejects empty and oversized files with the right status", () => {
    expect(() => checkUpload("a.txt", new Uint8Array())).toThrow(/empty/);
    try {
      checkUpload("big.txt", new Uint8Array(MAX_UPLOAD_BYTES + 1).fill(97));
      expect.unreachable();
    } catch (error) {
      expect((error as { status: number }).status).toBe(413);
    }
  });
});

describe("cleanFilename", () => {
  it("keeps only the file's own name, without paths or control characters", () => {
    expect(cleanFilename("C:\\fakepath\\prices.pdf")).toBe("prices.pdf");
    expect(cleanFilename("../../etc/passwd.txt")).toBe("passwd.txt");
    expect(cleanFilename("bad\u0000name\u001f.txt")).toBe("badname.txt");
    expect(cleanFilename("   ")).toBe("untitled");
  });
});
