"""Rewrite a GLB with its embedded images downsized; everything else byte-identical.

usage: retexture.py IN.glb OUT.glb MAXSIZE
"""
import io, json, struct, sys
from PIL import Image

src, out, maxsize = sys.argv[1], sys.argv[2], int(sys.argv[3])
d = open(src, 'rb').read()
jl = struct.unpack_from('<I', d, 12)[0]
j = json.loads(d[20:20 + jl])
boff = 20 + jl
bl = struct.unpack_from('<I', d, boff)[0]
binb = d[boff + 8: boff + 8 + bl]

image_views = {im['bufferView']: im for im in j.get('images', []) if 'bufferView' in im}
new_bin = bytearray()
for i, bv in enumerate(j['bufferViews']):
    start = bv.get('byteOffset', 0)
    chunk = binb[start:start + bv['byteLength']]
    if i in image_views:
        im_meta = image_views[i]
        im = Image.open(io.BytesIO(chunk))
        has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
        im.thumbnail((maxsize, maxsize), Image.LANCZOS)
        b = io.BytesIO()
        if has_alpha:
            im.save(b, 'PNG', optimize=True); im_meta['mimeType'] = 'image/png'
        else:
            im.convert('RGB').save(b, 'JPEG', quality=85, optimize=True); im_meta['mimeType'] = 'image/jpeg'
        chunk = b.getvalue()
        print(f'image view {i}: {bv["byteLength"] / 1e6:.2f} MB -> {len(chunk) / 1e6:.2f} MB {im.size}')
    new_bin += b'\0' * ((-len(new_bin)) % 4)
    bv['byteOffset'] = len(new_bin)
    bv['byteLength'] = len(chunk)
    new_bin += chunk
new_bin += b'\0' * ((-len(new_bin)) % 4)
j['buffers'][0]['byteLength'] = len(new_bin)
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((-len(js)) % 4)
with open(out, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(new_bin)))
    f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
    f.write(struct.pack('<I4s', len(new_bin), b'BIN\0')); f.write(bytes(new_bin))
print(f'{out}: {len(d) / 1e6:.2f} MB -> {(28 + len(js) + len(new_bin)) / 1e6:.2f} MB')
