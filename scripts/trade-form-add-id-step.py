"""Adds the Photo ID step (step 5) to both trade application sections.
Same markup and script on both sites; colours come from each section's own --ta-* variables."""
import sys

CSS = r'''  .ta-radios.ta-radios-3 { grid-template-columns:repeat(3,1fr); }
  .ta-upload { display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-top:20px; }
  .ta-upload [hidden] { display:none !important; }
  .ta-drop { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; min-height:168px; padding:18px; border:1.5px dashed #b9c1cf; border-radius:8px; background:#fff; text-align:center; cursor:pointer; font-size:14px; font-weight:400; color:var(--ta-muted); margin:0; }
  .ta-drop:hover, .ta-drop:focus-within { border-color:var(--ta-blue); background:var(--ta-tint); }
  .ta-drop svg { width:30px; height:30px; color:var(--ta-blue); }
  .ta-drop strong { color:var(--ta-blue); font-size:15px; font-weight:600; }
  .ta-drop input[type=file] { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; }
  .ta .is-bad .ta-drop { border-color:var(--ta-red); }
  .ta-file { display:flex; align-items:center; gap:14px; min-height:168px; padding:14px; border:1px solid var(--ta-line); border-radius:8px; background:#fff; }
  .ta-file-thumb { width:120px; height:84px; flex:none; border-radius:6px; border:1px solid var(--ta-line); background:var(--ta-tint) center/cover no-repeat; display:flex; align-items:center; justify-content:center; color:var(--ta-blue); font-weight:700; font-size:15px; }
  .ta .ta-file-thumb:empty { display:flex; } /* the theme hides empty divs */
  .ta-file-meta { min-width:0; flex:1; font-size:14px; color:var(--ta-muted); }
  .ta-file-name { display:block; font-weight:600; color:var(--ta-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ta-file-remove { margin-top:8px; background:#fff; border:1px solid var(--ta-line); border-radius:6px; padding:6px 12px; font:inherit; font-size:13px; cursor:pointer; color:var(--ta-text); min-height:32px; }
  .ta-file-busy .ta-file-thumb { animation:ta-pulse 1.2s ease-in-out infinite; }
  @keyframes ta-pulse { 50% { opacity:.45; } }
  .ta-upload-tip { color:var(--ta-muted); font-size:13px; margin:12px 0 0; }
'''

CSS_MOBILE = r'''    .ta-radios.ta-radios-3 { grid-template-columns:1fr; }
    .ta-upload { grid-template-columns:1fr; }
    .ta-drop, .ta-file { min-height:120px; }
'''

TAB = '''    <li data-step-tab="5">5. Photo ID<span>Upload and send</span></li>
'''

ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>'

def box(side, label, req, aria):
    cls = ' class="ta-legend ta-req"' if req else ' class="ta-legend"'
    field = 'idFront' if side == 'front' else 'idBack'
    return f'''          <div data-field="{field}" data-upload="{side}">
            <div{cls} data-upload-label>{label}</div>
            <label class="ta-drop">{ICON}<strong>Choose a file or take a photo</strong><span>or drop it here</span><input type="file" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" aria-label="{aria}"></label>
            <div class="ta-file" hidden><div class="ta-file-thumb"></div><div class="ta-file-meta"><span class="ta-file-name"></span><span class="ta-file-size"></span><br><button type="button" class="ta-file-remove">Remove</button></div></div>
            <div class="ta-err"></div>
          </div>
'''

