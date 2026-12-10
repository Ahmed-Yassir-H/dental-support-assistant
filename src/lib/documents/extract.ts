// Gets plain text out of an uploaded PDF, DOCX or TXT file.
//
// Each format has its own risk:
// - PDF: complex format, and pdf.js before 4.2.67 could be tricked into
//   running code via a font (CVE-2024-4367, which abused `eval`). The pdf.js
//   bundled in unpdf contains no eval or new Function at all, so that path
//   doesn't exist here. We also cap the page count.
// - DOCX: really a ZIP archive. A "zip bomb" is a tiny file that unpacks to
//   gigabytes. We unpack it ourselves with hard limits first, then give the
//   Word parser a rebuilt copy that can't be bigger than those limits.
// - TXT: has no signature, so we prove it's text by decoding it strictly.
import "server-only";
import { unzipSync, zipSync, type Unzipped } from "fflate";
import mammoth from "mammoth";
import { extractText as extractPdfText, getDocumentProxy } from "unpdf";
import { UploadError, type DocType } from "./file-type";

/** A piece of extracted text. PDFs give one per page, so citations can say "page 3". */
export type TextSection = { text: string; page?: number };

export const LIMITS = {
  maxPdfPages: 300,
  /** Total text we accept from one document (about 75 pages of dense text). */
  maxTextChars: 300_000,
  zipMaxEntries: 2_000,
  zipMaxUnpackedBytes: 50 * 1024 * 1024,
};

const WORD_MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";

/** Tidies whitespace while keeping paragraph breaks (blank lines). */
export function normalizeText(text: string) {
  return (
    text
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

async function extractPdf(bytes: Uint8Array): Promise<TextSection[]> {
  let pdf;
  try {
    // pdf.js takes ownership of the buffer it's given, so pass a copy.
    pdf = await getDocumentProxy(bytes.slice());
  } catch (error) {
    if ((error as { name?: string }).name === "PasswordException") {
      throw new UploadError("This PDF is password-protected. Remove the password and upload it again.", 422);
    }
    throw new UploadError("This PDF couldn't be read. It may be damaged.", 422);
  }
  try {
    if (pdf.numPages > LIMITS.maxPdfPages) {
      throw new UploadError(`This PDF has ${pdf.numPages} pages; the limit is ${LIMITS.maxPdfPages}.`, 413);
    }
    const { text } = await extractPdfText(pdf, { mergePages: false });
    return text.map((pageText, i) => ({ text: normalizeText(pageText), page: i + 1 }));
  } finally {
    await pdf.loadingTask.destroy(); // frees pdf.js's memory and worker
  }
}

/** Unpacks a ZIP with limits. Sizes come from the archive's own index, checked before unpacking. */
function unzipWithLimits(bytes: Uint8Array): Unzipped {
  let entries = 0;
  let declaredTotal = 0;
  try {
    return unzipSync(bytes, {
      filter(file) {
        entries += 1;
        declaredTotal += file.originalSize;
        if (entries > LIMITS.zipMaxEntries || declaredTotal > LIMITS.zipMaxUnpackedBytes) {
          throw new UploadError("This Word file unpacks to something far too large.", 413);
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof UploadError) throw error;
    throw new UploadError("This .docx file is damaged or isn't a real Word document.", 422);
  }
}

async function extractDocx(bytes: Uint8Array): Promise<TextSection[]> {
  const files = unzipWithLimits(bytes);

  // A real .docx says it's a Word document in [Content_Types].xml. This also
  // rejects macro-enabled .docm files renamed to .docx.
  const contentTypes = files["[Content_Types].xml"];
  const isWord =
    contentTypes &&
    files["word/document.xml"] &&
    new TextDecoder().decode(contentTypes).includes(WORD_MAIN);
  if (!isWord) throw new UploadError("This .docx file isn't a real Word document.", 415);

  // fflate never writes more than each entry's declared size, so the rebuilt
  // archive is bounded even if the original lied about its sizes.
  const rebuilt = zipSync(files, { level: 0 });
  try {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(rebuilt) });
    return [{ text: normalizeText(value) }];
  } catch {
    throw new UploadError("This Word document couldn't be read. It may be damaged.", 422);
  }
}

function extractTxt(bytes: Uint8Array): TextSection[] {
  let text: string;
  try {
    // Windows Notepad's "Unicode" files are UTF-16 with a marker at the start.
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      text = new TextDecoder("utf-16le", { fatal: true }).decode(bytes.subarray(2));
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      text = new TextDecoder("utf-16be", { fatal: true }).decode(bytes.subarray(2));
    } else {
      // fatal: true throws on invalid UTF-8 instead of inserting "?" symbols.
      // ignoreBOM: false (the default) strips a UTF-8 byte-order mark.
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
  } catch {
    throw new UploadError("This .txt file isn't readable text. Save it as UTF-8 and try again.", 415);
  }
  // Real text files don't contain NUL characters; binary files are full of them.
  if (text.includes("\u0000")) {
    throw new UploadError("This .txt file contains binary data, not text.", 415);
  }
  return [{ text: normalizeText(text) }];
}

export async function extractSections(type: DocType, bytes: Uint8Array): Promise<TextSection[]> {
  const raw =
    type === "pdf" ? await extractPdf(bytes) : type === "docx" ? await extractDocx(bytes) : extractTxt(bytes);
  const sections = raw.filter((s) => s.text.length > 0);
  const total = sections.reduce((sum, s) => sum + s.text.length, 0);

  if (total < 20) {
    throw new UploadError(
      type === "pdf"
        ? "No text found. Is this a scanned PDF? Only PDFs with selectable text can be read."
        : "This document has (almost) no text.",
      422,
    );
  }
  if (total > LIMITS.maxTextChars) {
    throw new UploadError("This document is too long. Split it into smaller documents.", 413);
  }
  return sections;
}
