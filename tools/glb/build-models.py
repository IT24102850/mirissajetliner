"""Build public/models/*.glb and public/models/credits.json from the
downloaded sources listed in tools/glb/models.json.

    python -P tools/glb/build-models.py

Entries under "wanted" are built too when their source file exists in
assets-src/models/ (and replace a "models" entry with the same "out"): drop
the download in, re-run, done. Each output carries its credit in
asset.extras, and credits.json feeds the site's credits list (CC-BY requires
attribution).
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, 'assets-src', 'models')
OUT = os.path.join(ROOT, 'public', 'models')

cfg = json.load(open(os.path.join(HERE, 'models.json'), encoding='utf-8'))
plan = {}
for e in cfg['models'] + cfg.get('wanted', []):
    if os.path.exists(os.path.join(SRC, e['src'])):
        plan[e['out']] = e          # a later "wanted" entry wins when present
    elif e in cfg['models']:
        print(f"!! missing source {e['src']} for {e['out']}")

credits = []
for out, e in plan.items():
    cmd = [sys.executable, '-P', os.path.join(HERE, 'repack.py'),
           os.path.join(SRC, e['src']), os.path.join(OUT, out),
           *e.get('args', []), '--credit', json.dumps(e['credit'])]
    subprocess.run(cmd, check=True)
    credits.append({'file': out, 'species': e['species'], 'length_m': e['length_m'], **e['credit']})

with open(os.path.join(OUT, 'credits.json'), 'w', encoding='utf-8', newline='\n') as f:
    json.dump(credits, f, indent=2)
    f.write('\n')
print(f'credits.json: {len(credits)} models')
missing = [w for w in cfg.get('wanted', []) if w['out'] not in {c['file'] for c in credits}]
for w in missing:
    print(f"   wanted, not downloaded yet: {w['credit']['title']} by {w['credit']['author']} -> assets-src/models/{w['src']}  ({w['credit']['source']})")
