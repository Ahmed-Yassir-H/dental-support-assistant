// npm run sample-docs -> writes the fictional clinic's documents to sample-docs/
// One of each supported type, so uploading all three exercises every parser.
import fs from "node:fs";
import path from "node:path";
import { buildDocx, buildPdf, toPlainText } from "./lib/doc-builders";
import { AFTERCARE_GUIDE, CLINIC_INFO, PATIENT_POLICIES, SERVICES_AND_PRICES } from "./lib/sample-content";

const dir = path.join(process.cwd(), "sample-docs");
fs.mkdirSync(dir, { recursive: true });

const files: [string, Uint8Array | string][] = [
  ["clinic-info.txt", toPlainText(CLINIC_INFO)],
  ["services-and-prices.docx", buildDocx(SERVICES_AND_PRICES)],
  ["patient-policies.pdf", buildPdf(PATIENT_POLICIES)],
  ["aftercare-guide.pdf", buildPdf(AFTERCARE_GUIDE, { linesPerPage: 26 })],
];
for (const [name, data] of files) {
  fs.writeFileSync(path.join(dir, name), data);
  console.log(`wrote sample-docs/${name}`);
}
