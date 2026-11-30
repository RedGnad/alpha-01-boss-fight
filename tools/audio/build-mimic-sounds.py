"""Designs the combat sounds in the mimic's identity (founder, 24 Nov 2026: an alien of "l'altérité", its body metal,
machine or ethereal, its core abstract energy, the ship inert metal; nothing wet, no voice; its "bite" is a concept, it
has no mouth). Each sound is layered from CC0 recordings of metal, electricity, glass and machinery
(tools/audio/src/design, fetched by fetch-design-sources.py) and synthesised tones, two versions (A, B) per sound, for
the founder to choose by ear. Every layer is trimmed, pitched, reversed or frequency-shifted (the shift makes a metal
ring inharmonic, "alien"), delayed and mixed; the mix is filtered, faded at both ends (nothing starts or stops dry)
and peak-normalised. Writes <out>/<sound>_<A|B>.ogg (the game's format) and .mp3 (for the listening page).
Run from the scene root:
  python3 -I tools/audio/build-mimic-sounds.py <out dir> [sound ...]
  python3 -I tools/audio/build-mimic-sounds.py <work dir> --install [name ...]    (the founder's picks into
                                          assets/sounds/game: all of them, or the named files only)
"""
import os, re, subprocess, sys

SRC = 'tools/audio/src/design'
OUT = sys.argv[1]
ONLY = set(arg for arg in sys.argv[2:] if not arg.startswith('--'))
RATE = 48000


def layer(src, start=0.0, dur=None, pitch=1.0, rev=False, fx='', gain=1.0, delay=0.0, trim=True):
    return {'src': src, 'start': start, 'dur': dur, 'pitch': pitch, 'rev': rev, 'fx': fx, 'gain': gain, 'delay': delay, 'trim': trim}


def synth(expr, dur, fx='', gain=1.0, delay=0.0):
    return {'synth': expr, 'dur': dur, 'fx': fx, 'gain': gain, 'delay': delay}


def chirp(f0, f1, dur):
    """A sine sweeping from f0 to f1 Hz over dur seconds."""
    return f'sin(2*PI*({f0}*t+({f1}-{f0})/(2*{dur})*t*t))'


SUB = lambda dur, f0=70, f1=32, k=4.5: f'{chirp(f0, f1, dur)}*exp(-{k}*t)'

DESIGNS = {
    # 1. The core charges before every attack (0.8 s, the slam's wind-up; the game fades it out on shorter ones).
    'windup_A': (0.85, [
        layer('333064', start=8.0, dur=1.2, rev=True, pitch=1.3, fx='highpass=f=200', gain=1.2),
        synth(f'0.35*{chirp(160, 820, 0.85)}*(t/0.85)', 0.85, fx='afreqshift=shift=37'),
        layer('341666', dur=0.35, gain=0.35, delay=0.55, fx='highpass=f=1500'),
    ]),
    'windup_B': (0.85, [
        layer('271370', dur=1.0, rev=True, pitch=1.5, fx='afreqshift=shift=-90', gain=1.1),
        synth(f'0.4*{chirp(90, 600, 0.85)}*(t/0.85)*(0.6+0.4*sin(2*PI*(6*t+18*t*t)))', 0.85),
        layer('136542', dur=0.25, gain=0.4, delay=0.6, pitch=1.4),
    ]),
    # 2. Slam: a deep blow, the deck's metal, then the mimic's body ringing like a foreign bell.
    'slam_A': (1.6, [
        synth(SUB(0.7), 0.7, gain=1.0),
        layer('209772', pitch=0.7, gain=1.0),
        layer('215571', start=2.0, dur=1.4, pitch=0.8, fx='afreqshift=shift=-55,lowpass=f=3000', gain=0.7, delay=0.05),
    ]),
    'slam_B': (1.6, [
        synth(SUB(0.6, 80, 30, 5), 0.6),
        layer('530486', pitch=0.75, gain=1.0),
        layer('167917', pitch=0.6, dur=1.2, gain=0.6, delay=0.03),
        layer('421829', dur=1.5, pitch=0.7, fx='afreqshift=shift=73,highpass=f=300', gain=0.45, delay=0.08),
    ]),
    # 3. Spin: a metal whistle sweeping round, the Doppler of a blade going by.
    'spin_A': (0.9, [
        layer('60013', pitch=0.7, gain=1.0),
        layer('94562', start=1.0, dur=0.9, pitch=1.2, fx='flanger=delay=4:depth=6:speed=3,vibrato=f=5:d=0.4', gain=0.8),
    ]),
    'spin_B': (0.9, [
        layer('95275', dur=0.9, pitch=1.4, fx='flanger=delay=2:depth=8:speed=5,apulsator=hz=6', gain=0.9),
        layer('60013', pitch=0.85, gain=0.8, delay=0.1),
    ]),
    # 4. Dash: a streak of energy, a tone that flies off and bends.
    'dash_A': (0.8, [
        synth(f'0.45*{chirp(1400, 180, 0.8)}*sin(PI*t/0.8)', 0.8, fx='flanger=delay=3:depth=5:speed=1'),
        layer('60013', pitch=1.1, gain=0.9, delay=0.15),
    ]),
    'dash_B': (0.8, [
        layer('264592', pitch=1.7, gain=0.8, fx='highpass=f=400'),
        layer('341666', rev=True, dur=0.6, gain=0.45, pitch=1.2),
        layer('60013', pitch=0.95, gain=0.9, delay=0.2),
    ]),
    # 5. A tentacle strikes a hero: a dry metal hit and a discharge.
    'contact_A': (0.45, [
        layer('136542', dur=0.4, gain=0.9),
        layer('530486', dur=0.4, pitch=1.3, gain=0.9),
    ]),
    'contact_B': (0.45, [
        layer('209771', dur=0.35, pitch=1.3, gain=1.0),
        layer('160421', dur=0.3, gain=0.5, fx='highpass=f=800'),
    ]),
    # 6. Presence: the core pulsing, low and tonal, with small metal ticks; looped close to the mimic.
    'presence_A': (4.0, [
        layer('76888', start=1.0, dur=4.0, pitch=0.5, fx='tremolo=f=1.6:d=0.7,afreqshift=shift=-21', gain=1.2),
        layer('729437', dur=1.2, pitch=0.8, gain=0.25, delay=0.6, fx='highpass=f=600'),
        layer('729437', dur=1.2, pitch=0.75, gain=0.2, delay=2.6, fx='highpass=f=600'),
    ]),
    'presence_B': (4.0, [
        synth('0.35*sin(2*PI*55*t)+0.3*sin(2*PI*57.5*t)+0.12*sin(2*PI*110*t)', 4.0, fx='apulsator=hz=0.8'),
        layer('215571', start=3.0, dur=4.0, pitch=0.5, fx='lowpass=f=900', gain=0.6),
    ]),
    # 7. The baton hits the mimic: a blow on a dense, foreign matter that rings.
    'hit_melee_A': (0.7, [
        layer('530486', dur=0.5, gain=1.0),
        layer('271370', dur=0.7, pitch=1.2, fx='afreqshift=shift=41', gain=0.6),
        layer('136542', dur=0.15, gain=0.25, pitch=1.5),
    ]),
    'hit_melee_B': (0.7, [
        layer('209771', dur=0.5, pitch=0.85, gain=1.0),
        layer('95275', dur=0.7, pitch=0.9, fx='afreqshift=shift=-63', gain=0.5),
    ]),
    # 8. A round hits the mimic: a dry ping, sparks of energy scattering.
    'hit_shot_A': (0.45, [
        layer('95275', dur=0.35, pitch=1.8, gain=0.8),
        layer('341666', dur=0.3, gain=0.5, fx='highpass=f=1200'),
    ]),
    'hit_shot_B': (0.45, [
        layer('221528', dur=0.15, pitch=1.3, gain=0.7),
        layer('136542', dur=0.3, pitch=1.6, gain=0.6),
    ]),
    # 10. A small mimic's "bite" (a concept, it has no mouth): two metal parts snapping, a small discharge.
    'bite_A': (0.35, [
        layer('264592', dur=0.15, pitch=2.0, gain=0.8),
        layer('209771', dur=0.25, pitch=1.6, gain=0.8, delay=0.04),
        layer('136542', dur=0.2, pitch=1.8, gain=0.35, delay=0.06),
    ]),
    'bite_B': (0.35, [
        layer('167917', dur=0.15, pitch=1.8, gain=1.0),
        layer('160421', dur=0.25, pitch=1.4, gain=0.4, fx='highpass=f=1000'),
    ]),
    # 11. A small mimic dies: a crystal or metal shattering, then its energy dying out.
    'death_A': (0.9, [
        layer('221528', dur=0.8, gain=0.9),
        layer('160421', start=0.5, dur=0.9, gain=0.9, fx='lowpass=f=2500'),
        layer('271370', dur=0.6, pitch=1.9, gain=0.5, fx='afreqshift=shift=55'),
    ]),
    'death_B': (0.9, [
        layer('244238', dur=0.8, pitch=0.8, gain=0.9),
        synth(f'0.3*{chirp(900, 120, 0.7)}*exp(-3*t)', 0.7, delay=0.1),
    ]),
    # 12. A hero is hit: a dull blow on a space suit.
    'hurt_A': (0.4, [
        synth('(0.7*sin(2*PI*(120*t-100*t*t))+0.3*(2*random(0)-1))*exp(-14*t)', 0.3, fx='lowpass=f=1800'),
        layer('353197', dur=0.3, gain=0.35, fx='lowpass=f=4000'),
    ]),
    'hurt_B': (0.4, [
        layer('530486', dur=0.35, gain=0.9, fx='lowpass=f=1500'),
        synth('0.6*sin(2*PI*(90*t-60*t*t))*exp(-12*t)', 0.3),
    ]),
    # 13. The possession: the mimic takes a host; a swell drawn in, a strike, a long foreign ring.
    'possession_A': (3.2, [
        layer('215571', start=4.0, dur=1.6, rev=True, pitch=0.9, gain=1.0),
        layer('271370', dur=2.0, pitch=0.6, fx='afreqshift=shift=-37', gain=0.9, delay=1.5),
        synth(SUB(0.8, 60, 28, 3), 0.8, delay=1.5),
        layer('160421', dur=1.2, gain=0.3, delay=0.5, fx='highpass=f=1500'),
    ]),
    'possession_B': (3.2, [
        synth(f'0.35*{chirp(80, 700, 1.5)}*(t/1.5)', 1.5, fx='afreqshift=shift=23'),
        layer('333064', start=3.0, dur=2.2, pitch=0.7, fx='afreqshift=shift=-48', gain=1.0, delay=1.45),
        layer('209772', pitch=0.6, gain=0.8, delay=1.45),
    ]),
}


