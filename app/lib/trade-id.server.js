// Photo ID uploaded with the online trade account application.
//
// Accounts staff open what this produces, so nothing the applicant uploaded is
// ever passed on. Every upload is:
//   1. checked by its real content (the first bytes of the file), never by its
//      name or the type the browser claims: only JPEG, PNG or PDF get through;
//   2. turned into plain pixels: images are decoded and re-encoded as a fresh
//      JPEG (no EXIF, GPS or anything else that was inside), and each PDF page
//      is drawn to a picture with pdf.js, which never runs a PDF's scripts,
//      actions, attachments or forms;
//   3. placed into a brand new PDF that holds only those pictures and a caption.
// Nothing is stored or logged. The result exists in memory for one email.

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import path from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";

export const ID_TYPES = ["NZ driver licence", "Passport", "Other national identity card"];
export const MAX_ID_FILE = 8 * 1024 * 1024; // per file, as uploaded
export const MAX_ID_TOTAL = 12 * 1024 * 1024; // both files together
const MAX_PDF_PAGES = 2; // an ID is one or two pages; anything longer is not an ID
const MAX_PIXELS = 40_000_000; // refuse "decompression bombs" before decoding them
const OUT_EDGE = 2000; // longest side of each picture staff receive, in pixels
const PDF_TIMEOUT_MS = 20_000;

// Only the two image decoders we accept may run inside libvips. Even if a file
// somehow reached sharp as SVG, TIFF, HEIF, GIF and so on, it would be refused.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({ operation: ["VipsForeignLoadJpegBuffer", "VipsForeignLoadPngBuffer"] });
sharp.cache(false); // keep nothing between requests

export class IdRejected extends Error {
  constructor(field, message, code) {
    super(message);
    this.field = field;
    this.code = code; // short reason for the server log, never file content
  }
}

// What the file really is, from its first bytes.
export function sniff(buf) {
  if (!buf || buf.length < 8) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  return null;
}

const SIDES = { idFront: "front", idBack: "back" };

// Cheap checks that run before the rate limit: is something there, is it one
// of the three types, is it small enough. No decoding yet.
// Returns { errors, upload } where upload is null when no ID was sent.
export function checkIdUpload(input, required) {
  const errors = {};
  const raw = input && typeof input === "object" ? input : {};
  const type = ID_TYPES.includes(raw.type) ? raw.type : "";
  const files = [];
  let total = 0;
  for (const [field, side] of Object.entries(SIDES)) {
    const v = raw[side];
    if (v === undefined || v === null || v === "") continue;
    if (typeof v !== "string" || v.length > Math.ceil(MAX_ID_FILE / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) {
      errors[field] = "This file could not be read. Please choose a JPG, PNG or PDF up to 8 MB.";
      continue;
    }
    const buf = Buffer.from(v, "base64");
    if (buf.length > MAX_ID_FILE) { errors[field] = "This file is over 8 MB. Please choose a smaller photo or scan."; continue; }
    const kind = sniff(buf);
    if (!kind) { errors[field] = "Only JPG, PNG or PDF files can be uploaded."; continue; }
    total += buf.length;
    files.push({ field, side, kind, buf });
  }
  const sent = files.length > 0 || Object.keys(errors).length > 0;
  if (!required && !sent && !type) return { errors, upload: null };
  if (!type) errors.idType = "Please choose the type of ID";
  if (!files.some((f) => f.side === "front") && !errors.idFront) errors.idFront = "Please upload a photo or scan of your ID";
  if (total > MAX_ID_TOTAL) errors.idBack = "The two files together are over 12 MB. Please choose smaller photos or scans.";
  return { errors, upload: Object.keys(errors).length ? null : { type, files } };
}

// One decoded picture -> a fresh JPEG with nothing but pixels in it.
export async function cleanImage(buf, expected, field) {
  let meta;
  try {
    meta = await sharp(buf, { limitInputPixels: MAX_PIXELS, failOn: "error" }).metadata();
  } catch {
    throw new IdRejected(field, "This image could not be opened. Please take a new photo and try again.", "image_unreadable");
  }
  if (meta.format !== expected) throw new IdRejected(field, "Only JPG, PNG or PDF files can be uploaded.", "image_format_mismatch");
  if ((meta.pages ?? 1) > 1) throw new IdRejected(field, "Animated or multi-page images can't be used. Please upload a normal photo.", "image_multipage");
  if (!meta.width || !meta.height || meta.width < 200 || meta.height < 200)
    throw new IdRejected(field, "This image is too small to read. Please upload a clearer photo.", "image_too_small");
  try {
    return await sharp(buf, { limitInputPixels: MAX_PIXELS, failOn: "error", pages: 1 })
      .rotate() // stand the photo up the way the phone took it, then the orientation tag is dropped
      .resize({ width: OUT_EDGE, height: OUT_EDGE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: 82, chromaSubsampling: "4:2:0" }) // sharp writes no metadata unless asked
      .toBuffer();
  } catch {
    throw new IdRejected(field, "This image could not be opened. Please take a new photo and try again.", "image_unreadable");
  }
}

let pdfjs;
async function loadPdfjs() {
  if (!pdfjs) pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs;
}
// pdf.js needs its own copies of the 14 standard fonts, read from disk (forward slashes, trailing slash).
const fontDir = () => `${path.join(path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "standard_fonts").split(path.sep).join("/")}/`;

const withTimeout = (p, ms, onTimeout) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => { onTimeout?.(); rej(new Error("timeout")); }, ms); })]).finally(() => clearTimeout(t));
};

