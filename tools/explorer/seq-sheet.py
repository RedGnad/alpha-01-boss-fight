import json, sys
from PIL import Image
src, out, cols = sys.argv[1], sys.argv[2], int(sys.argv[3])
pick = [int(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else None
d = json.load(open(src))
frames = [Image.open(f['path']) for f in d['frames']]
if pick: frames = [frames[i] for i in pick]
w, h = frames[0].size
rows = (len(frames) + cols - 1) // cols
sheet = Image.new('RGB', (w * cols, h * rows))
for i, im in enumerate(frames):
    sheet.paste(im, ((i % cols) * w, (i // cols) * h))
width = min(2000, sheet.width)
sheet = sheet.resize((width, int(width * sheet.height / sheet.width)))
sheet.save(out, quality=85)
print(sheet.size, len(frames))