def run(cmd):
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise SystemExit(f'ffmpeg failed: {" ".join(cmd)}\n{result.stderr[-1500:]}')
    return result.stderr


def build(name, total, layers):
    inputs, chains = [], []
    for i, l in enumerate(layers):
        if 'synth' in l:
            inputs += ['-f', 'lavfi', '-i', f"aevalsrc='{l['synth']}':s={RATE}:d={l['dur']}"]
            chain = f'[{i}:a]aformat=channel_layouts=mono'
        else:
            path = l['src'] if '/' in l['src'] else f"{SRC}/{l['src']}.mp3" if os.path.exists(f"{SRC}/{l['src']}.mp3") else f"{SRC}/{l['src']}.wav"
            inputs += ['-i', path]
            chain = f'[{i}:a]aresample={RATE},aformat=channel_layouts=mono'
            if l['trim']:
                chain += ',silenceremove=start_periods=1:start_threshold=-50dB'
            chain += f",atrim=start={l['start']}" + (f":duration={l['dur'] / max(l['pitch'], 1e-6) * (1 if not l['rev'] else 1)}" if l['dur'] else '') + ',asetpts=PTS-STARTPTS'
            if l['rev']:
                chain += ',areverse'
            if l['pitch'] != 1.0:
                chain += f",asetrate={RATE}*{l['pitch']},aresample={RATE}"
        if l['fx']:
            chain += ',' + l['fx']
        chain += f",volume={l['gain']},asetpts=N/SR/TB"
        if l['delay'] > 0:
            chain += f",adelay=delays={int(l['delay'] * 1000)}:all=1"
        # Every layer runs the whole length (amix silenced the others when its shortest input ended), cut by samples:
        # cut by time after a pitch change and a delay, atrim dropped the delay.
        chain += f',apad=whole_dur={total},asetpts=N/SR/TB,atrim=end_sample={int(total * RATE)}'
        chains.append(chain + f'[l{i}]')
    mix = ''.join(f'[l{i}]' for i in range(len(layers)))
    fade_out = min(0.25, total * 0.35)
    graph = ';'.join(chains) + f';{mix}amix=inputs={len(layers)}:normalize=0:duration=longest,highpass=f=28,' \
        f'asetpts=N/SR/TB,atrim=end_sample={int(total * RATE)},afade=t=in:d=0.004,afade=t=out:st={total - fade_out:.3f}:d={fade_out:.3f}[mix]'
    raw = f'{OUT}/{name}.wav'
    # The mix is written 12 dB down in 24-bit integers, so layers adding up above full scale do not clip (a float mix
    # crashed the MP3 encoder now and then), then normalised.
    run(['ffmpeg', '-hide_banner', '-y', *inputs, '-filter_complex', graph.replace('[mix]', ',volume=0.25[mix]'), '-map', '[mix]', '-ar', str(RATE), '-ac', '1', '-c:a', 'pcm_s24le', raw])
    stats = run(['ffmpeg', '-hide_banner', '-i', raw, '-af', 'astats=measure_overall=Peak_level:measure_perchannel=none', '-f', 'null', '-'])
    peak = float(re.findall(r'Peak level dB: (-?[\d.]+)', stats)[-1])
    gain = -1.5 - peak
    for ext, codec in (('ogg', ['-c:a', 'libvorbis', '-q:a', '5']), ('mp3', ['-c:a', 'libmp3lame', '-q:a', '3'])):
        run(['ffmpeg', '-hide_banner', '-y', '-i', raw, '-af', f'volume={gain:.2f}dB', '-ac', '1', '-ar', str(RATE), *codec, f'{OUT}/{name}.{ext}'])
    os.remove(raw)
    print(f'{name}: {total} s, peak {peak:.1f} dB, gain {gain:+.1f} dB')


