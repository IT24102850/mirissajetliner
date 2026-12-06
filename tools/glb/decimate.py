"""UV-island-aware vertex-clustering decimation + texture downsizing -> compact GLB.

usage: decimate.py SRC.glb TEXDIR OUT.glb CELL TOOLS_DIR [STRIP.json]

STRIP.json removes a region before decimating (see jetliner-strip.json): the
scan's upper-deck seats are unusable blobs, so they are cut out and rebuilt
as real geometry by public/js/deck-seats.js.

public/models/jetliner.glb was made from the 78.8 MB generated scan with
CELL=0.005 (model units; the boat is 1.15 long): 1.99M -> 243k triangles,
4096 px textures -> 2048 px JPEG (dilated past the UV islands), int16/int8
KHR_mesh_quantization, uint16 indices in 4 primitives. 0.0075 halves the
size but the railings go jagged in the deck-tour close-ups.
TOOLS_DIR is this folder (for glbio). Needs numpy, scipy, Pillow.
"""
import sys, json, struct, io
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
sys.path.insert(0, sys.argv[5]); import glbio

src, texdir, out, cell = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
j, mesh, images = glbio.read(src)
P = mesh['POSITION'].astype(np.float64); N = mesh['NORMAL'].astype(np.float64); UV = mesh['TEXCOORD_0'].astype(np.float64)
T = mesh['indices'].reshape(-1, 3).astype(np.int64)
nv = len(P)

# 0. Optional region strip: delete the triangles of a scanned fitting so it can
#    be replaced by clean geometry. Triangles go if their centroid is inside
#    `box` AND their ground footprint is under the target's colour (so the
#    floor, rails and consoles stay), except where structure continues above
#    `protect_above` -- that is a post or a rail passing through, not the
#    fitting, and cutting it would leave it floating.
if len(sys.argv) > 6:
    from scipy import ndimage
    spec = json.load(open(sys.argv[6], encoding='utf-8'))
    tex0 = np.asarray(Image.open(io.BytesIO(images[0][1])).convert('RGB')).astype(np.int16)
    th, tw = tex0.shape[:2]
    uvc = UV[T].mean(1)
    col = tex0[np.clip((uvc[:, 1] * (th - 1)).astype(int), 0, th - 1),
               np.clip((uvc[:, 0] * (tw - 1)).astype(int), 0, tw - 1)]
    cen = P[T].mean(1)
    bx = spec['box']
    inbox = ((cen[:, 0] > bx[0]) & (cen[:, 0] < bx[1]) & (cen[:, 1] > bx[2])
             & (cen[:, 1] < bx[3]) & (np.abs(cen[:, 2]) < bx[4]))
    r, g, b = col[:, 0], col[:, 1], col[:, 2]
    target = inbox & (b - r >= spec['b_over_r']) & (b >= spec['b_min'])
    grid = float(spec.get('grid', 0.0015))
    gx0, gz0 = bx[0], -bx[4]
    gw = int((bx[1] - bx[0]) / grid) + 2; gh = int(2 * bx[4] / grid) + 2
    def rasterise(sel):
        m = np.zeros((gh, gw), bool)
        c = cen[sel]
        m[np.clip(((c[:, 2] - gz0) / grid).astype(int), 0, gh - 1),
          np.clip(((c[:, 0] - gx0) / grid).astype(int), 0, gw - 1)] = True
        return m
    foot = ndimage.binary_dilation(ndimage.binary_closing(rasterise(target), np.ones((5, 5))),
                                   iterations=int(spec.get('dilate', 0.006) / grid))
    pa = spec['protect_above']
    keep_up = ((cen[:, 1] > pa[0]) & (cen[:, 1] < pa[1]) & (cen[:, 0] > bx[0])
               & (cen[:, 0] < bx[1]) & (np.abs(cen[:, 2]) < bx[4]))
    foot &= ~ndimage.binary_dilation(rasterise(keep_up), iterations=int(spec.get('protect_pad', 0.005) / grid))
    gi = np.clip(((cen[:, 0] - gx0) / grid).astype(int), 0, gw - 1)
    gj = np.clip(((cen[:, 2] - gz0) / grid).astype(int), 0, gh - 1)
    drop = inbox & foot[gj, gi]
    T = T[~drop]
    print(f'strip: {int(target.sum())} coloured, {int(drop.sum())} triangles removed')

