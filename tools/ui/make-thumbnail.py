"""Makes the scene's thumbnail (scene.json, display.navmapThumbnail) from a capture of the game: 1920 x 1080, the
subject and the title inside the central square that parts of the platform crop to (deploy-scene skill, "Thumbnail
image"), a JPEG under 1 MB. The capture: the parasite's entrance, the interface hidden (the Explorer's
capture_sequence, worldOnly, 1920 px wide). The title is set in the game's own face.
Run from the scene root:
  python3 -I tools/ui/make-thumbnail.py <capture.png> <out.jpg>
"""
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

source, out = sys.argv[1], sys.argv[2]
W, H = 1920, 1080
frame = Image.open(source).convert('RGB')
scale = max(W / frame.width, H / frame.height)
frame = frame.resize((round(frame.width * scale), round(frame.height * scale)), Image.LANCZOS)
left, top = (frame.width - W) // 2, (frame.height - H) // 2
frame = frame.crop((left, top, left + W, top + H))
# A dark foot under the title, so it reads on the bright deck.
shade = Image.new('L', (W, H), 0)
draw = ImageDraw.Draw(shade)
for y in range(H):
    t = max(0.0, (y - H * 0.6) / (H * 0.4))
    draw.line([(0, y), (W, y)], fill=int(205 * t ** 1.4))
frame = Image.composite(Image.new('RGB', (W, H), (8, 6, 16)), frame, shade)
title = 'ALPHA-01'
font = ImageFont.truetype('assets/fonts/ChakraPetch-Bold.ttf', 190)
spacing = 26
widths = [font.getlength(c) for c in title]
total = sum(widths) + spacing * (len(title) - 1)
x, y = (W - total) / 2, H - 270
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ink = Image.new('RGBA', (W, H), (0, 0, 0, 0))
gd, idr = ImageDraw.Draw(glow), ImageDraw.Draw(ink)
for c, w in zip(title, widths):
    gd.text((x, y), c, font=font, fill=(255, 40, 70, 255))
    idr.text((x, y), c, font=font, fill=(255, 255, 255, 255))
    x += w + spacing
glow = glow.filter(ImageFilter.GaussianBlur(18))
frame = Image.alpha_composite(frame.convert('RGBA'), glow)
frame = Image.alpha_composite(frame, ink).convert('RGB')
frame.save(out, quality=90, optimize=True)
print(out, frame.size, 'title from x', round((W - total) / 2), 'to', round((W + total) / 2), '(central square: 420 to 1500)')
