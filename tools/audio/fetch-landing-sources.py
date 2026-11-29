"""Fetches the raw materials for the dropship's landing (founder, 28 Nov 2026: the arrival's cutscene is the team's
ship coming down on the Moon): rocket and jet engines, a heavy thud, a hiss of gas. From Freesound, CC0 only, the most
downloaded whose title names the thing, by the same route as fetch-design-sources.py (Freesound's own search pages);
their HQ previews go to tools/audio/src/landing/<id>.mp3 and their credits to tools/audio/src/landing/sources.json
(docs/audio-sources.md lists the ones used). Run from the scene root:
  python3 -I tools/audio/fetch-landing-sources.py
"""
import html, json, os, re, time, urllib.parse, urllib.request

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
OUT = 'tools/audio/src/landing'
INGREDIENTS = [
    ('rocket', ['rocket engine', 'rocket launch', 'rocket thruster'], ['rocket', 'thrust'], (6, 60)),
    ('jet', ['jet engine', 'turbine engine', 'afterburner'], ['jet', 'turbine', 'afterburner'], (6, 60)),
    ('hiss', ['steam hiss', 'air release', 'pneumatic hiss'], ['hiss', 'steam', 'pneumatic', 'air'], (0.5, 8)),
    ('thud', ['heavy thud', 'metal thud', 'heavy impact'], ['thud', 'impact'], (0.3, 4)),
]


def search(query, lo, hi):
    params = {'q': query, 'f': f'license:"Creative Commons 0" duration:[{lo} TO {hi}]', 's': 'Downloads (most first)'}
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
            if any(w in s['title'].lower() for w in words) and s['license'] == 'Creative Commons 0':
                found.setdefault(s['id'], s)
        time.sleep(1)
    best = sorted(found.values(), key=lambda s: -s['downloads'])[:4]
    for s in best:
        path = f"{OUT}/{s['id']}.mp3"
        if not os.path.exists(path):
            req = urllib.request.Request(s['preview'], headers={'User-Agent': UA, 'Referer': 'https://freesound.org/'})
            open(path, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
    chosen[key] = best
    print(key, [(s['id'], s['title'][:34], s['author'], s['license'], s['duration'], s['downloads']) for s in best])
json.dump(chosen, open(f'{OUT}/sources.json', 'w'), ensure_ascii=False, indent=1)