# 1. UV islands = connected components of the index graph (seams duplicate vertices).
e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
g = coo_matrix((np.ones(len(e), np.int8), (e[:, 0], e[:, 1])), shape=(nv, nv))
n_islands, island = connected_components(g, directed=False)

# 2. Positions cluster globally (a seam's two sides land on the same point, so
#    no cracks); each output vertex is a (cell, island) pair so UVs never
#    average across a texture seam.
q = np.floor((P - P.min(0)) / cell).astype(np.int64)
_, pcell = np.unique(q, axis=0, return_inverse=True); pcell = pcell.reshape(-1)
npc = pcell.max() + 1
key = pcell * (n_islands + 1) + island
_, cid, counts = np.unique(key, return_inverse=True, return_counts=True)
cid = cid.reshape(-1); nc = counts.size
pc_of = np.zeros(nc, np.int64); pc_of[cid] = pcell
def mean(a, ids, n, cnt):
    s = np.zeros((n, a.shape[1])); np.add.at(s, ids, a); return s / cnt[:, None]
pcount = np.bincount(pcell, minlength=npc)
P2 = mean(P, pcell, npc, pcount)[pc_of]
UV2, N2 = mean(UV, cid, nc, counts), mean(N, cid, nc, counts)
N2 /= np.linalg.norm(N2, axis=1, keepdims=True) + 1e-12

# 3. Remap triangles; a triangle dies only if it collapses in *position*.
T2 = cid[T]; TP = pc_of[T2]
ok = (TP[:, 0] != TP[:, 1]) & (TP[:, 1] != TP[:, 2]) & (TP[:, 0] != TP[:, 2])
T2 = T2[ok]
srt = np.sort(T2, axis=1); _, keep = np.unique(srt, axis=0, return_index=True)
T2 = T2[np.sort(keep)]
used = np.unique(T2); remap = -np.ones(nc, np.int64); remap[used] = np.arange(used.size)
T2 = remap[T2]; P2, UV2, N2 = P2[used], UV2[used], N2[used]
print(f'islands={n_islands} verts {nv}->{len(P2)} tris {len(T)}->{len(T2)}')

# 4. Textures: base colour + normal at 2048, metal/rough at 1024, JPEG. Every
#    empty atlas texel takes the colour of the nearest island texel, so mips
#    and slightly-moved UVs never pull in the atlas background (white seams).
from PIL import ImageDraw
from scipy.ndimage import distance_transform_edt, binary_dilation
def coverage(size):
    m = Image.new('L', (size, size), 0); d = ImageDraw.Draw(m)
    tri = UV2[T2] * [size - 1, size - 1]
    for t in tri: d.polygon([tuple(p) for p in t], fill=255)
    return binary_dilation(np.asarray(m) > 0, iterations=2)
masks = {}
def jpeg(i, size, qual):
    im = np.asarray(Image.open(io.BytesIO(images[i][1])).convert('RGB').resize((size, size), Image.LANCZOS))
    if size not in masks: masks[size] = coverage(size)
    _, (iy, ix) = distance_transform_edt(~masks[size], return_indices=True)
    im = Image.fromarray(im[iy, ix])
    b = io.BytesIO(); im.save(b, 'JPEG', quality=qual, optimize=True, progressive=False); return b.getvalue()
tex = [jpeg(0, 2048, 86), jpeg(1, 1024, 85), jpeg(2, 2048, 90)]

# 5. Write GLB. Triangles are split into primitives of < 65536 vertices so
#    every index buffer is uint16 (half the bytes of uint32).
# KHR_mesh_quantization: int16 positions (dequantised by the node's
# translation/scale), int8 normals, uint16 UVs. Half the bytes of float32.
center = (P2.max(0) + P2.min(0)) / 2; half = (P2.max(0) - P2.min(0)) / 2; qs = half / 32767
qp = np.zeros((len(P2), 4), np.int16); qp[:, :3] = np.round((P2 - center) / qs).astype(np.int16)
qn = np.zeros((len(P2), 4), np.int8); qn[:, :3] = np.round(N2 * 127).astype(np.int8)
qu = np.round(np.clip(UV2, 0, 1) * 65535).astype(np.uint16)