# Third round (founder, 24 Nov: "le tir du Medic est insupportable... trouver mieux pour le pistolet"; "le son qu'on a
# quand une attaque touche c'est nul"): three new versions of each, for the listening page.
DESIGNS.update({
    'pistol_A': (0.35, [
        synth(f'0.8*{chirp(900, 260, 0.14)}*exp(-22*t)', 0.2),
        synth('0.5*(2*random(0)-1)*exp(-90*t)', 0.06, fx='highpass=f=1800'),
    ]),
    'pistol_B': (0.35, [
        synth(f'0.9*{chirp(320, 90, 0.16)}*exp(-18*t)', 0.22),
        synth('0.45*(2*random(0)-1)*exp(-70*t)', 0.08, fx='bandpass=f=2200:w=1200'),
        layer('271370', dur=0.3, pitch=2.2, gain=0.25, fx='afreqshift=shift=60'),
    ]),
    'pistol_C': (0.35, [
        layer('shot', pitch=1.35, gain=1.0, fx='lowpass=f=6000', trim=False),
        synth(f'0.35*{chirp(700, 300, 0.1)}*exp(-30*t)', 0.12),
    ]),
    'struck_A': (0.6, [
        layer('209772', dur=0.4, gain=1.0),
        synth(SUB(0.3, 110, 45, 9), 0.3, gain=0.9),
    ]),
    'struck_B': (0.6, [
        layer('333064', start=10.0, dur=0.18, rev=True, pitch=1.6, gain=0.7),
        layer('530486', dur=0.45, gain=1.0, delay=0.12, fx='afreqshift=shift=37'),
    ]),
    'struck_C': (0.6, [
        synth(SUB(0.25, 95, 50, 11), 0.25, gain=1.0),
        layer('167917', dur=0.25, pitch=1.2, gain=0.7),
        layer('421829', dur=0.5, pitch=0.9, gain=0.35, fx='afreqshift=shift=-45,highpass=f=300', delay=0.02),
    ]),
})

# Fourth round (founder, 24 Nov): the wind-up B without its tremolo, which accelerated into a growl ("je l'entends
# toujours faire un bruit de zombie de temps en temps"); the Bulwark's baton swing (the attacks sound, not their
# landing: "ce sont les attaques qui font du bruit, pas leur landing"); the Shooter's gun, "censé être un fusil laser"
# (Rob a Base's round was "un tir de pistolet jouet"), three versions.
DESIGNS.update({
    'windup_C': (0.85, [
        layer('271370', dur=1.0, rev=True, pitch=1.5, fx='afreqshift=shift=-90', gain=1.1),
        synth(f'0.4*{chirp(90, 600, 0.85)}*(t/0.85)', 0.85),
        layer('136542', dur=0.25, gain=0.4, delay=0.6, pitch=1.4),
    ]),
    'baton_A': (0.4, [
        layer('60013', pitch=1.25, gain=1.0),
        layer('136542', dur=0.2, pitch=0.9, gain=0.3, fx='lowpass=f=3000', delay=0.05),
    ]),
    'rifle_A': (0.5, [
        synth(f'0.7*{chirp(2400, 380, 0.18)}*exp(-14*t)', 0.3),
        synth(f'0.6*{chirp(160, 55, 0.2)}*exp(-12*t)', 0.25),
        synth('0.4*(2*random(0)-1)*exp(-60*t)', 0.08, fx='highpass=f=2500'),
    ]),
    'rifle_B': (0.5, [
        synth(f'0.6*{chirp(1800, 300, 0.22)}*exp(-11*t)', 0.32, fx='flanger=delay=2:depth=4:speed=8'),
        synth(f'0.7*{chirp(120, 45, 0.25)}*exp(-10*t)', 0.3),
        layer('136542', dur=0.15, pitch=1.6, gain=0.35),
    ]),
    'rifle_C': (0.5, [
        synth(f'0.55*{chirp(3000, 600, 0.12)}*exp(-20*t)+0.35*{chirp(1500, 300, 0.12)}*exp(-20*t)', 0.2),
        synth(f'0.8*{chirp(200, 60, 0.18)}*exp(-14*t)', 0.22),
        layer('95275', dur=0.35, pitch=2.0, gain=0.25, fx='afreqshift=shift=80'),
    ]),
})

# Fifth round (founder, 24 Nov: "j'entends toujours le mimic faire des bruits de zombie, quand il met un hunted"):
# measured, the wind-up's sine rose through the voice's range (119 to 291 Hz, pitched in every frame) like a moan, and
# the hero's hurt fell from 119 to 89 Hz like a grunt. Nothing pitched under 400 Hz any more: the core charges as a
# capacitor's whine above the voice, the hurt is an unpitched thump on the suit with a metal knock.
DESIGNS.update({
    'windup_D': (0.85, [
        layer('271370', dur=1.0, rev=True, pitch=1.5, fx='afreqshift=shift=-90,highpass=f=900', gain=1.0),
        synth(f'0.3*{chirp(700, 2600, 0.85)}*(t/0.85)', 0.85),
        layer('136542', dur=0.25, gain=0.4, delay=0.6, pitch=1.4, fx='highpass=f=600'),
    ]),
    'hurt_C': (0.4, [
        synth('0.9*(2*random(0)-1)*exp(-28*t)', 0.3, fx='lowpass=f=380'),
        layer('530486', dur=0.3, gain=0.5, fx='highpass=f=700,lowpass=f=4000'),
    ]),
})

