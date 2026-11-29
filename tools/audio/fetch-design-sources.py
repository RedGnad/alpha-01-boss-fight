"""Fetches the raw materials for the mimic's sound identity (founder, 24 Nov 2026: an alien of "l'altérité", its body
metal, machine or ethereal, its core abstract energy, the ship inert metal; nothing wet, no voice): resonant metal,
metal impacts, electricity, breaking glass, machinery. From Freesound, CC0 or Attribution only, the most downloaded
whose title names the material; their HQ previews go to tools/audio/src/design/<id>.mp3 and their credits to
tools/audio/src/design/sources.json (docs/audio-sources.md lists them). Run from the scene root:
  python3 -I tools/audio/fetch-design-sources.py
"""
import html, json, os, re, time, urllib.parse, urllib.request

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
OUT = 'tools/audio/src/design'
INGREDIENTS = [
    ('bowl', ['singing bowl', 'tibetan bowl'], ['bowl'], (2, 20)),
    ('bowed', ['bowed cymbal', 'bowed metal', 'cymbal bow'], ['bow'], (2, 20)),
    ('metal_hit', ['metal impact', 'metal hit', 'anvil'], ['metal', 'anvil', 'impact'], (0.2, 4)),
    ('metal_plate', ['metal plate', 'sheet metal', 'steel plate'], ['plate', 'sheet', 'steel'], (0.3, 6)),
    ('spark', ['electric spark', 'electricity', 'tesla coil'], ['spark', 'electric', 'tesla', 'zap'], (0.2, 6)),
    ('glass', ['glass break', 'glass shatter', 'crystal break'], ['glass', 'shatter', 'crystal'], (0.3, 4)),
    ('servo', ['servo motor', 'robot servo', 'mechanical servo'], ['servo', 'robot', 'motor'], (0.3, 5)),
    ('ring', ['metal ring', 'chime metal', 'bell hit'], ['ring', 'chime', 'bell'], (0.5, 8)),
]


def search(query, lo, hi):
    params = {'q': query, 'f': f'license:("Creative Commons 0" OR "Attribution") duration:[{lo} TO {hi}]', 's': 'Downloads (most first)'}
    req = urllib.request.Request('https://freesound.org/search/?' + urllib.parse.urlencode(params),
                                 headers={'User-Agent': UA, 'Accept': 'text/html', 'Referer': 'https://freesound.org/'})
    page = urllib.request.urlopen(req, timeout=40).read().decode('utf-8', 'ignore')
    out = []
    for card in page.split('<div class="bw-search__result"')[1:]:
        attr = lambda name: html.unescape((re.search(r'data-%s="([^"]*)"' % name, card) or [None, ''])[1])
        lic = re.search(r'License: ([^"<]+)', card)
        link = re.search(r'href="(/people/[^"]+/sounds/\d+/)"', card)
        if lic and link:
            out.append({'id': int(attr('sound-id')), 'title': attr('title'), 'author': attr('username'), 'license': lic.group(1).strip(),
                        'downloads': int(attr('num-downloads') or 0), 'duration': round(float(attr('duration') or 0), 2),
                        'preview': attr('mp3').replace('-lq.mp3', '-hq.mp3'), 'page': 'https://freesound.org' + link.group(1)})
    return out


os.makedirs(OUT, exist_ok=True)
chosen = {}
for key, queries, words, (lo, hi) in INGREDIENTS:
    found = {}
    for q in queries:
        for s in search(q, lo, hi):
            if any(w in s['title'].lower() for w in words) and s['license'] in ('Creative Commons 0', 'Attribution'):
                found.setdefault(s['id'], s)
        time.sleep(1)
    best = sorted(found.values(), key=lambda s: (s['license'] != 'Creative Commons 0', -s['downloads']))[:3]
    for s in best:
        path = f"{OUT}/{s['id']}.mp3"
        if not os.path.exists(path):
            req = urllib.request.Request(s['preview'], headers={'User-Agent': UA, 'Referer': 'https://freesound.org/'})
            open(path, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
    chosen[key] = best
    print(key, [(s['id'], s['title'][:28], s['author'], s['license'], s['duration']) for s in best])
json.dump(chosen, open(f'{OUT}/sources.json', 'w'), ensure_ascii=False, indent=1)