T2 = T2[np.argsort(T2.min(1), kind='stable')]
chunks, start, seen, nseen = [], 0, np.zeros(len(P2), bool), 0
for k, t in enumerate(T2):
    new = int(not seen[t[0]]) + int(not seen[t[1]]) + int(not seen[t[2]] and t[2] != t[0] and t[2] != t[1]) \
        if True else 0
    if nseen + 3 > 65535:
        chunks.append((start, k)); start = k; seen[:] = False; nseen = 0
    for v in t:
        if not seen[v]: seen[v] = True; nseen += 1
chunks.append((start, len(T2)))

blobs, prims, accessors = [], [], []
def add(blob, acc, target=None, stride=None):
    v = {'blob': blob, 'target': target, 'stride': stride}
    blobs.append(v); acc['bufferView'] = len(blobs) - 1; accessors.append(acc); return len(accessors) - 1
for a, b in chunks:
    tri = T2[a:b]; vs, local = np.unique(tri, return_inverse=True); local = local.reshape(-1).astype(np.uint16)
    p = qp[vs]
    prims.append({'attributes': {
        'POSITION': add(p.tobytes(), {'componentType': 5122, 'count': len(vs), 'type': 'VEC3',
                                      'min': p[:, :3].min(0).tolist(), 'max': p[:, :3].max(0).tolist()}, 34962, 8),
        'NORMAL': add(qn[vs].tobytes(), {'componentType': 5120, 'normalized': True, 'count': len(vs), 'type': 'VEC3'}, 34962, 4),
        'TEXCOORD_0': add(qu[vs].tobytes(), {'componentType': 5123, 'normalized': True, 'count': len(vs), 'type': 'VEC2'}, 34962),
    }, 'indices': add(local.tobytes(), {'componentType': 5123, 'count': local.size, 'type': 'SCALAR'}, 34963), 'material': 0})
geo_bytes = sum(len(v['blob']) for v in blobs)
for t in tex: blobs.append({'blob': t, 'target': None, 'stride': None})

views, binb = [], b''
for v in blobs:
    binb += b'\0' * ((-len(binb)) % 4)
    bv = {'buffer': 0, 'byteOffset': len(binb), 'byteLength': len(v['blob'])}
    if v['target']: bv['target'] = v['target']
    if v['stride']: bv['byteStride'] = v['stride']
    views.append(bv); binb += v['blob']
binb += b'\0' * ((-len(binb)) % 4)
img0 = len(blobs) - len(tex)
gltf = {
    'asset': {'version': '2.0', 'generator': 'mirissa-jetliner decimate.py'},
    'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': 'Jetliner', 'translation': center.tolist(), 'scale': qs.tolist()}],
    'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
    'meshes': [{'name': 'Jetliner', 'primitives': prims}],
    'accessors': accessors,
    'bufferViews': views, 'buffers': [{'byteLength': len(binb)}],
    'images': [{'bufferView': img0 + i, 'mimeType': 'image/jpeg'} for i in range(len(tex))],
    'samplers': j['samplers'], 'textures': [{'sampler': 0, 'source': i} for i in range(len(tex))],
    'materials': [{
        'name': 'Jetliner',
        'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicRoughnessTexture': {'index': 1},
                                 'metallicFactor': 1.0, 'roughnessFactor': 1.0},
        'normalTexture': {'index': 2}, 'doubleSided': False}],
}
js = json.dumps(gltf, separators=(',', ':')).encode(); js += b' ' * ((-len(js)) % 4)
with open(out, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(binb)))
    f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
    f.write(struct.pack('<I4s', len(binb), b'BIN\0')); f.write(binb)
print(f'{out}: {(12 + 16 + len(js) + len(binb)) / 1e6:.2f} MB, {len(prims)} primitives '
      f'(geometry {geo_bytes / 1e6:.2f} MB, textures {sum(map(len, tex)) / 1e6:.2f} MB)')
