// Sample uploads for app/lib/trade-id.test.mjs, built in memory each run.
// The "bad" PDF carries the things a hostile file would: JavaScript on open,
// a launch action, an embedded .exe, a form with XFA. Its payloads are inert
// markers (an alert and the two letters MZ), so it is safe to keep in the repo.

import zlib from "node:zlib";
import sharp from "sharp";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// A photo-like image: a coloured gradient with a dark "card" in the middle.
export function rawPhoto(width = 1600, height = 1000) {
  const px = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 3;
    const card = x > width * 0.2 && x < width * 0.8 && y > height * 0.25 && y < height * 0.75;
    px[i] = card ? 30 : (x * 255) / width;
    px[i + 1] = card ? 60 : (y * 255) / height;
    px[i + 2] = card ? 120 : 160;
  }
  return { px, width, height };
}

// JPEG with GPS + camera EXIF and a comment segment carrying a script tag.
export async function jpegWithGps() {
  const { px, width, height } = rawPhoto();
  const jpg = await sharp(px, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Artist: "SECRET-ARTIST-MARKER", Make: "MarkerCam" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "41/1 16/1 0/1" } })
    .toBuffer();
  const text = Buffer.from("<script>alert('COMMENT-MARKER')</script>");
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, (text.length + 2) >> 8, (text.length + 2) & 0xff]), text]);
  return Buffer.concat([jpg.subarray(0, 2), com, jpg.subarray(2)]);
}

const crc = (b) => { const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(b) >>> 0); return c; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
  return Buffer.concat([len, td, crc(td)]);
}

// PNG with a text chunk holding a script, inserted before IEND.
export async function pngWithText() {
  const { px, width, height } = rawPhoto(1200, 800);
  const png = await sharp(px, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const iend = png.length - 12;
  return Buffer.concat([png.subarray(0, iend), chunk("tEXt", Buffer.from("Comment\0<script>PNG-TEXT-MARKER</script>", "latin1")), png.subarray(iend)]);
}

// A PNG whose header claims 30000 x 30000 pixels: a decompression bomb.
export function pngBomb() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(30000, 0); ihdr.writeUInt32BE(30000, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = zlib.deflateSync(Buffer.alloc(30001 * 50)); // a little real data, the rest missing
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// A real JPEG with a PDF and an executable glued on after the image ends.
export async function polyglotJpeg() {
  const { px, width, height } = rawPhoto(800, 500);
  const jpg = await sharp(px, { raw: { width, height, channels: 3 } }).jpeg().toBuffer();
  return Buffer.concat([jpg, Buffer.from("%PDF-1.4\n1 0 obj << /OpenAction << /S /JavaScript /JS (POLYGLOT-MARKER) >> >> endobj\nMZ\x90\x00POLYGLOT-EXE")]);
}

// A plain two-page "scan" PDF, as a phone scanner app would make.
export async function scanPdf(pages = 2) {
  const { px, width, height } = rawPhoto(1000, 640);
  const jpg = await sharp(px, { raw: { width, height, channels: 3 } }).jpeg().toBuffer();
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const img = await pdf.embedJpg(jpg);
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage([595, 842]);
    page.drawImage(img, { x: 50, y: 400, width: 495, height: 317 });
    page.drawText(`SAMPLE ID PAGE ${i + 1}`, { x: 50, y: 360, size: 24, font, color: rgb(0, 0, 0) });
  }
  return Buffer.from(await pdf.save());
}

// Hand-written hostile PDF. Visible page text, plus every kind of active content.
export function hostilePdf() {
  const objs = [];
  const stream = (dict, body) => `${dict.replace(/>>$/, `/Length ${Buffer.byteLength(body, "latin1")} >>`)}\nstream\n${body}\nendstream`;
  const content = "BT /F1 28 Tf 60 700 Td (HOSTILE SAMPLE PAGE) Tj ET 0 0 1 rg 60 500 300 120 re f";
  objs[1] = "<< /Type /Catalog /Pages 2 0 R /OpenAction 7 0 R /Names << /JavaScript 8 0 R /EmbeddedFiles 10 0 R >> /AcroForm 12 0 R >>";
  objs[2] = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
  objs[3] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [6 0 R 14 0 R] /AA << /O 7 0 R >> >>";
  objs[4] = stream("<< >>", content);
  objs[5] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objs[6] = "<< /Type /Annot /Subtype /Link /Rect [60 500 360 620] /A << /S /Launch /F (cmd.exe) /Win << /F (cmd.exe) /P (/c calc LAUNCH-MARKER) >> >> >>";
  objs[7] = "<< /S /JavaScript /JS (app.alert('OPENACTION-JS-MARKER');) >>";
  objs[8] = "<< /Names [(doc) 9 0 R] >>";
  objs[9] = "<< /S /JavaScript /JS (app.alert('NAMES-JS-MARKER');) >>";
  objs[10] = "<< /Names [(evil.exe) 11 0 R] >>";
  objs[11] = "<< /Type /Filespec /F (evil.exe) /UF (evil.exe) /EF << /F 13 0 R >> >>";
  objs[12] = "<< /Fields [14 0 R] /XFA 15 0 R >>";
  objs[13] = stream("<< /Type /EmbeddedFile >>", "MZ\x90\x00EMBEDDED-EXE-MARKER");
  objs[14] = "<< /Type /Annot /Subtype /Widget /FT /Tx /T (field1) /V (FORM-FIELD-MARKER) /Rect [60 300 360 330] /P 3 0 R /AA << /K << /S /JavaScript /JS (app.alert('FIELD-JS-MARKER')) >> >> >>";
  objs[15] = stream("<< >>", "<xdp:xdp xmlns:xdp='http://ns.adobe.com/xdp/'><template>XFA-MARKER</template></xdp:xdp>");
  let out = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const offsets = [];
  for (let i = 1; i < objs.length; i++) { offsets[i] = Buffer.byteLength(out, "latin1"); out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export const b64 = (buf) => buf.toString("base64");
