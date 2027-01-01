# SPDX-License-Identifier: GPL-3.0-or-later
"""stamp.py FOLDER VERSION: marks the published pages and scripts, for web/load.js, and compresses the app."""
import base64
import gzip
import hashlib
import json
import pathlib
import re
import shutil
import sys

folder, version = pathlib.Path(sys.argv[1]), sys.argv[2]
TAG = '<script src="load.js" data-version="dev"></script>'
code = (folder / "load.js").read_text()
pages = [p for p in folder.glob("*.html") if TAG in p.read_text()]
if len(pages) < 4:
    sys.exit(f"only {len(pages)} pages have the load.js tag")
for page in pages:
    page.write_text(page.read_text().replace(TAG, f'<script data-version="{version}">\n{code}</script>'))
(folder / "load.js").unlink()
# The app is over the size allowed for one file unless compressed; server/worker.js sends it (see engine()).
ENGINE = "twisted-harness-designer.wasm"
wasm = (folder / ENGINE).read_bytes()
name = f"engine-{hashlib.sha256(wasm).hexdigest()[:12]}.wasm"
for old in folder.glob("engine-*.gz"):
    old.unlink()
packed = gzip.compress(wasm, 9, mtime=0)
if len(packed) > 25 * 1024 * 1024:
    sys.exit("the compressed app is over 25 MiB")
(folder / f"{name}.gz").write_bytes(packed)
(folder / ENGINE).unlink()
# The same in pieces, for connections that cut off large files (web/appfile.js).
PIECE = 5 * 1024 * 1024
pieces = [wasm[i:i + PIECE] for i in range(0, len(wasm), PIECE)]
for i, piece in enumerate(pieces):
    (folder / f"{name[:-5]}-{i}.part.gz").write_bytes(gzip.compress(piece, 9, mtime=0))
editor = folder / "edit.html"
if editor.read_text().count(f"'{ENGINE}'") != 1:
    sys.exit("edit.html does not name the app file once")
if editor.read_text().count("enginePieces = []") != 1:
    sys.exit("edit.html does not list the pieces once")
editor.write_text(editor.read_text().replace(f"'{ENGINE}'", f"'{name}'").replace("enginePieces = []", f"enginePieces = {[len(p) for p in pieces]}"))
print(f"{name}: {len(wasm):,} bytes, {len(packed):,} compressed")
# While a window of the app waits for its answer (a dialog's exec()), Emscripten's glue answers every call into the app with a
# promise, even one that finished. Qt then hangs a promise on each window it opens in that time in place of its event
# listener: a question or a drop-down list on top of a dialog shows but hears no clicks. Only a call that started to wait may get
# a promise. Our own tbh... functions keep getting one: that is how web/shell.js knows that a window is open.
glue = folder / "twisted-harness-designer.js"
text = glue.read_text()
FIXES = [("var rv=cppInvokerFunc(...invokerFuncArgs);", "var waiting=Asyncify.currData;var rv=cppInvokerFunc(...invokerFuncArgs);"),
         ("if(Asyncify.currData){return Asyncify.whenDone().then(onDone)}", 'if(Asyncify.currData&&(Asyncify.currData!==waiting||humanName.startsWith("tbh"))){return Asyncify.whenDone().then(onDone)}')]
for before, after in FIXES:
    if text.count(after) == 1:
        continue
    if text.count(before) != 1:
        sys.exit("the app's glue code has changed: look at FIXES in web/stamp.py")
    text = text.replace(before, after)
glue.write_text(text)
# Scripts, styles and what they import go into a folder of this version (web/load.js says why). The folder before it stays, for
# pages that are still open.
root = folder / "v"
root.mkdir(exist_ok=True)
older = sorted((d for d in root.iterdir() if d.name != version), key=lambda d: int((d / "made").read_text()) if (d / "made").exists() else 0)
for old in older[:-1]:
    shutil.rmtree(old)
new = root / version
shutil.rmtree(new, ignore_errors=True)
new.mkdir()
(new / "made").write_text(str(1 + max([int((d / "made").read_text()) for d in older if (d / "made").exists()], default=0)))
for file in [*folder.glob("*.js"), *folder.glob("*.css")]:
    if file.name == "bench-sw.js":  # looks after /bench, so it stays at the top, under one name
        continue
    text = file.read_text()
    if file.suffix == ".css":
        text = text.replace("url(fonts/", "url(../../fonts/")
    (new / file.name).write_text(text)
    file.unlink()
for name in ("pdf", "yaml"):
    if (folder / name).exists():
        shutil.copytree(folder / name, new / name)
        shutil.rmtree(folder / name)
here = {f.name for f in new.iterdir()}
def moved(match):
    if match[2] not in here:
        sys.exit(f"a page asks for {match[2]}, which is not there")
    return f"{match[1]}v/{version}/{match[2]}"
# What the Bench view needs to open without internet (web/offline.js): its scripts and styles, all they import, the fonts.
bench, look = set(), [(folder / "bench.html").read_text()]
while look:
    text = look.pop()
    for name in re.findall(r"""(?:src|href)="([\w-]+\.(?:js|css))"|(?:from |import\(|import )'\./([\w-]+\.js)'""", text):
        name = name[0] or name[1]
        if name in here and name not in bench:
            bench.add(name)
            look.append((new / name).read_text())
fonts = {f for name in bench if name.endswith(".css") for f in re.findall(r"url\(\.\./\.\./(fonts/[^)]+)\)", (new / name).read_text())}
if not {"bench.js", "tbh.js", "agree.js", "site.css"} <= bench or not fonts:
    sys.exit(f"the list for the Bench view is not complete: {sorted(bench)}")
(new / "bench-files.json").write_text(json.dumps([f"/v/{version}/{n}" for n in sorted(bench)] + [f"/{f}" for f in sorted(fonts)]))
for page in folder.glob("*.html"):
    text = re.sub(r'(\b(?:src|href)=")([\w-]+\.(?:js|css))(?=")', moved, page.read_text())
    page.write_text(re.sub(r"((?:from |import\()'\./)([\w-]+\.js)(?=')", moved, text))
# What the pages may do. Only scripts of ours run: those in files, and the ones inside the pages by their hash, so that text
# someone typed can never run as one. Nobody can show the site inside theirs. server/worker.js lets the editor reach further.
inside = {body for page in folder.glob("*.html") for body in re.findall(r"<script(?: type=\"module\"| data-version=\"[^\"]*\")*>(.*?)</script>", page.read_text(), re.S)}
if any(re.search(r"<[^>]+ on[a-z]+=", re.sub(r"<script.*?</script>", "", page.read_text(), flags=re.S)) for page in folder.glob("*.html")):
    sys.exit("a page has a script in an attribute, which would not run")
hashes = " ".join(sorted("'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'" for body in inside))
policy = "; ".join(["default-src 'self'", f"script-src 'self' 'wasm-unsafe-eval' {hashes}", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
                    "connect-src 'self'", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"])
if len(policy) > 1900: # Cloudflare takes 2000 characters a line
    sys.exit("the content security policy is too long")
(folder / "_headers").write_text(f"""/*
  Content-Security-Policy: {policy}
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()
  Referrer-Policy: same-origin
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
/v/*
  Cache-Control: public, max-age=31536000, immutable
""")
