# SPDX-License-Identifier: GPL-3.0-or-later
"""stamp.py FOLDER VERSION: marks the published pages and scripts, for web/load.js."""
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
for script in folder.glob("*.js"):
    # Workers and other places without a page have no pageFiles.
    script.write_text(script.read_text() + f'\n;if (globalThis.pageFiles) pageFiles.seen["{script.name}"] = "{version}";\n')