# Sixth round (founder, 24 Nov: "le bruit de la porte du sas est un bruit de porte qui grince, ça n'a rien à voir avec
# un sas tech"): the airlock's door, 1.5 s for its 1.3 s slide: a pneumatic release (a hiss of air, noise high-passed,
# falling fast), the servomotor driving the leaf, a deep metal clunk at the end of its travel and the seal's short
# hiss. Nothing pitched in the voice's range (the servo high-passed).
DESIGNS.update({
    # B (his answer to A: "tu as enlevé les sfx qui étaient bien et laissé le grincement de porte"; measured: the old
    # door's relay has no pitch, its hoist 89% at 80 Hz, the creak; A's servo whined at 430 to 890 Hz): the old relay
    # and hoist, the hoist high-passed above its 80 Hz groan, with A's hiss and clunk; no servo.
    'airlock_B': (1.5, [
        layer('tools/audio/src/384698.mp3', dur=1.2, gain=0.8, trim=False),
        layer('tools/audio/src/403075.mp3', start=2.0, dur=1.3, pitch=1.35, gain=0.9, fx='highpass=f=320,afade=t=in:d=0.05', delay=0.08, trim=False),
        synth('0.5*(2*random(0)-1)*exp(-7*t)', 0.4, fx='highpass=f=1800,lowpass=f=9000'),
        layer('530486', dur=0.45, pitch=0.7, gain=0.8, fx='lowpass=f=3500', delay=1.18),
    ]),
    # C: no hoist and no servo: the old relay, then the pneumatic hiss, the clunk and the seal's hiss. The founder kept
    # what it added and wanted back what it took ("tu as ajouté un son qui est bien on le garde, mais tu as enlevé un
    # son qui était bien aussi"): the creak he heard all along was the capsules' doors (below), not this one.
    'airlock_C': (1.5, [
        layer('tools/audio/src/384698.mp3', dur=1.2, gain=0.9, trim=False),
        synth('0.6*(2*random(0)-1)*exp(-5*t)', 0.6, fx='highpass=f=1500,lowpass=f=8000', delay=0.05),
        layer('530486', dur=0.45, pitch=0.7, gain=0.85, fx='lowpass=f=3500', delay=1.18),
        synth('0.45*(2*random(0)-1)*exp(-14*t)', 0.25, fx='highpass=f=2500', delay=1.22),
    ]),
    # D, installed: the old door whole (the relay, and the hoist as build-sounds.sh made it: 1.4 s of it raised by 1.35,
    # in at 80 ms, faded from 0.85 s) with C's hiss, clunk and seal.
    'airlock_D': (1.5, [
        layer('tools/audio/src/384698.mp3', dur=1.2, gain=0.8, trim=False),
        layer('tools/audio/src/403075.mp3', start=2.0, dur=1.89, pitch=1.35, gain=0.9, fx='afade=t=in:d=0.05,afade=t=out:st=0.77:d=0.3', delay=0.08, trim=False),
        synth('0.6*(2*random(0)-1)*exp(-5*t)', 0.6, fx='highpass=f=1500,lowpass=f=8000', delay=0.05),
        layer('530486', dur=0.45, pitch=0.7, gain=0.85, fx='lowpass=f=3500', delay=1.18),
        synth('0.45*(2*random(0)-1)*exp(-14*t)', 0.25, fx='highpass=f=2500', delay=1.22),
    ]),
    # The class capsules' doors (founder, 24 Nov: "à chaque ouverture et fermeture des portes d'une capsule on a toujours
    # un bruitage qui ressemble à une porte qui grince"): the asset pack's sound is a hinge's creak (spectrogram: a
    # band near 2.4 kHz in slowing stick-slip pulses). Its replacement, for the doors' 1 s (their 2 s clips at speed 2):
    # a pneumatic hiss, the leaves' soft slide (band-passed noise, no tone) and a lighter clunk as they meet.
    'capsule_A': (1.05, [
        synth('0.55*(2*random(0)-1)*exp(-6*t)', 0.5, fx='highpass=f=1600,lowpass=f=9000'),
        synth('0.45*(2*random(0)-1)*sin(PI*t/0.75)', 0.75, fx='bandpass=f=700:width_type=o:w=1.5', delay=0.08),
        layer('530486', dur=0.4, pitch=0.85, gain=0.7, fx='lowpass=f=3000', delay=0.78),
    ]),
    'airlock_A': (1.5, [
        synth('0.7*(2*random(0)-1)*exp(-7*t)', 0.45, fx='highpass=f=1800,lowpass=f=9000'),
        layer('264592', dur=1.3, pitch=0.85, gain=0.75, fx='highpass=f=350', delay=0.06),
        layer('530486', dur=0.45, pitch=0.7, gain=0.9, fx='lowpass=f=3500', delay=1.18),
        synth('0.5*(2*random(0)-1)*exp(-14*t)', 0.25, fx='highpass=f=2500', delay=1.22),
    ]),
})

# Sixth round (founder, 26 Nov: "le sfx du tir est vraiment nul"). Its spectrogram showed why: the rifle B was two sine
# sweeps, one clean falling line with no crack and no grain, an arcade "pew" five times a second. The rifle is now
# layered from real recordings (the audio-video skill: a real recording beats anything made from tones): a gunshot's
# crack and body, raised and cut short (a dry, tight round), a struck spring reverb for the energy weapon's metallic
# sweep (a spring disperses, its highs arrive first), an electric zap, and a short sub thump under them. Three
# weights: D between the two, E the spring first (a blaster), F the gunshot first (a heavy rifle).
# The baton's landing (his "oui" the same day to "l'impact de la matraque reste muet... c'est le plus gros manque
# restant pour le bulwark"): a short blow on a dense matter that rings (round 1's hit_melee, never installed, cut to
# the baton's rate), with the baton's own discharge.
# A layer's `dur` is cut before the pitch change, which shortens it again: a layer lasts dur / pitch^2, hence LASTS().
LASTS = lambda seconds, pitch: seconds * pitch * pitch
# The spring's main hit comes 55 ms into its recording, after two faint ones.
SPRING_AT = 0.055
DESIGNS.update({
    'rifle_D': (0.42, [
        layer('166191', dur=LASTS(0.34, 1.25), pitch=1.25, gain=0.9, fx='highpass=f=110,afade=t=out:st=0.06:d=0.28'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.34, 1.5), pitch=1.5, gain=0.8, fx='highpass=f=500,afade=t=out:st=0.12:d=0.22'),
        layer('136542', dur=LASTS(0.1, 1.4), pitch=1.4, gain=0.3, fx='highpass=f=1500'),
        synth(SUB(0.16, 120, 55, 16), 0.16, gain=0.5),
    ]),
    'rifle_E': (0.42, [
        layer('166191', dur=LASTS(0.2, 1.5), pitch=1.5, gain=0.55, fx='highpass=f=150,afade=t=out:st=0.04:d=0.16'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.38, 1.3), pitch=1.3, gain=1.0, fx='highpass=f=400,afade=t=out:st=0.14:d=0.24'),
        layer('136542', dur=LASTS(0.12, 1.6), pitch=1.6, gain=0.35, fx='highpass=f=1500'),
        synth(SUB(0.14, 130, 60, 18), 0.14, gain=0.4),
    ]),
    'rifle_F': (0.46, [
        layer('166191', dur=LASTS(0.42, 1.05), pitch=1.05, gain=1.0, fx='highpass=f=80,afade=t=out:st=0.1:d=0.32'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.3, 1.2), pitch=1.2, gain=0.5, fx='highpass=f=600,afade=t=out:st=0.1:d=0.2'),
        synth(SUB(0.2, 110, 45, 12), 0.2, gain=0.7),
    ]),
    'hit_melee_C': (0.45, [
        layer('530486', dur=0.3, gain=1.0, fx='afade=t=out:st=0.1:d=0.2'),
        layer('271370', dur=LASTS(0.45, 1.2), pitch=1.2, fx='afreqshift=shift=41', gain=0.4),
        layer('136542', dur=LASTS(0.14, 1.3), gain=0.4, pitch=1.3, fx='highpass=f=1200'),
        synth(SUB(0.14, 110, 50, 16), 0.14, gain=0.6),
    ]),
})

