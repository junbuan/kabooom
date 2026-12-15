import sys
from PIL import Image, ImageDraw, ImageFont
src, out, pages = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
W = 640
bg = (253, 247, 234)
for page in pages:
    ims = []
    for v in 'ABC':
        im = Image.open(f'{src}/{page}-{v}-1440.png').convert('RGB')
        ims.append((v, im.resize((W, round(im.height * W / im.width)), Image.LANCZOS)))
    H = max(i.height for _, i in ims) + 44
    sheet = Image.new('RGB', (W * 3 + 40 * 4, H), bg)
    d = ImageDraw.Draw(sheet)
    for n, (v, im) in enumerate(ims):
        x = 40 + n * (W + 40)
        d.text((x, 12), f'{page}  system {v}   (page {round(im.height * 1440 / W)} px tall)', fill=(60, 60, 42))
        sheet.paste(im, (x, 40))
        d.rectangle([x, 40, x + W - 1, 40 + im.height - 1], outline=(200, 190, 170))
    sheet.save(f'{out}/sheet-{page}.png')
    print(page, sheet.size)
