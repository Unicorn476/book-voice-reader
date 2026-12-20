/**
 * Generates a minimal valid 2-page PDF in memory so the user can test
 * paragraph audio notes and chapter gists immediately without uploading a file.
 */
export function createSampleBookPdf(): ArrayBuffer {
  const objects: string[] = [];

  const page1Stream = [
    "BT",
    "/F1 18 Tf 50 750 Td (Chapter 1: Active Recall & Feynman Technique) Tj",
    "/F1 12 Tf 0 -36 Td (Paragraph 1: When you read a standard textbook, passive reading often) Tj",
    "0 -18 Td (creates an illusion of competence. Explaining each concept in your own words) Tj",
    "0 -18 Td (forces your brain to retrieve and connect the underlying ideas.) Tj",
    "0 -36 Td (Paragraph 2: Tap any paragraph on this page to record a short voice note) Tj",
    "0 -18 Td (in Tamil, Tanglish, or English explaining the concept how you understand it.) Tj",
    "0 -36 Td (Paragraph 3: Once you finish reading the chapter, go back to the chapter start) Tj",
    "0 -18 Td (page and tap 'Chapter Gist' at the top to record a 1-minute summary.) Tj",
    "ET",
  ].join("\n");

  const page2Stream = [
    "BT",
    "/F1 18 Tf 50 750 Td (Chapter 2: Spaced Revision with Audio) Tj",
    "/F1 12 Tf 0 -36 Td (Paragraph 1: Before exams or interviews, you do not need to re-read) Tj",
    "0 -18 Td (hundreds of pages. Simply open the Chapter Gists tab and listen to your) Tj",
    "0 -18 Td (own voice explanations at 1.25x or 1.5x speed.) Tj",
    "0 -36 Td (Paragraph 2: Everything is cached offline on your phone and PC, and can) Tj",
    "0 -18 Td (sync back to your Google Drive whenever you have internet.) Tj",
    "ET",
  ].join("\n");

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push("2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n");
  objects.push(
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n"
  );
  objects.push(
    "4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n"
  );
  objects.push(
    `5 0 obj\n<< /Length ${page1Stream.length} >>\nstream\n${page1Stream}\nendstream\nendobj\n`
  );
  objects.push(
    `6 0 obj\n<< /Length ${page2Stream.length} >>\nstream\n${page2Stream}\nendstream\nendobj\n`
  );
  objects.push(
    "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
  );

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${offsets[i].toString().padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new TextEncoder().encode(pdf).buffer;
}