# The summon (founder, 26 Nov: "quand le mimic invoque les petits mimics ça fait le même SFX que l'alarme de la purge,
# c'est dommage": it played the base's siren). Its own sound, in the mimic's matter: a bowed cymbal played backward
# and shifted off its harmonics swells for 0.7 s (nothing pitched under 400 Hz, as for the wind-up), then three small
# metal rings snap out one after the other, the small ones leaving the body, over a short sub drop.
DESIGNS.update({
    'summon_A': (1.35, [
        layer('333064', start=6.0, dur=0.8, rev=True, fx='afreqshift=shift=-70,highpass=f=400', gain=1.0),
        layer('95275', dur=LASTS(0.16, 1.7), pitch=1.7, gain=0.9, delay=0.72),
        layer('95275', start=0.3, dur=LASTS(0.16, 2.0), pitch=2.0, gain=0.6, delay=0.88),
        layer('95275', start=0.6, dur=LASTS(0.16, 1.5), pitch=1.5, gain=0.6, delay=1.04),
        synth(SUB(0.3, 90, 38, 9), 0.3, gain=0.3, delay=0.7),
    ]),
})

# The purge's blast (founder, 27 Nov: the explosion "ne fait pas très energy blast"; it was two recorded
# explosions, blast.ogg): a discharge, not a detonation. A real electric shock cracks at once over a zap pitched
# down, a far explosion's low end and a sub drop give it weight, a spring's sweep and a whoosh leave with the
# wave, and electricity crackles out over a bowl's ring shifted off its notes. Each layer fades out: cut at its end,
# the first build's highs stopped dead 1.6 s in (seen on its spectrogram).
DESIGNS.update({
    'purge_A': (2.6, [
        layer('160421', dur=1.6, gain=1.0, fx='highpass=f=500,afade=t=out:st=0.7:d=0.9'),
        layer('136542', pitch=0.55, gain=0.9),
        layer('tools/audio/src/264031.mp3', dur=2.4, fx='lowpass=f=420', gain=1.1),
        synth(SUB(0.9, 85, 30, 3.5), 0.9, gain=0.9),
        layer('160902', pitch=0.5, dur=LASTS(1.6, 0.5), gain=0.4, delay=0.04, fx='highpass=f=180,afade=t=out:st=0.3:d=0.7'),
        layer('60013', pitch=0.7, gain=0.6, delay=0.05),
        layer('341666', dur=1.6, gain=0.45, delay=0.35, fx='highpass=f=1800,afade=t=out:st=0.6:d=1.0'),
        layer('421829', dur=2.2, pitch=0.6, fx='afreqshift=shift=61,highpass=f=250', gain=0.35, delay=0.1),
    ]),
})

# The dropship's landing, one sound for the arrival's whole cutscene (founder, 28 Nov: the team's ship comes down on
# the Moon), on the cutscene's clock: the pads touch at TOUCHDOWN (config.ts, LANDING.seconds). Recordings only (the
# first build's rumble and turbine were made sounds, as their own pages say: thrown out): the engines are a fighter's
# afterburner at take-off for the rumble and a rocket's launch for the roar, its low band rising from the start and
# its high band late, as a thing that nears; at the touch a heavy metal door's slam, a metal thud, a far explosion's
# low end and a sub drop; then the engines cut, a fighter's start-up played backwards winds them down, and gas vents
# twice. Fetched by tools/audio/fetch-landing-sources.py; each one's licence (CC0) and how it was made read on its
# own page (docs/audio-sources.md).
TOUCHDOWN = 7.0
LAND = 'tools/audio/src/landing'
DESIGNS.update({
    'landing_A': (13.6, [
        layer(f'{LAND}/104883.mp3', start=12.0, dur=7.7, trim=False, fx="lowpass=f=260,volume=volume='0.3+0.7*min(1,t/6.2)':eval=frame,afade=t=out:st=7.25:d=0.4", gain=7.0),
        layer(f'{LAND}/182794.mp3', start=8.3, dur=7.7, trim=False, fx="lowpass=f=1100,volume=volume='0.22+0.78*min(1,t/6.6)':eval=frame,afade=t=out:st=7.25:d=0.45", gain=4.2),
        layer(f'{LAND}/182794.mp3', start=8.3, dur=7.7, trim=False, fx="highpass=f=1100,volume=volume='0.05+0.95*pow(min(1,t/6.8),2)':eval=frame,afade=t=out:st=7.22:d=0.3", gain=6.0),
        layer(f'{LAND}/406197.mp3', start=0.29, dur=2.6, trim=False, fx='afade=t=out:st=1.4:d=1.2', gain=1.1, delay=TOUCHDOWN),
        layer('tools/audio/src/264031.mp3', dur=2.2, fx='lowpass=f=180,afade=t=out:st=1.2:d=1.0', gain=1.0, delay=TOUCHDOWN),
        synth(SUB(0.9, 70, 28, 4), 0.9, gain=0.55, delay=TOUCHDOWN),
        layer(f'{LAND}/263620.mp3', start=0.37, dur=LASTS(1.0, 0.7), pitch=0.7, trim=False, fx='afade=t=out:st=0.5:d=0.5', gain=0.6, delay=TOUCHDOWN + 0.14),
        layer(f'{LAND}/322178.mp3', start=0.8, dur=LASTS(2.8, 0.9), pitch=0.9, rev=True, trim=False,
              fx='highpass=f=300,afade=t=in:d=0.15,afade=t=out:st=0.5:d=2.3', gain=0.5, delay=TOUCHDOWN + 0.3),
        layer(f'{LAND}/416080.mp3', dur=3.6, fx='highpass=f=500,afade=t=in:d=0.05,afade=t=out:st=1.6:d=2.0', gain=0.45, delay=TOUCHDOWN + 0.8),
        layer(f'{LAND}/234782.mp3', dur=1.3, fx='highpass=f=600,afade=t=out:st=0.6:d=0.7', gain=0.25, delay=10.5),
    ]),
})