// A scan or photo of an ID never contains scripts, actions, attachments, forms
// or encryption, so a PDF that does is refused outright, before any page is
// drawn. Returns a short reason code, or "" when the PDF is plain.
// (Not /OpenAction or /AcroForm: many plain PDFs use them harmlessly to open at
// "fit page" or carry an empty form dictionary. pdf.js checks those below.)
const ACTIVE_TOKENS = ["/JavaScript", "/Launch", "/EmbeddedFile", "/RichMedia", "/XFA", "/Encrypt"];
const RISKY_ANNOTS = new Set(["FileAttachment", "RichMedia", "Screen", "Movie", "Sound", "Widget", "3D"]);
async function activeContent(doc, buf) {
  const raw = buf.toString("latin1");
  const token = ACTIVE_TOKENS.find((t) => raw.includes(t));
  if (token) return `pdf_token_${token.slice(1).toLowerCase()}`;
  // The same checks through pdf.js, which also sees inside compressed object streams.
  const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
  if (info?.EncryptFilterName) return "pdf_encrypted";
  if (info?.IsXFAPresent) return "pdf_xfa";
  if (info?.IsAcroFormPresent) return "pdf_form";
  const js = await doc.getJSActions().catch(() => null);
  if (js && Object.keys(js).length) return "pdf_javascript";
  const files = await doc.getAttachments().catch(() => null);
  if (files && Object.keys(files).length) return "pdf_attachment";
  if ((await doc.getOpenAction().catch(() => null))?.action) return "pdf_open_action";
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const pjs = await page.getJSActions().catch(() => null);
    if (pjs && Object.keys(pjs).length) return "pdf_page_javascript";
    for (const a of await page.getAnnotations().catch(() => [])) {
      if (RISKY_ANNOTS.has(a.subtype) || a.attachment || a.actions || a.action) return `pdf_annotation_${String(a.subtype).toLowerCase()}`;
      if (a.unsafeUrl && !/^https?:\/\//i.test(a.unsafeUrl)) return "pdf_launch_link";
    }
  }
  return "";
}

