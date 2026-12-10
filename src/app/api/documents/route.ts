// POST /api/documents: upload one PDF, DOCX or TXT file (form field "file").
//
// Try it from a terminal:
//   curl.exe -F "file=@sample-docs/clinic-info.txt" http://localhost:3000/api/documents
import { errorResponse } from "@/lib/api-errors";
import { assertOwnerRequest } from "@/lib/auth/owner-guard";
import { getDb } from "@/lib/db";
import { MAX_UPLOAD_BYTES, UploadError } from "@/lib/documents/file-type";
import { ingestDocument } from "@/lib/documents/ingest";
import { getEmbedder } from "@/lib/llm/embeddings";

export async function POST(request: Request) {
  try {
    assertOwnerRequest(request);

    // Refuse oversized uploads before reading the body into memory.
    const length = Number(request.headers.get("content-length"));
    if (!length) throw new UploadError("Missing Content-Length header.", 411);
    if (length > MAX_UPLOAD_BYTES + 64 * 1024) {
      throw new UploadError("The file is larger than 4 MB. Split it into smaller documents.", 413);
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new UploadError('Send the file in a form field named "file".', 400);

    const result = await ingestDocument(
      { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) },
      { db: getDb(), embed: getEmbedder() },
    );
    return Response.json(result, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
