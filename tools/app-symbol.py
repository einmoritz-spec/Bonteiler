"""Zeichnet das App-Symbol: weißer Vorratsschrank auf Orange, wie im Bauplan. Braucht Pillow.
Aufruf: python3 tools/app-symbol.py icons"""
import sys
from PIL import Image, ImageDraw

N = 2048  # groß zeichnen, dann verkleinern (glatte Kanten)

def symbol(scale):
    """scale: Höhe des Schranks im Verhältnis zur Fläche"""
    top, bottom = (0xF7, 0x78, 0x3C), (0xDE, 0x48, 0x12)
    im = Image.new('RGB', (1, N))
    for y in range(N):
        im.putpixel((0, y), tuple(round(a + (b - a) * y / N) for a, b in zip(top, bottom)))
    im = im.resize((N, N)); d = ImageDraw.Draw(im)
    h = N * scale; u = h / 16; w = 14 * u; line = round(1.5 * u); c = N / 2
    box = (c - w / 2, c - h / 2, c + w / 2, c + h / 2)
    d.rounded_rectangle(box, 3.4 * u, outline='white', width=line)
    d.rectangle((box[0] + u / 2, c - line / 2, box[2] - u / 2, c + line / 2), fill='white')
    for y in (c - 3.9 * u, c + 3.9 * u):
        d.rounded_rectangle((c - 2.3 * u, y - line / 2, c + 2.3 * u, y + line / 2), line / 2, fill='white')
    return im

def rounded(im, r=.223):
    m = Image.new('L', (N, N)); ImageDraw.Draw(m).rounded_rectangle((0, 0, N - 1, N - 1), int(N * r), fill=255)
    im = im.convert('RGBA'); im.putalpha(m); return im

if __name__ == '__main__':
    out = sys.argv[1]
    save = lambda im, size, name: im.resize((size, size), Image.LANCZOS).save(f'{out}/{name}.png')
    full = symbol(.52)
    save(rounded(full), 512, 'vorrat-512'); save(rounded(full), 192, 'vorrat-192')
    save(full, 180, 'vorrat-180'); save(symbol(.42), 512, 'vorrat-512-maskable')
