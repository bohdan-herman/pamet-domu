// A minimal, valid multi-page text PDF (Helvetica, Flate-compressed pages).
// Used to probe PDF parsing CPU in the Worker without committing a binary.
import { deflateSync } from "node:zlib";

const escapePdfText = (line: string) => line.replace(/[\\()]/g, (char) => `\\${char}`);

export function textPdf(pages: string[][]): Uint8Array {
  const objects: (string | Buffer)[] = [];
  const add = (body: string | Buffer) => objects.push(body) && objects.length;

  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // the page tree, filled in once the kids are known
  const font = add(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  );

  const kids = pages.map((lines) => {
    const text = lines.map((line) => `(${escapePdfText(line)}) Tj T*`).join("\n");
    const stream = deflateSync(`BT /F1 10 Tf 13 TL 56 790 Td\n${text}\nET`);
    const contents = add(
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`),
        stream,
        Buffer.from("\nendstream"),
      ]),
    );
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
        `/Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contents} 0 R >>`,
    );
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let length = chunks[0]?.length ?? 0;
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      Buffer.isBuffer(body) ? body : Buffer.from(body),
      Buffer.from("\nendobj\n"),
    ]);
    chunks.push(chunk);
    length += chunk.length;
  });
  const xref =
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  chunks.push(Buffer.from(xref));
  return new Uint8Array(Buffer.concat(chunks));
}

const WORDS = (
  "shromazdeni vlastniku jednotek schvalilo usneseni o oprave strechy a vymene stoupacek " +
  "vybor spolecenstvi zajisti revizi plynoveho zarizeni do konce kalendarniho roku " +
  "prispevek do fondu oprav se zvysuje podle velikosti spoluvlastnickeho podilu " +
  "smlouva o sprave domu se uzavira na dobu neurcitou s vypovedni lhutou tri mesice"
).split(" ");

/** Deterministic Czech-like filler (ASCII, the base-14 font has no háčky). */
export function fillerPages(pageCount: number, linesPerPage = 56): string[][] {
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647);
  return Array.from({ length: pageCount }, (_, page) =>
    Array.from({ length: linesPerPage }, (_, line) => {
      const words = Array.from({ length: 12 }, () => WORDS[next() % WORDS.length]);
      return `${page + 1}.${line + 1} ${words.join(" ")}`;
    }),
  );
}
