import { encode } from "uqr";

export interface QrPath {
  /** Modules per side, including the 4-module quiet zone. */
  size: number;
  /** One SVG path of the dark modules, in module units. */
  d: string;
}

/**
 * A QR code as a single SVG path, rendered on the server: no QR library and
 * no inline style reaches the browser (CSP forbids style attributes).
 * Error correction M survives a creased noticeboard print.
 */
export function qrPath(text: string): QrPath {
  const { data, size } = encode(text, { ecc: "M", border: 4 });
  const parts: string[] = [];
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x} ${y}h1v1h-1z`);
    }),
  );
  return { size, d: parts.join("") };
}