# The mimic's death in the end cinematic (founder, 28 Nov: "une explosion plus dramatique avec de la lumière qui sort
# en rayons avant d'exploser"), on the cinematic's clock from END_CINEMATIC.death.raysAt (config.ts): two bowed
# cymbals swell backwards under an electric zap for each shaft of light (DEATH_RAYS, the same seconds as
# END_CINEMATIC.death.rays), each higher than the last; at DEATH_BLAST (timing.burst - raysAt) it goes: the two
# recorded explosions, the metal boom, breaking glass, a bowl's ring shifted off its notes, over a sub drop.
DEATH_RAYS = [0, 0.42, 0.78, 1.08, 1.33, 1.54, 1.72, 1.87, 2.0, 2.11, 2.2, 2.28]
DEATH_BLAST = 2.4
# The berserk's start (the same day: it must be part of the show): no voice, as the mimic has none: a low bowed
# cymbal as its roar, a short swell into it, then, as the red ring bursts 0.35 s in, the metal boom, an explosion's
# low end, a spring and electricity.
DESIGNS.update({
    'death_A': (5.0, [
        layer('333064', start=4.0, dur=2.4, rev=True, fx='highpass=f=250,afade=t=in:d=2.2:curve=qua', gain=1.1),
        layer('215571', start=2.0, dur=LASTS(2.4, 0.8), pitch=0.8, rev=True, fx='afreqshift=shift=-40,afade=t=in:d=2.3:curve=cub', gain=0.9),
        *[layer('136542', dur=0.3, pitch=0.9 + 0.06 * i, gain=0.35 + 0.03 * i, delay=t, fx='highpass=f=500') for i, t in enumerate(DEATH_RAYS)],
        layer('tools/audio/src/165911.mp3', dur=2.6, fx='highpass=f=60,afade=t=out:st=1.4:d=1.2', gain=1.2, delay=DEATH_BLAST),
        layer('tools/audio/src/264031.mp3', dur=2.4, fx='lowpass=f=300,afade=t=out:st=1.2:d=1.2', gain=1.2, delay=DEATH_BLAST),
        layer('209772', pitch=0.55, gain=1.0, delay=DEATH_BLAST),
        layer('244238', gain=0.6, delay=DEATH_BLAST + 0.03, fx='highpass=f=900'),
        layer('421829', dur=2.4, pitch=0.6, fx='afreqshift=shift=61,highpass=f=250,afade=t=out:st=0.8:d=1.6', gain=0.5, delay=DEATH_BLAST + 0.1),
        synth(SUB(1.0, 80, 28, 3.5), 1.0, gain=0.8, delay=DEATH_BLAST),
    ]),
    'berserk_A': (2.8, [
        layer('215571', start=2.0, dur=LASTS(2.4, 0.55), pitch=0.55, fx='afreqshift=shift=-30,afade=t=in:d=0.25,afade=t=out:st=1.4:d=1.0', gain=1.2),
        layer('333064', start=8.0, dur=LASTS(0.5, 0.8), pitch=0.8, rev=True, fx='highpass=f=200', gain=0.7),
        layer('209772', pitch=0.5, gain=1.1, delay=0.35),
        layer('tools/audio/src/264031.mp3', dur=2.0, fx='lowpass=f=220,afade=t=out:st=1.0:d=1.0', gain=1.0, delay=0.35),
        layer('160902', pitch=0.4, dur=LASTS(1.8, 0.4), gain=0.5, delay=0.35, fx='highpass=f=150,afade=t=out:st=0.6:d=1.2'),
        layer('341666', dur=1.6, gain=0.4, delay=0.4, fx='highpass=f=1500,afade=t=out:st=0.6:d=1.0'),
        synth(SUB(0.9, 75, 30, 3.5), 0.9, gain=0.8, delay=0.35),
    ]),
})

# Eighth round (founder, 30 Nov, his review of every sound by ear). The stun, a real stun baton's first second: "un
# peu hasardeux, on dirait un bruit organique"; three versions with nothing under 300 Hz, where the buzz growled: a
# clean electric discharge and the Parasite's body ringing short (A), a longer shock on a high metal knock (B), two
# discharges over a struck plate (C). The Parasite's entrance, the hydraulic hoist the turrets rise on: "on dirait un
# elevator mécanique... un peu off"; two versions in its own matter: the reactor's plate groaning under a low bowed
# swell, its top breaking, a boom as it stands (A); heavy steel tearing under a rising bowed shimmer, then a blow (B).
DESIGNS.update({
    'stun_A': (0.9, [
        layer('136542', gain=1.0, fx='highpass=f=300'),
        layer('271370', dur=LASTS(0.75, 1.7), pitch=1.7, gain=0.45, delay=0.03, fx='highpass=f=500,afade=t=out:st=0.25:d=0.5'),
    ]),
    'stun_B': (0.9, [
        layer('160421', dur=0.85, gain=1.0, fx='highpass=f=400,afade=t=out:st=0.55:d=0.3'),
        layer('209771', pitch=1.5, gain=0.5, fx='highpass=f=300'),
    ]),
    'stun_C': (0.9, [
        layer('341666', dur=0.9, gain=0.9, fx='highpass=f=600,afade=t=out:st=0.5:d=0.4'),
        layer('136542', pitch=0.8, gain=0.8, fx='highpass=f=300'),
        layer('370298', dur=LASTS(0.8, 1.3), pitch=1.3, gain=0.45, fx='highpass=f=400,afade=t=out:st=0.3:d=0.5'),
    ]),
    'entrance_A': (2.6, [
        layer('353197', pitch=0.5, gain=1.0, fx='lowpass=f=2500'),
        layer('215571', start=2.0, dur=LASTS(2.4, 0.6), pitch=0.6, fx='afreqshift=shift=-20,afade=t=in:d=0.8', gain=0.9),
        layer('221528', pitch=0.75, gain=0.5, delay=0.9, fx='highpass=f=400'),
        layer('209772', pitch=0.55, gain=0.9, delay=1.9),
    ]),
    'entrance_B': (2.6, [
        layer('167917', pitch=0.6, gain=1.0),
        layer('94562', dur=LASTS(2.2, 0.7), pitch=0.7, rev=True, gain=0.8, fx='highpass=f=150'),
        layer('530486', pitch=0.6, gain=0.9, delay=2.0),
    ]),
})

