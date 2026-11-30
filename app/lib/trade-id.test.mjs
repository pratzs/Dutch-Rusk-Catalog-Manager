// Photo ID upload: bad files are refused, good ones come out as plain pictures.
// Run: npm run test:trade-id

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { checkIdUpload, buildIdPdf, rasterisePdf, cleanImage, IdRejected, sniff } from "./trade-id.server.js";
import * as S from "./__fixtures__/make-id-samples.mjs";

const FIXTURES = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "__fixtures__");
const type = "NZ driver licence";
const upload = (front, back) => checkIdUpload({ type, front: front && S.b64(front), back: back && S.b64(back) }, true);

// Markers planted in the samples. None may survive into what staff receive.
const MARKERS = ["SECRET-ARTIST-MARKER", "MarkerCam", "COMMENT-MARKER", "PNG-TEXT-MARKER", "POLYGLOT",
  "OPENACTION-JS-MARKER", "NAMES-JS-MARKER", "LAUNCH-MARKER", "EMBEDDED-EXE-MARKER", "FIELD-JS-MARKER", "FORM-FIELD-MARKER", "XFA-MARKER",
  "evil.exe", "cmd.exe", "/JavaScript", "/JS", "/Launch", "/EmbeddedFile", "/AcroForm", "/XFA", "/OpenAction", "/AA", "/URI", "/Annots", "<script"];

// Everything inside the output, including inside compressed streams.
async function everyByte(pdfBuf) {
  const doc = await PDFDocument.load(pdfBuf);
  const parts = [pdfBuf.toString("latin1")];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj?.getContents) {
      const c = Buffer.from(obj.getContents());
      parts.push(c.toString("latin1"));
      try { parts.push(require_inflate(c)); } catch { /* not deflated */ }
    }
  }
  return parts.join("\n");
}
import zlib from "node:zlib";
const require_inflate = (b) => zlib.inflateSync(b).toString("latin1");

async function assertClean(pdfBuf) {
  const all = await everyByte(pdfBuf);
  for (const m of MARKERS) assert.ok(!all.includes(m), `output still contains ${m}`);
  // Only pictures, one per page, and each picture is a JPEG with no EXIF.
  const doc = await PDFDocument.load(pdfBuf);
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj?.dict;
    if (dict?.get && String(dict.get(doc.context.obj("Subtype")) ?? "") === "/Image") {
      const jpg = Buffer.from(obj.getContents());
      assert.equal(sniff(jpg), "jpeg");
      const meta = await sharp(jpg).metadata();
      assert.equal(meta.exif, undefined, "picture still has EXIF");
      assert.equal(meta.xmp, undefined, "picture still has XMP");
      assert.equal(meta.comments, undefined, "picture still has a comment");
    }
  }
}

async function rejects(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof IdRejected, `expected a refusal, got ${err}`);
    if (code) assert.match(err.code, code);
    return true;
  });
}

test("the cleanliness check itself works: it flags the hostile PDF as it was uploaded", async () => {
  const all = S.hostilePdf().toString("latin1");
  assert.ok(MARKERS.filter((m) => all.includes(m)).length >= 10);
  await assert.rejects(assertClean(S.hostilePdf()));
});

// ---------- refused before any decoding ----------

test("a Windows program renamed .jpg is refused", () => {
  const exe = Buffer.concat([Buffer.from("MZ\x90\x00\x03\x00\x00\x00", "latin1"), Buffer.alloc(4000, 1)]);
  const r = upload(exe);
  assert.equal(r.upload, null);
  assert.match(r.errors.idFront, /JPG, PNG or PDF/);
});

test("SVG, HTML, GIF, HEIC and ZIP are refused whatever they are called", () => {
  const others = [
    "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
    "<!doctype html><script>alert(1)</script>",
    "GIF89a\x01\x00\x01\x00\x00\x00\x00;",
    "\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic",
    "PK\x03\x04\x14\x00\x00\x00\x08\x00",
  ];
  for (const s of others) assert.match(upload(Buffer.from(s.padEnd(64, " "), "latin1")).errors.idFront, /JPG, PNG or PDF/);
});

test("over 8 MB is refused", () => {
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8 * 1024 * 1024)]);
  assert.match(upload(big).errors.idFront, /over 8 MB/);
});

test("ID type and front are required; garbage text is not base64", () => {
  assert.deepEqual(Object.keys(checkIdUpload({}, true).errors).sort(), ["idFront", "idType"]);
  assert.match(checkIdUpload({ type, front: "<script>" }, true).errors.idFront, /could not be read/);
  assert.equal(checkIdUpload({}, false).upload, null);
  assert.deepEqual(checkIdUpload({}, false).errors, {});
});

// ---------- refused after a look inside ----------

test("an image bomb (header claims 30000 x 30000) is refused without decoding it", async () => {
  const r = upload(S.pngBomb());
  assert.ok(r.upload, "passes the cheap check: it really is a PNG");
  await rejects(buildIdPdf(r.upload), /image_unreadable/);
});

test("the hostile PDF (JavaScript, launch, embedded .exe, form, XFA) is refused", async () => {
  const r = upload(S.hostilePdf());
  await rejects(buildIdPdf(r.upload), /^pdf_/);
});

test("a password-protected PDF is refused", async () => {
  const r = upload(fs.readFileSync(path.join(FIXTURES, "id-password.pdf")));
  await rejects(buildIdPdf(r.upload), /pdf_password|pdf_token_encrypt/);
});

test("a PDF longer than two pages is refused", async () => {
  await rejects(buildIdPdf(upload(await S.scanPdf(3)).upload), /pdf_too_many_pages/);
});

test("a truncated PDF and a truncated JPEG are refused", async () => {
  const pdf = await S.scanPdf(1);
  await rejects(buildIdPdf(upload(pdf.subarray(0, 400)).upload), /pdf_/);
  const jpg = await S.jpegWithGps();
  await rejects(buildIdPdf(upload(jpg.subarray(0, 3000)).upload), /image_/);
});

// ---------- good files come out flattened ----------

test("a phone photo loses its GPS, camera details and hidden comment", async () => {
  const r = upload(await S.jpegWithGps(), await S.pngWithText());
  assert.deepEqual(r.errors, {});
  const { pdf, pages } = await buildIdPdf(r.upload, { companyName: "Test Dairy Ltd", brandLabel: "Worthy Products", dateText: "30/11/2026" });
  assert.equal(pages, 2);
  await assertClean(pdf);
});

test("a JPEG with a PDF and an .exe glued on the end keeps only the picture", async () => {
  const { pdf } = await buildIdPdf(upload(await S.polyglotJpeg()).upload);
  await assertClean(pdf);
});

test("a plain two-page scan PDF is rebuilt as two pictures", async () => {
  const { pdf, pages } = await buildIdPdf(upload(await S.scanPdf(2)).upload, { companyName: "Scan Co" });
  assert.equal(pages, 2);
  await assertClean(pdf);
  assert.equal((await PDFDocument.load(pdf)).getPageCount(), 2);
});

test("even if the hostile PDF were let through, drawing it leaves nothing but pixels", async () => {
  const pngs = await rasterisePdf(S.hostilePdf(), "idFront", { refuseActive: false });
  assert.equal(pngs.length, 1);
  const jpg = await cleanImage(pngs[0], "png", "idFront");
  const raw = jpg.toString("latin1");
  for (const m of MARKERS) assert.ok(!raw.includes(m), `picture contains ${m}`);
  // The page's visible content was really drawn (not a blank page).
  const { channels } = await sharp(jpg).stats();
  assert.ok(channels[0].min < 60, "expected dark text/shapes on the page");
});
