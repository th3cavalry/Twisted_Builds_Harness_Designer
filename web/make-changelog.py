#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Writes changelog.html from web/CHANGELOG.md and docs/original/CHANGELOG.md.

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
<title>Changelog - Loomwerks</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke-width='3' stroke-linecap='round'%3E%3Cpath d='M2 4.5c6 0 6 5.5 11.5 6.5' stroke='%23d62728'/%3E%3Cpath d='M2 12h11.5' stroke='%23f2b61b'/%3E%3Cpath d='M2 19.5c6 0 6-5.5 11.5-6.5' stroke='%231f5fd6'/%3E%3Cpath d='M14.5 12h7' stroke='%2358626b' stroke-width='8' stroke-linecap='butt'/%3E%3C/svg%3E">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/loomwerks.webmanifest">
<meta name="description" content="What is new in Loomwerks, the wiring harness designer for your browser.">
<script src="load.js" data-version="dev"></script>
<script src="report.js"></script>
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
<div class="bar noprint"><a class="brand" href="./"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M2 4.5c6 0 6 5.5 11.5 6.5" stroke="#d62728"/><path d="M2 12h11.5" stroke="#f2b61b"/><path d="M2 19.5c6 0 6-5.5 11.5-6.5" stroke="#1f5fd6"/><path d="M14.5 12h7" stroke="currentColor" style="stroke-width:8;stroke-linecap:butt"/></svg><span>Loomwerks <i>by project2.build</i><small>Where projects become builds.</small></span></a><div data-theme-menu></div></div>
<h1>Changelog</h1>
<p><a href="#web">Loomwerks</a> &middot; <a href="#original">The original it is built on</a></p>
<section id="web">
<h1>Loomwerks</h1>
<p>What we changed. Please do not report problems with these to Twisted Builds LLC.</p>
{html(HERE / 'CHANGELOG.md')}
</section>
<section id="original">
<h1>Twisted Builds Harness Designer</h1>
<p>Written by Twisted Builds LLC, up to the version Loomwerks is built on. Some of it applies
only to the desktop app. Newer versions: <a href="{UPSTREAM}/releases">their releases</a>.</p>
{html(HERE.parent / 'docs' / 'original' / 'CHANGELOG.md')}
</section>
<p data-report></p>
</body>
</html>
'''
pathlib.Path(sys.argv[1]).write_text(PAGE, encoding='utf-8')
