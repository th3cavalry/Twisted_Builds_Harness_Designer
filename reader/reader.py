#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Reads the pages waiting on Loomwerks with a vision model on this machine.

It only makes outgoing requests: it asks the site for a page, shows it to the model, and sends the
pins back. Needs Python 3.9+ and nothing else. Settings come from the environment (reader.env):

  SITE           https://loomwerks.project2.build
  READER_KEY     from the site's moderator page
  MODEL_URL      an OpenAI-compatible address (default http://127.0.0.1:11434/v1, Ollama)
  MODEL          the vision model, e.g. qwen3-vl:8b-instruct
  SECOND_MODEL   optional: a different model for the second reading
  READINGS       2 (default) or 1

  reader.py                 work until stopped
  reader.py --once          read one page, if there is one
  reader.py --file a.jpg    read a picture on this machine and print the pins; needs no key
  reader.py --test FOLDER   score the model on your own pages: each picture with a .json of the same name beside it,
                            holding the right pins as [{"pin": "1", "circuit": "...", ...}]; needs no key
  add --fake to any of these to try everything but the model
"""
import argparse
import base64
import json
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

SITE = os.environ.get('SITE', 'https://loomwerks.project2.build').rstrip('/')
KEY = os.environ.get('READER_KEY', '')
MODEL_URL = os.environ.get('MODEL_URL', 'http://127.0.0.1:11434/v1').rstrip('/')
MODEL = os.environ.get('MODEL', 'qwen3-vl:8b-instruct')
SECOND_MODEL = os.environ.get('SECOND_MODEL', '') or MODEL
READINGS = int(os.environ.get('READINGS', '2'))
IDLE_SECONDS = 10
MODEL_SECONDS = 420  # per reading; the site gives a page up after 15 minutes
FIELDS = ('pin', 'circuit', 'color', 'size', 'notes')


def log(*words):
    print(time.strftime('%Y-%m-%d %H:%M:%S'), *words, flush=True)


def site(path, body=None, method=None):
    """A request to the site. Returns bytes."""
    request = urllib.request.Request(
        f'{SITE}/api/reader/{path}',
        data=None if body is None else json.dumps(body).encode(),
        method=method or ('GET' if body is None else 'POST'),
        headers={'authorization': f'Bearer {KEY}', 'user-agent': 'harness-designer-reader'})
    with urllib.request.urlopen(request, timeout=60) as reply:
        return reply.read()


def ask(model, prompt, image, schema, temperature):
    """One reading: a list of rows. Raises if the model gives no usable answer."""
    kind = 'png' if image[:4] == b'\x89PNG' else 'jpeg'
    picture = f'data:image/{kind};base64,{base64.b64encode(image).decode()}'
    body = {
        'model': model,
        'temperature': temperature,
        'max_tokens': 16000,
        'messages': [{'role': 'user', 'content': [
            {'type': 'text', 'text': prompt},
            {'type': 'image_url', 'image_url': {'url': picture}},
        ]}],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'pins', 'strict': True, 'schema': schema}},
    }
    request = urllib.request.Request(
        f'{MODEL_URL}/chat/completions', data=json.dumps(body).encode(), headers={'content-type': 'application/json'})
    with urllib.request.urlopen(request, timeout=MODEL_SECONDS) as reply:
        answer = json.load(reply)['choices'][0]['message']['content']
    found = re.search(r'\{.*\}', answer, re.S)
    rows = json.loads(found.group(0) if found else answer)['rows']
    return [{f: str(row.get(f) or '').strip() for f in FIELDS} for row in rows if isinstance(row, dict)]


def fake(model, prompt, image, schema, temperature):
    """Stands in for the model: a fixed table, with one difference in the second reading."""
    time.sleep(float(os.environ.get('FAKE_SECONDS', '1')))
    rows = [
        dict(pin='1', circuit='Injector cylinder 1', color='RD/WS', size='0.75', notes=''),
        dict(pin='2', circuit='Rail pressure signal', color='SW/BL' if temperature else 'SW/GE', size='0.5', notes=''),
        dict(pin='4', circuit='Ground', color='BR', size='2.5', notes='X1108'),
    ]
    return rows[1:2] if 'close-up' in prompt else rows


def same(a, b):
    """Whether two printed values are the same but for spacing and case."""
    squash = lambda text: re.sub(r'[\s._-]+', '', text).lower()  # noqa: E731
    return squash(a) == squash(b)


def compare(first, second):
    """The first reading, with `doubt` naming the fields the second one read differently."""
    left = {}
    for row in second:
        left.setdefault(row['pin'].lower(), []).append(row)
    result = []
    for row in first:
        twins = left.get(row['pin'].lower())
        other = twins.pop(0) if twins else None
        doubt = ['pin'] if other is None else [f for f in FIELDS if not same(row[f], other[f])]
        result.append({**row, 'doubt': doubt} if doubt else dict(row))
    # Pins only the second reading saw: worth a look, so they are kept and marked.
    for rows in left.values():
        result += [{**row, 'doubt': ['pin']} for row in rows]
    return result


def read(model_call, prompt, image, schema):
    first = model_call(MODEL, prompt, image, schema, 0)
    if READINGS < 2:
        return first
    # Asked differently, so that it does not simply repeat its own mistake word for word.
    again = prompt + '\n\nStart with the last pin and work back to the first.'
    return compare(first, model_call(SECOND_MODEL, again, image, schema, 0.3))


def name_of_model():
    return MODEL if READINGS < 2 or SECOND_MODEL == MODEL else f'{MODEL} + {SECOND_MODEL}'


def work_once(model_call):
    """Reads one waiting page. False if there was none."""
    reply = json.loads(site('next', method='POST'))
    job = reply['job']
    if not job:
        return False
    started = time.time()
    answer = {'turn': job['turn'], 'model': name_of_model()}
    try:
        answer['rows'] = read(model_call, job['prompt'], site(f"pages/{job['id']}"), reply['schema'])
        log('read', job['id'], len(answer['rows']), 'pins in', round(time.time() - started), 's')
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        log('could not read', job['id'], repr(error))
    for wait in (0, 5, 30):  # a finished reading is worth a few tries to deliver
        time.sleep(wait)
        try:
            site(f"pages/{job['id']}", answer)
            break
        except OSError as error:
            log('could not send the answer:', error)
    return True


def score(expected, got):
    """(right cells, all cells) of a reading against a corrected page."""
    rows = {}
    for row in got:
        rows.setdefault(row['pin'].lower(), row)
    right = total = 0
    for row in expected:
        other = rows.pop(row['pin'].lower(), None)
        for field in FIELDS:
            if row[field] or (other and other[field]):
                total += 1
                right += bool(other) and same(row[field], other[field])
    return right, total + len(rows)  # an invented pin is a mistake too


def test(model_call, folder):
    # The site keeps no pictures, so the test pages are this machine's own.
    pages = [(p, p.with_suffix('.json')) for p in sorted(folder.iterdir()) if p.suffix.lower() in ('.jpg', '.jpeg', '.png')]
    pages = [(picture, right) for picture, right in pages if right.exists()]
    if not pages:
        sys.exit(f'No pictures with a .json beside them in {folder}.')
    with urllib.request.urlopen(f'{SITE}/api/prompt', timeout=60) as answer:
        reply = json.load(answer)
    right = total = flagged = wrong = 0
    for picture, answers in pages:
        expected = [{f: str(row.get(f, '')) for f in FIELDS} for row in json.loads(answers.read_text(encoding='utf-8'))]
        started = time.time()
        got = read(model_call, reply['prompt'], picture.read_bytes(), reply['schema'])
        r, t = score(expected, got)
        right, total = right + r, total + t
        truth = {row['pin'].lower(): row for row in expected}
        for row in got:
            real = truth.get(row['pin'].lower())
            for field in FIELDS:
                if real is None or not same(row[field], real[field]):
                    wrong += 1
                    flagged += field in row.get('doubt', ()) or 'pin' in row.get('doubt', ())
        print(f"{picture.name}  {r} of {t} right  {time.time() - started:.0f} s")
    print(f"\n{name_of_model()}, {right} of {total} right ({100 * right / max(1, total):.1f}%)")
    print(f'{flagged} of {wrong} mistakes were marked for the person to check')


def main():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('--once', action='store_true')
    options.add_argument('--file')
    options.add_argument('--test', metavar='FOLDER')
    options.add_argument('--fake', action='store_true')
    options = options.parse_args()
    model_call = fake if options.fake else ask

    if options.file:
        # The site's prompt and form, so that this shows what people would get.
        with urllib.request.urlopen(f'{SITE}/api/prompt', timeout=60) as reply:
            form = json.load(reply)
        with open(options.file, 'rb') as file:
            for row in read(model_call, form['prompt'], file.read(), form['schema']):
                print('\t'.join(row[f] for f in FIELDS), '  <- check ' + ', '.join(row['doubt']) if row.get('doubt') else '')
        return
    if options.test:
        return test(model_call, pathlib.Path(options.test))
    if not KEY:
        sys.exit('Set READER_KEY (see reader.env).')
    log('reading for', SITE, 'with', 'a fake model' if options.fake else name_of_model())
    while True:
        try:
            if work_once(model_call):
                if options.once:
                    return
                continue
        except urllib.error.HTTPError as error:
            if error.code == 401:
                sys.exit('The site does not know this key. Make a new one on the moderator page.')
            log('the site answered', error.code)
        except OSError as error:
            log('no connection:', error)
        if options.once:
            return
        time.sleep(IDLE_SECONDS)


if __name__ == '__main__':
    main()
