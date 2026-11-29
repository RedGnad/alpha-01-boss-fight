"""The Earth HQ operator of the arrival's transmission (assets/images/ui/comms-hq.png; ARRIVAL in config.ts;
founder, 27 Nov: a communication from Earth's HQ "un peu dans le style metal gear solid"). Our own drawing in the
HUD's cyan, two pictures side by side, 256 px each: the operator at rest, and speaking (the mouth open, the
headset's lamp lit), which the overlay alternates while a line is typed. A head and shoulders in flat tones, a visor
across the eyes, a headset with its microphone, over a screen's scan lines.
Run from the scene root (system Python, with Pillow): python3 tools/ui/make-comms-portrait.py
"""
from PIL import Image, ImageDraw, ImageFilter

SIZE, SCALE = 256, 4
BIG = SIZE * SCALE
CYAN = (65, 228, 255)


def tone(share, alpha=255):
    return (int(CYAN[0] * share), int(CYAN[1] * share), int(CYAN[2] * share), alpha)


def portrait(speaking):
    image = Image.new('RGBA', (BIG, BIG), (4, 12, 20, 255))
    draw = ImageDraw.Draw(image)
    s = BIG / 256
    # The screen behind: a soft glow and a grid.
    glow = Image.new('RGBA', (BIG, BIG), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([28 * s, 10 * s, 228 * s, 230 * s], fill=tone(0.20))
    image.alpha_composite(glow.filter(ImageFilter.GaussianBlur(26 * s)))
    for k in range(1, 8):
        draw.line([(k * 32 * s, 0), (k * 32 * s, BIG)], fill=tone(0.10), width=int(s))
        draw.line([(0, k * 32 * s), (BIG, k * 32 * s)], fill=tone(0.10), width=int(s))
    # Shoulders and collar.
    draw.polygon([(18 * s, 256 * s), (44 * s, 196 * s), (98 * s, 174 * s), (158 * s, 174 * s), (212 * s, 196 * s), (238 * s, 256 * s)], fill=tone(0.30))
    draw.polygon([(98 * s, 174 * s), (128 * s, 204 * s), (158 * s, 174 * s), (150 * s, 166 * s), (106 * s, 166 * s)], fill=tone(0.16))
    draw.line([(44 * s, 196 * s), (98 * s, 174 * s)], fill=tone(0.75), width=int(2.5 * s))
    draw.line([(158 * s, 174 * s), (212 * s, 196 * s)], fill=tone(0.75), width=int(2.5 * s))
    # A badge on the chest.
    draw.rectangle([168 * s, 206 * s, 198 * s, 220 * s], outline=tone(0.8), width=int(2 * s))
    # Neck and head.
    draw.rectangle([112 * s, 140 * s, 144 * s, 176 * s], fill=tone(0.36))
    draw.ellipse([82 * s, 46 * s, 174 * s, 158 * s], fill=tone(0.46))
    draw.polygon([(88 * s, 112 * s), (168 * s, 112 * s), (150 * s, 160 * s), (128 * s, 168 * s), (106 * s, 160 * s)], fill=tone(0.46))
    # Short hair, a cap's line.
    draw.pieslice([80 * s, 40 * s, 176 * s, 132 * s], 180, 360, fill=tone(0.22))
    draw.rectangle([80 * s, 84 * s, 176 * s, 90 * s], fill=tone(0.22))
    # The visor across the eyes, lit.
    draw.rounded_rectangle([86 * s, 92 * s, 170 * s, 112 * s], radius=int(6 * s), fill=tone(1.0))
    draw.rectangle([90 * s, 100 * s, 166 * s, 103 * s], fill=tone(0.55))
    # Nose shadow and mouth.
    draw.line([(128 * s, 114 * s), (125 * s, 130 * s), (130 * s, 131 * s)], fill=tone(0.30), width=int(2 * s))
    if speaking:
        draw.ellipse([118 * s, 138 * s, 138 * s, 149 * s], fill=tone(0.12))
    else:
        draw.line([(117 * s, 142 * s), (139 * s, 142 * s)], fill=tone(0.20), width=int(2.5 * s))
    # The headset: its band, an ear cup, the microphone's arm and its lamp.
    draw.arc([74 * s, 34 * s, 182 * s, 150 * s], 185, 355, fill=tone(0.85), width=int(5 * s))
    draw.rounded_rectangle([70 * s, 90 * s, 88 * s, 128 * s], radius=int(6 * s), fill=tone(0.85))
    draw.rounded_rectangle([168 * s, 90 * s, 186 * s, 128 * s], radius=int(6 * s), fill=tone(0.70))
    draw.line([(79 * s, 126 * s), (84 * s, 148 * s), (112 * s, 152 * s)], fill=tone(0.85), width=int(3.5 * s), joint='curve')
    draw.ellipse([108 * s, 147 * s, 120 * s, 158 * s], fill=tone(1.0) if speaking else tone(0.6))
    # The picture's frame corners.
    for (x, y, dx, dy) in ((8, 8, 1, 1), (248, 8, -1, 1), (8, 248, 1, -1), (248, 248, -1, -1)):
        draw.line([(x * s, y * s), ((x + 22 * dx) * s, y * s)], fill=tone(0.9), width=int(3 * s))
        draw.line([(x * s, y * s), (x * s, (y + 22 * dy) * s)], fill=tone(0.9), width=int(3 * s))
    small = image.resize((SIZE, SIZE), Image.LANCZOS)
    # A screen's scan lines over it all.
    lines = ImageDraw.Draw(small)
    for y in range(0, SIZE, 3):
        lines.line([(0, y), (SIZE, y)], fill=(0, 0, 0, 70))
    return small


sheet = Image.new('RGBA', (SIZE * 2, SIZE), (0, 0, 0, 255))
sheet.paste(portrait(False), (0, 0))
sheet.paste(portrait(True), (SIZE, 0))
sheet.save('assets/images/ui/comms-hq.png')
print('written', sheet.size)
