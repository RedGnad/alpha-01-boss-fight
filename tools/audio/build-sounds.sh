#!/bin/bash
# Builds the game's sounds and music (founder, 23 Nov: "il nous faut du son... et de la musique épique") from real
# recordings and CC0 music, with ffmpeg (the audio-video skill's route without a DAW; the same recipes can be redone in
# REAPER). Sources and licences: docs/audio-sources.md. Usage, from the scene root:
#   tools/audio/build-sounds.sh <sources dir> <out dir>
# <sources dir> holds freesound/<id>.mp3 (the Freesound HQ previews) and music/ (the OpenGameArt files); the
# effects' sources are kept in tools/audio/src, the music's are downloaded again from the links in the notes.
set -euo pipefail
SRC="$1"
OUT="$2"
mkdir -p "$OUT"
FS="$SRC/freesound"
MU="$SRC/music"
ENC=(-vn -ac 1 -ar 48000 -c:a libvorbis -q:a 5)
LOUD="loudnorm=I=-16:TP=-1.5:LRA=11"
f() { ffmpeg -hide_banner -loglevel error -y "$@"; }

# The ship's siren (purge, rush, summon): a real alarm, 3 s, its low end cut.
f -ss 0 -t 3.0 -i "$FS/610056.mp3" -af "highpass=f=180,afade=t=out:st=2.6:d=0.4,$LOUD" "${ENC[@]}" "$OUT/siren.ogg"

# The mimic's sounds, the hero's hurt and the possession are designed by tools/audio/build-mimic-sounds.py since
# 24 Nov (founder: the mimic is an alien of "l'altérité", no voice, nothing wet; the growl and the squish are gone).

# A heavy blast (the purge, a down, the charged shot): two real explosions, the near one bright, the far one low.
f -ss 0.64 -t 2.9 -i "$FS/165911.mp3" -ss 0 -t 2.9 -i "$FS/264031.mp3" -filter_complex \
  "[0:a]aresample=48000,highpass=f=60[a];[1:a]aresample=48000,lowpass=f=900,volume=1.4[b];[a][b]amix=inputs=2:normalize=0,afade=t=out:st=2.2:d=0.7,$LOUD" \
  "${ENC[@]}" "$OUT/blast.ogg"

# A heal: a real wind chime struck once, a little brighter.
f -ss 0 -t 1.3 -i "$FS/169855.mp3" -af "asetrate=44100*1.2,aresample=48000,afade=t=out:st=0.8:d=0.35,$LOUD" "${ENC[@]}" "$OUT/heal.ogg"

# Back on one's feet (a revive, a fragment): a deep whoosh played backwards so it rises, the chime on top at its peak.
f -ss 0.27 -t 1.3 -i "$FS/351256.mp3" -ss 0 -t 1.0 -i "$FS/169855.mp3" -filter_complex \
  "[0:a]aresample=48000,areverse,afade=t=in:d=0.3[a];[1:a]asetrate=44100*1.5,aresample=48000,adelay=1050|1050,volume=0.7[b];[a][b]amix=inputs=2:normalize=0,afade=t=out:st=1.6:d=0.4,$LOUD" \
  "${ENC[@]}" "$OUT/rise-up.ogg"

# A click (an ability, a wire, a capsule): a real button click.
f -i "$FS/253168.mp3" -af "aresample=48000,$LOUD" "${ENC[@]}" "$OUT/click.ogg"

# A console panel done: a relay clacks, a button ticks just after, higher.
f -i "$FS/384698.mp3" -i "$FS/253168.mp3" -filter_complex \
  "[0:a]aresample=48000[a];[1:a]asetrate=44100*1.5,aresample=48000,adelay=90|90,volume=0.7[b];[a][b]amix=inputs=2:normalize=0,$LOUD" \
  "${ENC[@]}" "$OUT/console.ogg"

# A stun (the Bulwark's charge, the trap): a real stun baton's electric crackle.
f -ss 0 -t 1.0 -i "$FS/669051.mp3" -af "aresample=48000,afade=t=out:st=0.8:d=0.2,$LOUD" "${ENC[@]}" "$OUT/stun.ogg"

# Something rising out of the floor (a turret, the mimic's entrance, an aid online): a hydraulic hoist, heavier.
f -ss 2.0 -t 2.2 -i "$FS/403075.mp3" -af "asetrate=44100*0.85,aresample=48000,afade=t=in:d=0.1,afade=t=out:st=2.1:d=0.5,$LOUD" "${ENC[@]}" "$OUT/rise.ogg"

