#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Writes changelog.html from web/CHANGELOG.md and the app's own CHANGELOG.md.

Usage: web/make-changelog.py OUTPUT   (needs the Python "markdown" package)
"""
import pathlib
import sys

import markdown

HERE = pathlib.Path(__file__).resolve().parent
UPSTREAM = 'https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer'


def html(path):
    text = path.read_text(encoding='utf-8').removeprefix('# Changelog\n')
    return markdown.markdown(text, tab_length=2, extensions=['sane_lists'])


PAGE = f'''<!doctype html>
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Changelog - Harness Designer (web app)</title>
<script src="load.js" data-version="dev"></script>
<script src="theme.js"></script>
<link rel="stylesheet" href="site.css">
<style>
  body {{ max-width: 46rem; margin: 0 auto; padding: 1rem; line-height: 1.5;
         overflow-wrap: anywhere; }}
  section {{ border-top: 2px solid #888; margin-top: 2rem; }}
  li {{ margin: .4rem 0; }}
  blockquote {{ margin: 1rem 0; padding-left: 1rem; border-left: 4px solid #888; }}
</style>
</head>
<body>
<div class="bar noprint"><a class="brand" href="./"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M2 7h6c4 0 4 10 8 10h6" stroke="#d62728"/><path d="M2 12h20" stroke="currentColor"/><path d="M2 17h6c4 0 4-10 8-10h6" stroke="#1f5fd6"/></svg>Harness Designer</a><div data-theme-menu></div></div>
<h1>Changelog</h1>
<p><a href="#web">Web app additions</a> &middot; <a href="#original">Original app</a></p>
<section id="web">
<h1>Web app additions</h1>
<p>Changes made only in this unofficial web version. Please do not report problems with these to
Twisted Builds LLC.</p>
{html(HERE / 'CHANGELOG.md')}
</section>
<section id="original">
<h1>Original app by Twisted Builds LLC</h1>
<p>Written by Twisted Builds LLC, up to the version this web app is built from. Some of it applies
only to the desktop app. Newer versions: <a href="{UPSTREAM}/releases">their releases</a>.</p>
{html(HERE.parent / 'CHANGELOG.md')}
</section>
</body>
</html>
'''
pathlib.Path(sys.argv[1]).write_text(PAGE, encoding='utf-8')
