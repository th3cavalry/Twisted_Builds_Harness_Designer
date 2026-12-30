# SPDX-License-Identifier: GPL-3.0-or-later
"""stamp.py FOLDER VERSION: marks the published pages and scripts, for web/load.js, and compresses the app."""
import gzip
import hashlib
import pathlib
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
for old in folder.glob("engine-*.wasm.gz"):
    old.unlink()
packed = gzip.compress(wasm, 9, mtime=0)
if len(packed) > 25 * 1024 * 1024:
    sys.exit("the compressed app is over 25 MiB")
(folder / f"{name}.gz").write_bytes(packed)
(folder / ENGINE).unlink()
editor = folder / "edit.html"
if editor.read_text().count(f"'{ENGINE}'") != 1:
    sys.exit("edit.html does not name the app file once")
editor.write_text(editor.read_text().replace(f"'{ENGINE}'", f"'{name}'"))
print(f"{name}: {len(wasm):,} bytes, {len(packed):,} compressed")
for script in folder.glob("*.js"):
    # Workers and other places without a page have no pageFiles.
    script.write_text(script.read_text() + f'\n;if (globalThis.pageFiles) pageFiles.seen["{script.name}"] = "{version}";\n')