# Ninth round (founder, 30 Nov, of the possession's sound: "peu dramatique et assez générique", and of its scene: on
# the host's own skeleton now, possession-fx.ts). On that scene's clock, from the contact: the blow and a discharge;
# a metal knock for each bone the matter seizes, each higher than the last, from the feet at 0.2 s to the head at
# 2.26 s; a heart under it, a low thump at each beat of the scene's light, from 1.6 to 6 beats a second; a bowed
# cymbal rising from 1 s; a crackle as the clots join. It stops at the reveal (2.6 s), where the slam lands.
DESIGNS.update({
    'possession_C': (2.8, [
        layer('209772', pitch=0.7, gain=1.0),
        layer('136542', gain=0.6, fx='highpass=f=400'),
        layer('209771', dur=LASTS(0.11, 0.9), pitch=0.9, gain=0.38, delay=0.2, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 0.97), pitch=0.97, gain=0.39, delay=0.27, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.03), pitch=1.03, gain=0.41, delay=0.42, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.1), pitch=1.1, gain=0.42, delay=0.47, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.17), pitch=1.17, gain=0.44, delay=0.66, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.23), pitch=1.23, gain=0.45, delay=0.71, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.3), pitch=1.3, gain=0.46, delay=0.92, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.37), pitch=1.37, gain=0.48, delay=1.04, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.43), pitch=1.43, gain=0.49, delay=1.16, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.5), pitch=1.5, gain=0.51, delay=1.28, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.57), pitch=1.57, gain=0.52, delay=1.4, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.63), pitch=1.63, gain=0.53, delay=1.52, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.7), pitch=1.7, gain=0.55, delay=1.68, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.77), pitch=1.77, gain=0.56, delay=1.84, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.83), pitch=1.83, gain=0.57, delay=1.98, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.9), pitch=1.9, gain=0.59, delay=2.08, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 1.97), pitch=1.97, gain=0.6, delay=2.14, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 2.03), pitch=2.03, gain=0.62, delay=2.2, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        layer('209771', dur=LASTS(0.11, 2.1), pitch=2.1, gain=0.63, delay=2.26, fx='highpass=f=350,afade=t=out:st=0.04:d=0.07'),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.45, delay=0.444),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.51, delay=0.882),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.57, delay=1.212),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.64, delay=1.488),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.7, delay=1.732),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.76, delay=1.952),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.82, delay=2.154),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.89, delay=2.342),
        synth(SUB(0.14, 72, 34, 9), 0.14, gain=0.95, delay=2.518),
        layer('333064', start=8.0, dur=LASTS(1.6, 1.0), rev=True, gain=0.85, delay=1.0, fx='highpass=f=200,afade=t=in:d=1.2'),
        layer('341666', dur=0.4, gain=0.5, delay=2.22, fx='highpass=f=1200'),
    ]),
})

# The possession with the reveal's beat (founder, 30 Nov: the end must be more dramatic, the scene lasts 4.6 s now):
# the ninth round's sound, then the new boss's roar 0.35 s after the reveal, a low bowed swell under a blow.
DESIGNS['possession_D'] = (4.4, DESIGNS['possession_C'][1] + [
    layer('215571', start=2.0, dur=LASTS(1.4, 0.6), pitch=0.6, fx='afreqshift=shift=-25,afade=t=in:d=0.15,afade=t=out:st=0.6:d=0.8', gain=1.0, delay=2.9),
    layer('209772', pitch=0.5, gain=1.0, delay=2.95),
    synth(SUB(0.7, 70, 30, 4), 0.7, gain=0.8, delay=2.95),
])

# Tenth round (founder, 30 Nov, of his own picks of 28 Nov for the rifle and the pistol, Kenney's small lasers: "j'aime
# pas du tout le feeling, ça fait trop jouet"). Weight this time: every version is built on the recorded gunshot
# (166191), its crack kept, nothing synthetic above the sub. The rifle: dry (G), heavy with a low thump and a metal
# knock (H), an energy rifle that keeps the gunshot's body under a short discharge (I), muffled like a suppressed
# weapon (J). The pistol, smaller and shorter: dry (D), with a discharge (E), muffled (F).
DESIGNS.update({
    'rifle_G': (0.4, [
        layer('166191', dur=LASTS(0.36, 1.0), gain=1.0, fx='highpass=f=90,afade=t=out:st=0.08:d=0.28'),
    ]),
    'rifle_H': (0.45, [
        layer('166191', dur=LASTS(0.42, 0.85), pitch=0.85, gain=1.0, fx='highpass=f=70,afade=t=out:st=0.1:d=0.32'),
        layer('209771', dur=LASTS(0.12, 0.8), pitch=0.8, gain=0.35, fx='highpass=f=300,afade=t=out:st=0.03:d=0.09'),
        synth(SUB(0.2, 105, 42, 12), 0.2, gain=0.75),
    ]),
    'rifle_I': (0.42, [
        layer('166191', dur=LASTS(0.36, 1.1), pitch=1.1, gain=1.0, fx='highpass=f=90,afade=t=out:st=0.08:d=0.28'),
        layer('136542', dur=LASTS(0.14, 1.2), pitch=1.2, gain=0.4, fx='highpass=f=1200'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.2, 1.4), pitch=1.4, gain=0.3, fx='highpass=f=700,afade=t=out:st=0.06:d=0.14'),
        synth(SUB(0.16, 115, 50, 14), 0.16, gain=0.5),
    ]),
    'rifle_J': (0.4, [
        layer('166191', dur=LASTS(0.36, 1.15), pitch=1.15, gain=1.0, fx='highpass=f=120,lowpass=f=2600,afade=t=out:st=0.06:d=0.3'),
        synth(SUB(0.14, 120, 55, 16), 0.14, gain=0.4),
    ]),
    'pistol_D': (0.3, [
        layer('166191', dur=LASTS(0.26, 1.45), pitch=1.45, gain=1.0, fx='highpass=f=160,afade=t=out:st=0.05:d=0.2'),
    ]),
    'pistol_E': (0.3, [
        layer('166191', dur=LASTS(0.24, 1.55), pitch=1.55, gain=1.0, fx='highpass=f=180,afade=t=out:st=0.05:d=0.18'),
        layer('136542', dur=LASTS(0.1, 1.6), pitch=1.6, gain=0.4, fx='highpass=f=1800'),
    ]),
    'pistol_F': (0.3, [
        layer('166191', dur=LASTS(0.26, 1.35), pitch=1.35, gain=1.0, fx='highpass=f=180,lowpass=f=3200,afade=t=out:st=0.05:d=0.2'),
        synth(SUB(0.1, 140, 70, 20), 0.1, gain=0.3),
    ]),
})

# Eleventh round (founder, 30 Nov: the rifle is F5, rifle_D; of the pistols, "aucun ne fait fusil futuriste même si
# j'aime bien le côté choc"). The pistol in the rifle's own family, smaller: the gunshot's crack for the shock, the
# struck spring's sweep for the energy weapon, a discharge. G as the rifle, pitched up and shorter; H the spring
# first (a small blaster); I the shock first.
DESIGNS.update({
    'pistol_G': (0.32, [
        layer('166191', dur=LASTS(0.24, 1.6), pitch=1.6, gain=0.9, fx='highpass=f=150,afade=t=out:st=0.05:d=0.19'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.26, 1.9), pitch=1.9, gain=0.8, fx='highpass=f=600,afade=t=out:st=0.09:d=0.17'),
        layer('136542', dur=LASTS(0.08, 1.7), pitch=1.7, gain=0.3, fx='highpass=f=1800'),
        synth(SUB(0.1, 150, 75, 20), 0.1, gain=0.35),
    ]),
    'pistol_H': (0.32, [
        layer('166191', dur=LASTS(0.16, 1.8), pitch=1.8, gain=0.55, fx='highpass=f=200,afade=t=out:st=0.03:d=0.13'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.28, 1.7), pitch=1.7, gain=1.0, fx='highpass=f=500,afade=t=out:st=0.1:d=0.18'),
        layer('136542', dur=LASTS(0.1, 1.9), pitch=1.9, gain=0.35, fx='highpass=f=1800'),
    ]),
    'pistol_I': (0.32, [
        layer('166191', dur=LASTS(0.28, 1.45), pitch=1.45, gain=1.0, fx='highpass=f=140,afade=t=out:st=0.05:d=0.23'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.18, 2.0), pitch=2.0, gain=0.5, fx='highpass=f=700,afade=t=out:st=0.05:d=0.13'),
        synth(SUB(0.12, 140, 65, 18), 0.12, gain=0.45),
    ]),
})