STEP = '''      {%- comment -%} STEP 5 {%- endcomment -%}
      <fieldset class="ta-step" data-step="5" hidden>
        <h2>Photo ID</h2>
        <p class="ta-sub">Please upload a photo or scan of the ID of the person signing this application.</p>
        <div class="ta-note"><strong>Why we ask:</strong> it lets us confirm who is opening the account and signing for it, and helps protect you and us from fraud.<br><strong>How we look after it:</strong> your file is checked and turned into a plain image, then sent only to our accounts team with your application. It is not kept on our website or servers, and it is not included in the copy emailed to you.</div>
        <div class="ta-field ta-full" data-field="idType">
          <div class="ta-legend ta-req" id="ta-id-label">Type of ID</div>
          <div class="ta-radios ta-radios-3" role="radiogroup" aria-labelledby="ta-id-label">
            <label><input type="radio" name="idType" value="NZ driver licence"> NZ driver licence</label>
            <label><input type="radio" name="idType" value="Passport"> Passport</label>
            <label><input type="radio" name="idType" value="Other national identity card"> Other national ID card</label>
          </div>
          <div class="ta-err"></div>
        </div>
        <div class="ta-upload">
''' + box('front', 'Front', True, 'Upload the front of your ID') + box('back', 'Back <span class="ta-opt">(optional)</span>', False, 'Upload the back of your ID (optional)') + '''        </div>
        <p class="ta-upload-tip">JPG, PNG or PDF, up to 8 MB each. Make sure all four corners are in the picture and the writing is easy to read.</p>
      </fieldset>

'''

JS = r'''
  /* ---------- photo ID ----------
     Photos are shrunk in the browser to keep the upload small. The server checks
     every file again, redraws it as a plain image and never keeps it. */
  var ID_MAX = 8 * 1024 * 1024, uploads = {}, preparing = 0;
  function readBytes(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(new Uint8Array(r.result)); }; r.onerror = no; r.readAsArrayBuffer(blob); });
  }
  function kindOf(b) {
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpeg';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2D) return 'pdf';
    return '';
  }
  function base64(bytes) {
    var out = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) out += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    return btoa(out);
  }
  function shrink(file) {
    return new Promise(function (ok) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        if (!c.toBlob) return ok(null);
        c.toBlob(function (blob) { ok(blob && blob.size ? blob : null); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ok(null); };
      img.src = url;
    });
  }
  var sizeText = function (n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
  var idBoxes = {};
  [].forEach.call(root.querySelectorAll('[data-upload]'), function (box) {
    var side = box.dataset.upload, field = box.dataset.field;
    var input = box.querySelector('input[type=file]'), drop = box.querySelector('.ta-drop'), card = box.querySelector('.ta-file');
    var thumb = card.querySelector('.ta-file-thumb'), turn = 0, preview = null;
    idBoxes[side] = box;
    function reset() {
      turn++; delete uploads[side];
      if (preview) { URL.revokeObjectURL(preview); preview = null; }
      input.value = ''; card.hidden = true; drop.hidden = false; card.classList.remove('ta-file-busy');
      thumb.style.backgroundImage = ''; thumb.textContent = '';
    }
    box.reset = reset;
    function show(name, size, blob, kind) {
      card.querySelector('.ta-file-name').textContent = name;
      card.querySelector('.ta-file-size').textContent = size;
      if (blob && kind !== 'pdf') { preview = URL.createObjectURL(blob); thumb.style.backgroundImage = 'url("' + preview + '")'; thumb.textContent = ''; }
      else { thumb.style.backgroundImage = ''; thumb.textContent = kind === 'pdf' ? 'PDF' : ''; }
      drop.hidden = true; card.hidden = false;
    }
    function refuse(message) { reset(); setError(field, message); }
    function take(file) {
      reset(); clearError(field);
      if (!file) return;
      if (file.size > 40 * 1024 * 1024) return refuse('This file is too large. Please choose a smaller photo or scan.');
      var mine = turn;
      preparing++; card.classList.add('ta-file-busy'); show(file.name || 'Your file', 'Getting it ready...', null, '');
      readBytes(file.slice(0, 16)).then(function (head) {
        var kind = kindOf(head);
        if (!kind) throw new Error('type');
        if (kind === 'pdf' && file.size > ID_MAX) throw new Error('big');
        if (kind === 'pdf') return readBytes(file).then(function (b) { return { b64: base64(b), size: file.size, kind: 'pdf', blob: null }; });
        return shrink(file).then(function (small) {
          var use = small && small.size < file.size ? small : file;
          if (use.size > ID_MAX) throw new Error('big');
          return readBytes(use).then(function (b) { return { b64: base64(b), size: use.size, kind: kind, blob: use }; });
        });
      }).then(function (r) {
        if (mine !== turn) return;
        uploads[side] = r; card.classList.remove('ta-file-busy');
        show(file.name || 'Your file', sizeText(r.size) + (r.kind === 'pdf' ? ', PDF' : ''), r.blob, r.kind);
      }).catch(function (err) {
        if (mine !== turn) return;
        var m = err && err.message;
        refuse(m === 'type' ? 'Only JPG, PNG or PDF files can be uploaded.' : m === 'big' ? 'This file is over 8 MB. Please choose a smaller photo or scan.' : 'This file could not be read. Please try another photo or scan.');
      }).then(function () { preparing--; });
    }
    input.addEventListener('change', function () { take(input.files && input.files[0]); });
    card.querySelector('.ta-file-remove').addEventListener('click', function () { reset(); });
  });
  function syncIdType() {
    var passport = val('idType') === 'Passport';
    idBoxes.front.querySelector('[data-upload-label]').textContent = passport ? 'Photo page' : 'Front';
    idBoxes.back.hidden = passport;
    if (passport) idBoxes.back.reset();
  }
  [].forEach.call(form.querySelectorAll('[name=idType]'), function (r) { r.addEventListener('change', syncIdType); });
'''

