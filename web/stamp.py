# SPDX-License-Identifier: GPL-3.0-or-later
"""stamp.py FOLDER VERSION: marks the published pages and scripts, for web/load.js, and compresses the app."""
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
(folder / "_headers").write_text("/v/*\n  Cache-Control: public, max-age=31536000, immutable\n")