# Twelfth round (founder, 30 Nov: "un autre son pour le charged shot ce serait super aussi"; the charged shot played
# the rifle's own sound, louder). One big shot after a second of charge, in the rifle's own family so it reads as
# the same weapon: A the rifle itself made deeper and longer; B a discharge, the crack then electricity running out
# of it; C a cannon, a metal boom under the crack.
DESIGNS.update({
    'charged_A': (0.8, [
        layer('166191', dur=LASTS(0.62, 0.85), pitch=0.85, gain=1.0, fx='highpass=f=70,afade=t=out:st=0.12:d=0.5'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.7, 1.05), pitch=1.05, gain=0.85, fx='highpass=f=350,afade=t=out:st=0.2:d=0.5'),
        layer('136542', dur=LASTS(0.16, 1.2), pitch=1.2, gain=0.35, fx='highpass=f=1200'),
        synth(SUB(0.4, 95, 34, 8), 0.4, gain=0.7, fx='afade=t=out:st=0.22:d=0.18'),
    ]),
    'charged_B': (0.85, [
        layer('166191', dur=LASTS(0.3, 1.1), pitch=1.1, gain=0.9, fx='highpass=f=100,afade=t=out:st=0.05:d=0.25'),
        layer('341666', dur=LASTS(0.7, 0.9), pitch=0.9, gain=0.8, fx='highpass=f=300,lowpass=f=6000,afade=t=out:st=0.15:d=0.55', delay=0.02),
        layer('160902', start=SPRING_AT, dur=LASTS(0.6, 1.3), pitch=1.3, gain=0.6, fx='highpass=f=500,afade=t=out:st=0.15:d=0.45'),
        synth(SUB(0.3, 110, 40, 10), 0.3, gain=0.6, fx='afade=t=out:st=0.15:d=0.15'),
    ]),
    'charged_C': (0.9, [
        layer('209772', dur=LASTS(0.8, 0.75), pitch=0.75, gain=1.0, fx='afade=t=out:st=0.2:d=0.6'),
        layer('166191', dur=LASTS(0.45, 0.95), pitch=0.95, gain=0.9, fx='highpass=f=90,afade=t=out:st=0.08:d=0.37'),
        layer('160902', start=SPRING_AT, dur=LASTS(0.5, 1.5), pitch=1.5, gain=0.45, fx='highpass=f=700,afade=t=out:st=0.12:d=0.38'),
        synth(SUB(0.5, 75, 28, 6), 0.5, gain=0.8, fx='afade=t=out:st=0.28:d=0.22'),
    ]),
})

# Earth's transmissions (founder, 28 Nov: the briefing's lines played the interface's click, the consoles' sound): a
# radio channel opening, from real recordings of walkie-talkies (fetch-radio-sources.py): the key's click, a short
# burst of static, then the channel's static dying away, all three held in a voice channel's band. No tone: a first
# version was the Apollo transmissions' own beep, the Quindar tone cut from a NASA recording, and in the game a bare
# tone read as a kitchen appliance (founder, the same day: "pas un bip de four de fast food").
RADIO = 'tools/audio/src/radio'
BAND = 'highpass=f=350,lowpass=f=3200'
DESIGNS.update({
    'radio_in_B': (0.95, [
        layer(f'{RADIO}/760245.mp3', dur=0.06, trim=False, fx=f'{BAND},afade=t=out:st=0.04:d=0.02', gain=0.5),
        layer(f'{RADIO}/47646.mp3', start=0.12, dur=0.2, trim=False, delay=0.04, fx=f'{BAND},afade=t=in:d=0.015,afade=t=out:st=0.12:d=0.08'),
        layer(f'{RADIO}/47648.mp3', start=0.05, dur=0.7, trim=False, delay=0.2, fx=f'{BAND},afade=t=in:d=0.05,afade=t=out:st=0.1:d=0.6', gain=1.6),
    ]),
})

# What the game uses, installed under these names by --install (founder's picks by ear, 24 Nov: rounds 2 to 4, the
# Medic's pistol A, the rifle B; the wind-up D and the hurt C replace the voice-like ones, see the fifth round).
CHOSEN = {
    'rifle_D': 'gun-shot', 'charged_A': 'charged-shot', 'windup_D': 'mimic-windup', 'slam_A': 'mimic-slam', 'spin_A': 'mimic-spin', 'dash_B': 'mimic-dash',
    'struck_A': 'mimic-contact', 'possession_D': 'possession', 'hurt_C': 'hurt', 'bite_B': 'minion-bite',
    'baton_A': 'baton-swing', 'hit_melee_C': 'baton-hit', 'summon_A': 'mimic-summon', 'airlock_D': 'door', 'capsule_A': 'capsule-door', 'purge_A': 'purge-blast', 'landing_A': 'landing', 'death_A': 'mimic-death', 'berserk_A': 'mimic-berserk',
}
# A recording used as it is, trimmed, faded and normalised: the small mimic's death.
# And the founder's picks by ear of 28 Nov on the listening page (build-listening-data.py; codes R8, F4 and P2 of
# tools/audio/candidates/listening-2026-11-28.json), sounds from Kenney's CC0 packs (fetch-kenney-packs.py): the
# radio as a line of the briefing comes, the Shooter's rifle and the Medic's pistol. They replace radio_in_B,
# rifle_D and pistol_A above, each at the length heard on the page. The rifle went back to rifle_D on 30 Nov (his pick
# F5 on the third listening page, tools/audio/candidates/listening-2026-11-30.json: the small laser was "trop jouet").
KENNEY = 'tools/audio/src/kenney'
AS_IS = {
    '55234': ('minion-death', 1.2),
    f'{KENNEY}/interface-sounds/scratch_003.ogg': ('radio-in', 0.12),
    f'{KENNEY}/sci-fi-sounds/laserSmall_001.ogg': ('medic-shot', 0.24),
}


def install(game_dir):
    for name, target in CHOSEN.items():
        if ONLY and target not in ONLY:
            continue
        build(name, *DESIGNS[name])
        os.replace(f'{OUT}/{name}.ogg', f'{game_dir}/{target}.ogg')
        print('installed', target)
    for source, (target, total) in AS_IS.items():
        if ONLY and target not in ONLY:
            continue
        build(target, total, [layer(source, dur=total)])
        os.replace(f'{OUT}/{target}.ogg', f'{game_dir}/{target}.ogg')
        print('installed', target)


os.makedirs(OUT, exist_ok=True)
if '--install' in sys.argv:
    install('assets/sounds/game')
    sys.exit(0)
for name, (total, layers) in DESIGNS.items():
    if ONLY and name.rsplit('_', 1)[0] not in ONLY and name not in ONLY:
        continue
    build(name, total, layers)
