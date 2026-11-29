"""Downloads Kenney's audio packs (kenney.nl/assets, Creative Commons Zero: each pack's own License.txt says so) and
unpacks each into its own folder, for the listening page (build-listening-data.py). Sounds made and finished by a
sound designer, in packs that hold together (founder, 28 Nov 2026, after many rounds on the radio and the weapons with
recordings chosen blind by their titles: "après beaucoup d'itérations on a fait peu de progrès"; "go" to choosing by
ear among such packs).
The route is the one each pack's page uses: its "Continue without donating" link asks
https://kenney.nl/download-link/<hex of "assets/<slug>"> for a fresh signed address, which is then followed.
Only the sounds chosen are copied into the project (tools/audio/src/kenney); the packs themselves stay outside it.
Run from the scene root:
  python3 -I tools/audio/fetch-kenney-packs.py <out dir> [<pack slug> ...]
"""
import json, os, re, sys, urllib.request, zipfile

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
PACKS = ['sci-fi-sounds', 'impact-sounds', 'interface-sounds', 'digital-audio', 'ui-audio', 'rpg-audio']
out = sys.argv[1]
for slug in sys.argv[2:] or PACKS:
    page_url = f'https://kenney.nl/assets/{slug}'

    def get(url):
        request = urllib.request.Request(url, headers={'User-Agent': UA, 'Referer': page_url, 'Accept': '*/*'})
        return urllib.request.urlopen(request, timeout=120).read()

    page = get(page_url).decode('utf-8', 'ignore')
    ident = re.search(r"data-download-id='([0-9a-f]+)'", page).group(1)
    assert bytes.fromhex(ident).decode() == f'assets/{slug}'
    archive = f'{out}/{slug}.zip'
    os.makedirs(out, exist_ok=True)
    open(archive, 'wb').write(get(json.loads(get(f'https://kenney.nl/download-link/{ident}'))['url']))
    # Each pack into its own folder, no entry allowed out of it.
    target = os.path.realpath(f'{out}/{slug}')
    os.makedirs(target, exist_ok=True)
    sounds = 0
    with zipfile.ZipFile(archive) as pack:
        for entry in pack.infolist():
            place = os.path.realpath(os.path.join(target, entry.filename))
            if entry.is_dir() or not place.startswith(target + os.sep):
                continue
            os.makedirs(os.path.dirname(place), exist_ok=True)
            open(place, 'wb').write(pack.read(entry))
            sounds += entry.filename.lower().endswith('.ogg')
    licence = [line.strip() for line in open(f'{target}/License.txt', errors='replace') if 'License:' in line]
    print(slug, sounds, 'sounds,', licence)
