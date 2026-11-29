"""Builds the data of the listening page (founder, 28 Nov 2026: "go" to choosing the radio's and the weapons' sounds by
ear, several candidates per sound on one page): for each sound of the game to choose again, the one the game plays now
and candidates from Kenney's CC0 packs (fetch-kenney-packs.py), family by family, plus four recordings of walkie-talkies
for the radio (fetch-radio-sources.py and two more Freesound CC0 previews). Nothing is ranked: the ear chooses.
Every clip is made mono, its leading silence cut, held to the sound's longest useful length with a fade, brought to
the same peak as the game's own sounds (-1.5 dBFS) and written as MP3, which every browser plays.
Writes <out>/clips.json: {"cues": [...], "clips": {code: {"b64": ..., "seconds": ...}}} and <out>/manifest.json (code to
source file, for installing the picks).
Run from the scene root:
  python3 -I tools/audio/build-listening-data.py <packs dir> <extra recordings dir> <out dir>
"""
import base64, glob, json, os, re, subprocess, sys

PACKS, EXTRA, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
GAME = 'assets/sounds/game'
RADIO = 'tools/audio/src/radio'


def pack(name, pattern):
    return sorted(glob.glob(f'{PACKS}/{name}/Audio/{pattern}'))


LASERS = [
    ('Laser petit (Sci-fi Sounds)', pack('sci-fi-sounds', 'laserSmall_*.ogg')),
    ('Laser gros (Sci-fi Sounds)', pack('sci-fi-sounds', 'laserLarge_*.ogg')),
    ('Laser rétro (Sci-fi Sounds)', pack('sci-fi-sounds', 'laserRetro_*.ogg')),
    ('Laser (Digital Audio)', pack('digital-audio', 'laser?.ogg')),
    ('Zap et phaser (Digital Audio)', pack('digital-audio', 'zap?.ogg') + pack('digital-audio', 'phaserDown?.ogg')),
]
# key, letter of its codes, name, where it plays, the game's file, longest clip (s), a burst (count, ms) or None, families.
CUES = [
    ('radio', 'R', 'Radio du QG', "À chaque ligne du briefing d'arrivée, quatre fois en quinze secondes.", 'radio-in', 1.5, None, [
        ('Talkie-walkie, enregistrements réels (Freesound)', [f'{RADIO}/47646.mp3', f'{RADIO}/760245.mp3', f'{RADIO}/47648.mp3', f'{EXTRA}/524205.mp3', f'{EXTRA}/346323.mp3']),
        ('Grattement (Interface Sounds)', pack('interface-sounds', 'scratch_*.ogg')),
        ("Bruit d'ordinateur (Sci-fi Sounds)", pack('sci-fi-sounds', 'computerNoise_*.ogg')),
        ('Parasites (Digital Audio)', pack('digital-audio', 'spaceTrash?.ogg')),
        ('Interrupteur (Interface Sounds)', pack('interface-sounds', 'switch_*.ogg')),
    ]),
    ('rifle', 'F', 'Fusil du Shooter', 'Cinq tirs par seconde tant que le clic est tenu. Les tourelles jouent le même son.', 'gun-shot', 0.8, (6, 200), LASERS),
    ('pistol', 'P', 'Pistolet du Medic', 'Un tir toutes les 0,45 s.', 'medic-shot', 0.8, (3, 450), LASERS),
    ('swing', 'S', 'Matraque du Bulwark : le coup part', 'Un coup toutes les 0,6 s, entendu même dans le vide.', 'baton-swing', 0.8, (3, 600), [
        ('Lame (RPG Audio)', pack('rpg-audio', 'knifeSlice*.ogg') + pack('rpg-audio', 'drawKnife?.ogg')),
        ('Tissu, souffle (RPG Audio)', pack('rpg-audio', 'cloth?.ogg')),
        ('Saut de phase (Digital Audio)', pack('digital-audio', 'phaseJump?.ogg')),
        ('Champ de force (Sci-fi Sounds)', pack('sci-fi-sounds', 'forceField_*.ogg')),
    ]),
    ('hit', 'H', 'Matraque du Bulwark : le coup touche', 'Juste après le son du coup, quand il atteint le parasite ou un petit.', 'baton-hit', 0.9, (3, 600), [
        ('Métal lourd (Impact Sounds)', pack('impact-sounds', 'impactMetal_heavy_*.ogg')),
        ('Métal moyen (Impact Sounds)', pack('impact-sounds', 'impactMetal_medium_*.ogg')),
        ('Coup de poing lourd (Impact Sounds)', pack('impact-sounds', 'impactPunch_heavy_*.ogg')),
        ('Coup de poing moyen (Impact Sounds)', pack('impact-sounds', 'impactPunch_medium_*.ogg')),
        ('Plaque lourde (Impact Sounds)', pack('impact-sounds', 'impactPlate_heavy_*.ogg')),
        ('Cloche lourde (Impact Sounds)', pack('impact-sounds', 'impactBell_heavy_*.ogg')),
        ('Matière molle lourde (Impact Sounds)', pack('impact-sounds', 'impactSoft_heavy_*.ogg')),
        ('Métal (Sci-fi Sounds)', pack('sci-fi-sounds', 'impactMetal_*.ogg')),
    ]),
    ('mark', 'T', 'Tir qui touche', "Le petit tic qui confirme qu'un tir du Shooter a touché, jusqu'à cinq fois par seconde.", 'hit-mark', 0.25, (6, 200), [
        ('Tic (Interface Sounds)', pack('interface-sounds', 'tick_*.ogg')),
        # Ten to thirty milliseconds each: ticks, not the radio sounds their name suggests.
        ('Glitch (Interface Sounds)', pack('interface-sounds', 'glitch_*.ogg')),
        ('Clic (Interface Sounds)', pack('interface-sounds', 'click_*.ogg')),
        ('Goutte (Interface Sounds)', pack('interface-sounds', 'drop_*.ogg')),
        ('Verre (Interface Sounds)', pack('interface-sounds', 'glass_*.ogg')),
        ('Clic (UI Audio)', pack('ui-audio', 'click?.ogg')),
        ('Impact léger (Impact Sounds)', pack('impact-sounds', 'impactGeneric_light_*.ogg')),
        ('Verre léger (Impact Sounds)', pack('impact-sounds', 'impactGlass_light_*.ogg')),
        ('Métal léger (Impact Sounds)', pack('impact-sounds', 'impactMetal_light_*.ogg')),
        ('Plaque légère (Impact Sounds)', pack('impact-sounds', 'impactPlate_light_*.ogg')),
    ]),
]


