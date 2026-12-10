// Decides what an uploaded file really is, from its bytes, not its name.
//
// Based on the "Fix - Upload file-type spoofing" pattern: the browser sends a
// filename and a MIME type, and an attacker controls both. So:
//   1. The extension must be on our allow-list (.pdf, .docx, .txt).
//   2. The file's first bytes ("magic bytes") must match that extension.
//   3. The parser must then actually be able to read it (see extract.ts).
// We never save the file itself or serve it back, only the text inside.

export type DocType = "pdf" | "docx" | "txt";

/** Vercel rejects request bodies over 4.5 MB, so we stay under that. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const ALLOWED: Record<string, DocType> = { ".pdf": "pdf", ".docx": "docx", ".txt": "txt" };

/** An upload problem we can explain to the user, with the HTTP status to send. */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

const startsWith = (bytes: Uint8Array, signature: number[]) =>
  signature.every((byte, i) => bytes[i] === byte);

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // "PK\3\4": .docx files are ZIP archives
/** Other well-known binary formats, so we can say what a fake .txt really is. */
const KNOWN_BINARY: [string, number[]][] = [
  ["a PDF", PDF],
  ["a ZIP or Office file", ZIP],
  ["an old Office (.doc) file", [0xd0, 0xcf, 0x11, 0xe0]],
  ["a Windows program", [0x4d, 0x5a]], // "MZ"
  ["a PNG image", [0x89, 0x50, 0x4e, 0x47]],
  ["a JPEG image", [0xff, 0xd8, 0xff]],
  ["a GIF image", [0x47, 0x49, 0x46, 0x38]],
];

/**
 * A safe name to display. Browsers may send "C:\fakepath\x.pdf" or an
 * attacker may send "../../x.pdf"; we keep only the last part and remove
 * control characters. (We never use it as a file path anyway.)
 */
export function cleanFilename(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return cleaned || "untitled";
}

export function checkUpload(filename: string, bytes: Uint8Array): { type: DocType; filename: string } {
  const name = cleanFilename(filename);
  if (bytes.length === 0) throw new UploadError("The file is empty.", 400);
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new UploadError("The file is larger than 4 MB. Split it into smaller documents.", 413);
  }

  const extension = name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
  const claimed = ALLOWED[extension];
  if (!claimed) throw new UploadError("Only PDF, DOCX and TXT files can be uploaded.", 415);

  if (claimed === "pdf" && !startsWith(bytes, PDF)) {
    throw new UploadError("This file is named .pdf but its contents are not a PDF.", 415);
  }
  if (claimed === "docx" && !startsWith(bytes, ZIP)) {
    throw new UploadError("This file is named .docx but its contents are not a Word document.", 415);
  }
  if (claimed === "txt") {
    const actual = KNOWN_BINARY.find(([, signature]) => startsWith(bytes, signature));
    if (actual) throw new UploadError(`This file is named .txt but it is really ${actual[0]}.`, 415);
  }
  return { type: claimed, filename: name };
}