// Each PDF page drawn to a picture. pdf.js reads the page's drawing
// instructions only: it does not run JavaScript, follow OpenAction or launch
// actions, open attachments or fill XFA forms. The original PDF goes no further.
// `refuseActive` is only switched off by the tests, to prove the drawing step
// alone leaves nothing behind.
export async function rasterisePdf(buf, field, { refuseActive = true } = {}) {
  const { getDocument, AnnotationMode } = await loadPdfjs();
  let task, doc;
  try {
    task = getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: false,
      isOffscreenCanvasSupported: false,
      standardFontDataUrl: fontDir(),
      verbosity: 0,
      stopAtErrors: false,
    });
    doc = await withTimeout(task.promise, PDF_TIMEOUT_MS, () => task.destroy());
  } catch (err) {
    if (err?.name === "PasswordException")
      throw new IdRejected(field, "This PDF is password protected. Please upload a photo of your ID or an unprotected PDF.", "pdf_password");
    throw new IdRejected(field, "This PDF could not be opened. Please upload a photo of your ID instead.", "pdf_unreadable");
  }
  try {
    if (refuseActive) {
      const reason = await activeContent(doc, buf);
      if (reason) throw new IdRejected(field, "This PDF contains extra content (such as scripts, forms or attachments) that we can't accept. Please upload a photo or a plain scan of your ID.", reason);
    }
    if (doc.numPages > MAX_PDF_PAGES)
      throw new IdRejected(field, `This PDF has ${doc.numPages} pages. Please upload only your ID (one or two pages).`, "pdf_too_many_pages");
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(OUT_EDGE / Math.max(base.width, base.height), 4);
      const vp = page.getViewport({ scale });
      const w = Math.max(1, Math.ceil(vp.width)), h = Math.max(1, Math.ceil(vp.height));
      if (w * h > MAX_PIXELS) throw new IdRejected(field, "This PDF page is too large. Please upload a photo of your ID instead.", "pdf_page_too_large");
      const { canvas, context } = doc.canvasFactory.create(w, h);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, w, h);
      await withTimeout(page.render({ canvas, canvasContext: context, viewport: vp, annotationMode: AnnotationMode.ENABLE }).promise, PDF_TIMEOUT_MS);
      out.push(canvas.toBuffer("image/png"));
      doc.canvasFactory.destroy({ canvas, context });
      page.cleanup();
    }
    return out;
  } catch (err) {
    if (err instanceof IdRejected) throw err;
    throw new IdRejected(field, "This PDF could not be opened. Please upload a photo of your ID instead.", "pdf_unreadable");
  } finally {
    await task.destroy().catch(() => {});
  }
}

const SIDE_LABEL = { front: "Front", back: "Back" };

// Builds the one PDF staff receive: one picture per page, with a caption.
// Throws IdRejected (with the form field to highlight) when an upload can't be used.
export async function buildIdPdf(upload, { companyName = "", brandLabel = "", dateText = "" } = {}) {
  const pictures = [];
  for (const f of upload.files) {
    if (f.kind === "pdf") {
      const pages = await rasterisePdf(f.buf, f.field);
      for (let i = 0; i < pages.length; i++) {
        const jpg = await cleanImage(pages[i], "png", f.field);
        pictures.push({ jpg, label: `${SIDE_LABEL[f.side]}${pages.length > 1 ? `, page ${i + 1} of ${pages.length}` : ""} (sent as a PDF)` });
      }
    } else {
      pictures.push({ jpg: await cleanImage(f.buf, f.kind, f.field), label: `${SIDE_LABEL[f.side]} (sent as a photo)` });
    }
  }

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ascii = (s) => String(s ?? "").replace(/[^\x20-\x7E]/g, "");
  const W = 595.28, H = 841.89, M = 42; // A4 in points
  for (const p of pictures) {
    const page = pdf.addPage([W, H]);
    const img = await pdf.embedJpg(p.jpg);
    page.drawText(ascii(`Photo ID: ${upload.type}`), { x: M, y: H - M - 14, size: 14, font: bold, color: rgb(0.1, 0.12, 0.2) });
    page.drawText(ascii(`${p.label}. Applicant: ${companyName}`).slice(0, 110), { x: M, y: H - M - 32, size: 10, font, color: rgb(0.3, 0.33, 0.4) });
    const top = H - M - 48, bottom = M + 30;
    const s = Math.min((W - 2 * M) / img.width, (top - bottom) / img.height, 1);
    const w = img.width * s, h = img.height * s;
    page.drawImage(img, { x: (W - w) / 2, y: top - h, width: w, height: h });
    page.drawText(ascii(`Re-created from the applicant's upload on ${dateText} for ${brandLabel} account checks only. The original file was not kept.`).slice(0, 140),
      { x: M, y: M, size: 8, font, color: rgb(0.45, 0.47, 0.52) });
  }
  pdf.setTitle(ascii(`Photo ID - ${companyName}`));
  pdf.setProducer(ascii(brandLabel || "Online application"));
  pdf.setCreator(ascii(brandLabel || "Online application"));
  return { pdf: Buffer.from(await pdf.save()), pages: pictures.length };
}
