// PDF semua layar: the desktop app prints each screen to a PDF page of its own size (Chromium's printToPDF, so text
// stays text), and pdf-lib (MIT) puts the pages together in canvas order.
import { PDFDocument } from "pdf-lib";

export async function mergePdfs(parts: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const part of parts) {
    const doc = await PDFDocument.load(part);
    for (const page of await out.copyPages(doc, doc.getPageIndices())) out.addPage(page);
  }
  return out.save();
}