def run(cmd):
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        raise SystemExit(f'ffmpeg failed: {" ".join(cmd)}\n{result.stderr.decode()[-800:]}')
    return result


def clip(source, longest, trim=True):
    """The MP3 of a source: mono, its leading silence cut, at most `longest` seconds, peak at -1.5 dBFS."""
    head = 'silenceremove=start_periods=1:start_threshold=-50dB,' if trim else ''
    shape = f'{head}atrim=duration={longest},asetpts=N/SR/TB,afade=t=in:d=0.003'
    raw = run(['ffmpeg', '-v', 'error', '-i', source, '-ac', '1', '-ar', '44100', '-af', shape, '-f', 'wav', '-']).stdout
    stats = subprocess.run(['ffmpeg', '-hide_banner', '-i', '-', '-af', 'astats=measure_overall=Peak_level:measure_perchannel=none', '-f', 'null', '-'], input=raw, capture_output=True).stderr.decode()
    peak = float(re.findall(r'Peak level dB: (-?[\d.]+)', stats)[-1])
    seconds = (len(raw) - 44) / 2 / 44100
    fade = min(0.12, seconds * 0.3)
    level = f'volume={-1.5 - peak:.2f}dB,afade=t=out:st={max(0, seconds - fade):.3f}:d={fade:.3f}'
    mp3 = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'wav', '-i', '-', '-af', level, '-c:a', 'libmp3lame', '-q:a', '4', '-f', 'mp3', '-'], input=raw, capture_output=True).stdout
    return {'b64': base64.b64encode(mp3).decode(), 'seconds': round(seconds, 2)}


os.makedirs(OUT, exist_ok=True)
clips, cues, manifest, made = {}, [], {}, {}
for key, letter, name, where, current, longest, burst, families in CUES:
    now = f'{letter}0'
    clips[now] = clip(f'{GAME}/{current}.ogg', 5, trim=False)
    manifest[now] = f'{GAME}/{current}.ogg'
    rows, n = [], 0
    for label, sources in families:
        codes = []
        for source in sources:
            n += 1
            code = f'{letter}{n}'
            # The same source at the same length is encoded once (the rifle and the pistol share their candidates).
            made.setdefault((source, longest), clip(source, longest))
            clips[code] = made[(source, longest)]
            manifest[code] = source.replace(PACKS + '/', 'kenney:').replace(EXTRA + '/', 'freesound:')
            codes.append(code)
        rows.append({'label': label, 'codes': codes})
    cues.append({'key': key, 'name': name, 'where': where, 'current': now, 'burst': burst, 'families': rows})
    print(key, n, 'candidates')
json.dump({'cues': cues, 'clips': clips}, open(f'{OUT}/clips.json', 'w'), ensure_ascii=False)
json.dump(manifest, open(f'{OUT}/manifest.json', 'w'), ensure_ascii=False, indent=1)
print(len(clips), 'clips,', os.path.getsize(f'{OUT}/clips.json'), 'bytes')
