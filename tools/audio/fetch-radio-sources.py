"""Fetches the raw material for Earth's transmissions (founder, 28 Nov 2026: each line of the arrival's briefing played
the interface's button click, the consoles' own sound): real recordings of a radio channel opening, from Freesound,
CC0, each one's own page read for its licence and for how it was made:
- 760245, LukaCafuka, "Walkie-talkie end of transmission": an ELBEX GT 410 as its transmit button is released,
  recorded with a Zoom H1n (the key's click);
- 47646, ReadeOnly, "End radio transmission": the burst of static at the end of a transmission, a toy walkie-talkie;
- 47648, ReadeOnly, "NOISEshort.wav": the background static of that same transmission.
A first version cut the two Quindar tones (the 250 ms beeps, 2525 and 2475 Hz, that keyed Houston's transmitter) out of
NASA's "Apollo 11 Highlights" recording (archive.org/details/Apollo11AudioHighlights, public domain). Heard in the
game the same day, a bare tone reads as a kitchen appliance, not as a radio (founder: "le bip est super désagréable.
On veut un son cohérent avec une communication, pas un bip de four de fast food"): what says radio is the channel's
noise, not its signalling tone. Left out of the search too: 522164 (made by amplifying a recording's noise floor),
524205 and 346323 (their pages do not say how they were made), 701330 (a rumble under 600 Hz, no static in it).
Writes tools/audio/src/radio/<id>.mp3 (Freesound's HQ previews) and sources.json (docs/audio-sources.md credits them).
Run from the scene root:
  python3 -I tools/audio/fetch-radio-sources.py
"""
import html, json, os, re, time, urllib.request

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
OUT = 'tools/audio/src/radio'
PAGES = {
    760245: 'https://freesound.org/people/LukaCafuka/sounds/760245/',
    47646: 'https://freesound.org/people/ReadeOnly/sounds/47646/',
    47648: 'https://freesound.org/people/ReadeOnly/sounds/47648/',
}


def get(url):
    request = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*', 'Referer': 'https://freesound.org/'})
    return urllib.request.urlopen(request, timeout=60).read()


os.makedirs(OUT, exist_ok=True)
sources = []
for sound, page_url in PAGES.items():
    page = get(page_url).decode('utf-8', 'ignore')
    preview = re.search(r'https://cdn\.freesound\.org/previews/\d+/%d_\d+-hq\.mp3' % sound, page).group(0)
    licences = sorted(set(re.findall(r'https?://creativecommons\.org/[a-z]+/[a-z0-9./-]+', page)))
    title = html.unescape(re.search(r'<title>(.*?)</title>', page, re.S).group(1)).strip()
    described = page.split('soundDescriptionSection', 1)[1][:1500]
    description = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', described))).split('Sound illegal')[0].strip(' ">')
    open(f'{OUT}/{sound}.mp3', 'wb').write(get(preview))
    sources.append({'id': sound, 'title': title, 'page': page_url, 'licence': licences, 'description': description, 'preview': preview})
    print(sound, title, licences, os.path.getsize(f'{OUT}/{sound}.mp3'))
    time.sleep(1)
json.dump(sources, open(f'{OUT}/sources.json', 'w'), ensure_ascii=False, indent=1)
