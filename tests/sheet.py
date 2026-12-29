# Contact sheet: python3 tests/sheet.py out.jpg cols cellWidth img1 img2 ...
import sys
from PIL import Image, ImageDraw
out, cols, w, files = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
ims = []
for f in files:
    im = Image.open(f).convert("RGB")
    im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    ImageDraw.Draw(im).text((4, 3), f.split("/")[-2] + " " + f.split("/")[-1][:-4], fill="white", stroke_width=2, stroke_fill="black")
    ims.append(im)
h = max(i.height for i in ims)
sheet = Image.new("RGB", (w * cols, h * ((len(ims) + cols - 1) // cols)))
for k, im in enumerate(ims):
    sheet.paste(im, ((k % cols) * w, (k // cols) * h))
sheet.save(out, quality=85)