CHECK = r'''    if (step === 5) {
      if (!val('idType')) bad.push(['idType', 'Please choose the type of ID']);
      if (preparing) bad.push(['idFront', 'Your file is still being prepared. Please wait a moment and try again.']);
      else if (!uploads.front) bad.push(['idFront', 'Please upload a photo or scan of your ID']);
    }
'''


def patch(path):
    t = open(path, encoding='utf-8').read()
    assert 'data-step="5"' not in t, 'already patched'

    def rep(a, b):
        nonlocal t
        assert t.count(a) == 1, f'{path}: expected one of: {a[:70]!r} (found {t.count(a)})'
        t = t.replace(a, b)

    rep('  @media (max-width:640px) {\n', CSS + '  @media (max-width:640px) {\n' + CSS_MOBILE)
    rep('<li data-step-tab="4">4. Direct debit<span>Bank authority</span></li>\n',
        '<li data-step-tab="4">4. Direct debit<span>Bank authority</span></li>\n' + TAB)
    rep('      <div class="ta-alert" id="ta-alert" role="alert" hidden></div>', STEP + '      <div class="ta-alert" id="ta-alert" role="alert" hidden></div>')
    rep(' have been sent to our team, and a copy is on its way to ', ' and your photo ID have been sent to our team, and a copy of your forms is on its way to ')
    rep('  /* ---------- errors ---------- */', JS.lstrip('\n') + '\n  /* ---------- errors ---------- */')
    rep('    bad.forEach(function (b) { setError(b[0], b[1]); });', CHECK + '    bad.forEach(function (b) { setError(b[0], b[1]); });')
    rep('ddAuthorise:4, ddSignature:4 };', 'ddAuthorise:4, ddSignature:4, idType:5, idFront:5, idBack:5 };')
    rep("var names = Object.keys(res.body.errors), first = 4;", "var names = Object.keys(res.body.errors), first = steps.length;")
    rep("first = Math.min(first, FIELD_STEP[n] || 4);", "first = Math.min(first, FIELD_STEP[n] || steps.length);")
    rep('    return data;\n  }', "    data.idDocument = { type: val('idType'), front: uploads.front ? uploads.front.b64 : '', back: uploads.back ? uploads.back.b64 : '' };\n    return data;\n  }")
    rep("form.reset(); Object.keys(pads).forEach(function (k) { pads[k].clear(); });",
        "form.reset(); Object.keys(pads).forEach(function (k) { pads[k].clear(); }); Object.keys(idBoxes).forEach(function (k) { idBoxes[k].reset(); }); syncIdType();")
    rep("else if (res.status === 429)", "else if (res.status === 413) { show(5, false); fail('Your ID files are too large to send. Please use a smaller photo or scan.'); }\n        else if (res.status === 429)")
    # Bigger uploads take longer on a slow phone connection.
    rep("setTimeout(function () { if (ctrl) ctrl.abort(); }, 90000);", "setTimeout(function () { if (ctrl) ctrl.abort(); }, 180000);")
    open(path, 'w', encoding='utf-8', newline='').write(t)
    print('patched', path)


for p in sys.argv[1:]:
    patch(p)
