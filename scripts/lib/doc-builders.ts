// Builds small but real .docx and .pdf files from plain text. Used to make the
// sample clinic documents and the test files, so we never commit mystery
// binaries: anyone can read exactly what's inside.
import { strToU8, zipSync } from "fflate";

export type Paragraph = { text: string; heading?: boolean };

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

/** A minimal Word document: the three parts every .docx needs. */
export function buildDocx(paragraphs: Paragraph[], contentTypes = CONTENT_TYPES): Uint8Array {
  const body = paragraphs
    .map(
      (p) =>
        `<w:p>${p.heading ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : ""}` +
        `<w:r>${p.heading ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${xmlEscape(p.text)}</w:t></w:r></w:p>`,
    )
    .join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  // A fixed timestamp: ZIP files record each entry's time, so without this the
  // same text gave different bytes on every run and was uploaded twice
  // (duplicate detection compares file contents).
  return zipSync(
    {
      "[Content_Types].xml": strToU8(contentTypes),
      "_rels/.rels": strToU8(ROOT_RELS),
      "word/document.xml": strToU8(document),
    },
    { mtime: new Date("2026-01-01T00:00:00Z") },
  );
}

function wrap(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const out: string[] = [];
  let current = "";
  for (const word of line.split(" ")) {
    if (current && current.length + 1 + word.length > width) {
      out.push(current);
      current = word;
    } else current = current ? `${current} ${word}` : word;
  }
  if (current) out.push(current);
  return out;
}

/**
 * A minimal text PDF (A4, Helvetica). Each paragraph is followed by a blank
 * line; long lines wrap; pages break every `linesPerPage` lines. ASCII only.
 */
export function buildPdf(paragraphs: Paragraph[], { linesPerPage = 44 } = {}): Uint8Array {
  const lines = paragraphs.flatMap((p) => [...wrap(p.text, 88), ""]);
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) pages.push(lines.slice(i, i + linesPerPage));

  const pdfEscape = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, "?");
  const objects: string[] = [];
  const add = (body: string) => objects.push(body); // new length = this object's number (1-based)

  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // Pages: filled in once we know the page objects
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const pageRefs: string[] = [];
  for (const pageLines of pages) {
    const text = pageLines.map((l) => `(${pdfEscape(l)}) Tj T*`).join("\n");
    const stream = `BT /F1 11 Tf 15 TL 56 790 Td\n${text}\nET`;
    const contentRef = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageRef = add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentRef} 0 R >>`,
    );
    pageRefs.push(`${pageRef} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.join(" ")}] /Count ${pageRefs.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return strToU8(pdf);
}

export const toPlainText = (paragraphs: Paragraph[]) => paragraphs.map((p) => p.text).join("\n\n") + "\n";