# The airlock's door and the capsules' doors: designed since 24 Nov by build-mimic-sounds.py (airlock_D: the relay and
# the hoist with a hiss and a clunk; capsule_A: the asset pack's creaking hinge replaced).

# The ship's hum, looped: a low ship drone, its end crossfaded into its start so the loop has no seam.
# (Two reads of the file: the 2 s after the loop's end fade into its start; split in one graph, it stalled.)
f -ss 22 -t 2 -i "$FS/130883.mp3" -ss 2 -t 20 -i "$FS/130883.mp3" -filter_complex \
  "[0:a]aresample=48000[tail];[1:a]aresample=48000[head];[tail][head]acrossfade=d=2:c1=tri:c2=tri,loudnorm=I=-24:TP=-3" \
  "${ENC[@]}" "$OUT/ship-hum.ogg"

# The bridge's force field over the reactor, looped (founder, 23 Nov: "un champ de force animé et électrique"): the ship
# drone sped up x1.5 into a tighter electric hum, its seam crossfaded as above, and the stun baton's real crackles
# dropped in four times at three pitches, clear of the loop's ends. 4 s.
f -ss 10 -t 1.5 -i "$FS/130883.mp3" -ss 4 -t 6 -i "$FS/130883.mp3" -ss 0 -t 0.29 -i "$FS/669051.mp3" -ss 1.93 -t 0.26 -i "$FS/669051.mp3" -filter_complex \
  "[0:a]aresample=48000[tail];[1:a]aresample=48000[head];[tail][head]acrossfade=d=1.5:c1=tri:c2=tri,asetrate=48000*1.5,aresample=48000,highpass=f=90[hum];[2:a]aresample=48000,asplit=3[c1][c2][c3];[c1]adelay=delays=300:all=1,volume=0.9[d1];[c2]asetrate=48000*1.2,aresample=48000,adelay=delays=1700:all=1,volume=0.7[d2];[c3]asetrate=48000*0.85,aresample=48000,adelay=delays=3000:all=1,volume=0.8[d3];[3:a]aresample=48000,adelay=delays=2350:all=1,volume=0.7[d4];[hum][d1][d2][d3][d4]amix=inputs=5:duration=first:normalize=0" \
  "${ENC[@]}" "$OUT/field.ogg"

# Music, stereo, levelled together (the game plays them at 0.35 and loops them, src/client/sounds.ts). The hunt's and
# the final's chosen by the founder on 24 Nov; the hunt's is CC-BY 3.0, credited in NOTICE.md. Each is cut a moment
# after its last note (measured second by second, the last above -60 dB) and faded over its last half second, so its
# loop starts again at once (founder, 24 Nov: "un moment de silence à la fin").
# -vn: sound only. An MP3's cover picture otherwise became a Theora video stream in the Ogg, and the Explorer played
# nothing of that file (music-hunt.ogg, from Tactical Pursuit's cover: no music in the hunt, founder 24 Nov).
M=(-vn -ac 2 -ar 44100 -c:a libvorbis -q:a 3)
MLOUD="loudnorm=I=-18:TP=-1.5:LRA=11"
music() { # <source> <end seconds> <out name>
  f -i "$MU/$1" -af "$MLOUD,atrim=end=$2,afade=t=out:st=$(echo "$2 - 0.5" | bc):d=0.5" "${M[@]}" "$OUT/$3.ogg"
}
music inevitable.mp3 192 music-lobby
music tactical-pursuit.mp3 127 music-hunt
music curse-of-the-moon.wav 213.5 music-final
music endgame.wav 90.5 music-last-hero
# The end of a match, won or lost, one music (founder, 24 Nov, the listening page's fifth round: "2A pour victoire et
# défaite"): Vitalezzz's "Claimed by the Void", its first 28 s, faded out over the last 4 (the end lasts 25 s).
f -t 28 -i "$MU/claimed-by-the-void.mp3" -af "afade=t=out:st=24:d=4,$MLOUD" "${M[@]}" "$OUT/music-end.ogg"
# A hero dies: the first 1.5 s of the old defeat theme (played cut short by the game).
f -t 14 -i "$MU/defeat.wav" -af "afade=t=out:st=11:d=3,$MLOUD" "${M[@]}" "$OUT/lose.ogg"
echo "sounds written to $OUT"
