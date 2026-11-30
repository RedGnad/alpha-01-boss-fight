"""Builds the data of the sound review page (founder, 30 Nov 2026: "on fait quoi pour le son ?... des essais à
écouter"): every sound the game plays today, heard alone, grouped by the moment it belongs to, so his ear says which
ones to redo before any candidate is made. Each clip is the game's own file as MP3 (every browser plays it), mono,
at its own level; a music is an excerpt.
Writes <out>/clips.json: {"groups": [{"name", "cues": [{"key", "name", "where", "code"}]}], "clips": {code: {"b64",
"seconds"}}}.
Run from the scene root:
  python3 -I tools/audio/build-review-data.py <out dir>
"""
import base64, json, os, subprocess, sys

OUT = sys.argv[1]
GAME = 'assets/sounds/game'
# (file, name, where it plays, excerpt as (start, seconds) or None for the whole file)
GROUPS = [
    ("L'arrivée et le lobby", [
        ('landing', "L'atterrissage", "La cinématique d'arrivée, un seul fichier : la descente, le contact, les moteurs coupés.", None),
        ('radio-in', 'La radio de la Terre', 'À chaque ligne du briefing. Ton choix du 28 nov.', None),
        ('capsule-door', 'Les portes de la capsule', 'Quand tu choisis ta classe.', None),
        ('door', 'Le sas', "La porte du sas qui s'ouvre et se ferme, et la fin de la cinématique d'arrivée.", None),
    ]),
    ('Le Parasite', [
        ('rise', 'Son entrée', 'Quand il sort du réacteur. Aussi quand une tourelle se lève.', None),
        ('mimic-step', 'Ses pas', 'À chaque patte posée, là où il est.', None),
        ('mimic-windup', 'Il prépare une attaque', 'Avant chaque attaque, son cœur qui charge. Ton choix du 24 nov.', None),
        ('mimic-slam', 'La frappe', "L'attaque en ligne, quand elle tombe. Ton choix du 24 nov.", None),
        ('mimic-spin', 'La vrille', "L'attaque en anneau. Ton choix du 24 nov.", None),
        ('mimic-dash', 'La ruée', "L'attaque en traînée. Ton choix du 24 nov.", None),
        ('mimic-contact', 'Un héros touché', 'Entendu par le héros qui prend le coup.', None),
        ('mimic-summon', 'Il invoque ses petits', 'En finale, depuis le centre du réacteur.', None),
        ('minion-bite', "La morsure d'un petit", 'Chaque attaque des petits parasites.', None),
        ('minion-death', "La mort d'un petit", 'Ton choix du 24 nov.', None),
        ('possession', 'La possession', "Quand il prend un héros, sur les 3 secondes de la scène. Ton choix du 24 nov.", None),
        ('mimic-berserk', 'Le berserk', "Quand le temps de la finale est écoulé et qu'il s'enrage.", None),
        ('mimic-death', 'Sa mort', 'La scène de fin quand les héros gagnent : les rayons, puis il éclate.', None),
    ]),
    ('Les héros', [
        ('gun-shot', 'Le fusil du Shooter', 'Cinq tirs par seconde, et les tourelles. Ton choix du 28 nov.', None),
        ('hit-mark', 'Le tir qui touche', "Le petit tic quand un tir du Shooter touche. Pas choisi le 28 nov.", None),
        ('medic-shot', 'Le pistolet du Medic', 'Ton choix du 28 nov.', None),
        ('baton-swing', 'La masse du Bulwark : le coup part', 'À chaque coup, même dans le vide.', None),
        ('baton-hit', 'La masse du Bulwark : le coup touche', 'Pas choisi le 28 nov.', None),
        ('stun', 'Le Parasite étourdi', 'La charge du Bulwark ou le piège du Shooter qui prend. Aussi une erreur sur une console.', None),
        ('hurt', 'Tu prends un coup', 'Chaque dégât reçu.', None),
        ('heal', 'Un soin', 'Le kit du Medic, un fragment ramassé, un panneau de console réussi.', None),
        ('rise-up', 'Un héros relevé', 'Quand un allié te relève, ou que tu relèves quelqu’un.', None),
        ('lose', 'Un héros meurt', 'Coupé après une seconde et demie en jeu.', (0, 2.0)),
        ('click', 'Une capacité lancée', 'E ou F, et les touches dans une console.', None),
    ]),
    ('La base', [
        ('ship-hum', 'Le fond sonore de la base', 'En boucle, partout, tout le temps.', (0, 12.0)),
        ('console', 'Une console qui se lance', "Quand l'écran d'une console s'ouvre.", None),
        ('field', 'Le champ de force', 'Le verrou du réacteur, une fois sa console relancée.', None),
        ('siren', "L'alarme de la base", 'Le compte à rebours de la purge, et quand le Parasite fonce sur son hôte.', None),
        ('purge-blast', "L'explosion de la purge", 'À la fin du compte à rebours, dans toute la base.', None),
        ('blast', 'Une explosion', "L'impact d'un gros coup.", None),
    ]),
    ('Les musiques', [
        ('music-lobby', 'Lobby', 'Un extrait de 20 secondes.', (20, 20.0)),
        ('music-hunt', 'La chasse', 'Un extrait de 20 secondes.', (20, 20.0)),
        ('music-final', 'La finale', 'Un extrait de 20 secondes.', (30, 20.0)),
        ('music-last-hero', 'Le dernier héros', 'Un extrait de 20 secondes.', (15, 20.0)),
        ('music-end', "L'écran de fin", 'Un extrait de 20 secondes.', (0, 20.0)),
    ]),
]


def clip(path, excerpt):
    cut = ['-ss', str(excerpt[0]), '-t', str(excerpt[1])] if excerpt else []
    fade = f'afade=t=in:d=0.02,afade=t=out:st={excerpt[1] - 0.4}:d=0.4' if excerpt else 'anull'
    mp3 = subprocess.run(['ffmpeg', '-v', 'error', *cut, '-i', path, '-ac', '1', '-ar', '44100', '-af', fade, '-c:a', 'libmp3lame', '-q:a', '5', '-f', 'mp3', '-'], capture_output=True)
    if mp3.returncode != 0:
        raise SystemExit(f'ffmpeg failed on {path}: {mp3.stderr.decode()[-400:]}')
    seconds = float(subprocess.run(['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip())
    return {'b64': base64.b64encode(mp3.stdout).decode(), 'seconds': round(excerpt[1] if excerpt else seconds, 2)}


os.makedirs(OUT, exist_ok=True)
groups, clips = [], {}
for name, cues in GROUPS:
    rows = []
    for file, label, where, excerpt in cues:
        path = f'{GAME}/{file}.ogg'
        if not os.path.exists(path):
            raise SystemExit(f'missing {path}')
        clips[file] = clip(path, excerpt)
        rows.append({'key': file, 'name': label, 'where': where, 'code': file})
    groups.append({'name': name, 'cues': rows})
json.dump({'groups': groups, 'clips': clips}, open(f'{OUT}/clips.json', 'w'), ensure_ascii=False)
print(sum(len(g['cues']) for g in groups), 'sounds,', os.path.getsize(f'{OUT}/clips.json'), 'bytes')
missing = sorted(set(f[:-4] for f in os.listdir(GAME) if f.endswith('.ogg')) - set(clips))
print('not on the page:', missing)
