"""Mirissa_Jetliner_59ft.glb (Blender export) -> public/models/jetliner.glb

The source is 1251 separate meshes / 50 materials, which is ~1250 draw calls (x2 with
the Water.js mirror pass). This bakes it down to one primitive per material:

  * every node transform baked into the vertices; the static Boat_Root_SeaMotion tilt is
    dropped (sky-ocean.js animates pitch/roll itself)
  * turned 180 deg about Y so the bow points -X (sky-ocean.js wake: bowX = box.min.x);
    y = 0 stays the model's own waterline
  * one primitive per material, vertices welded, UVs dropped (no textures in the source)
  * KHR_mesh_quantization: int16 positions (node dequantises), int8 normals
  * KHR_materials_transmission/ior -> alpha blend (transmission costs three.js an
    extra full-scene render every frame)

usage: python tools/glb/jetliner59.py assets-src/models/Mirissa_Jetliner_59ft.glb public/models/jetliner.glb
"""
import json, struct, sys
from collections import defaultdict
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
FLAT_NODES = {'Boat_Root_SeaMotion'}           # rest-pose these (rotation/translation -> identity)
GLASS = {'Glass_Clear': 0.22, 'Glass_Tinted': 0.62, 'PET_Bottle': 0.45}   # opacity replacing transmission


def read(path):
    d = open(path, 'rb').read()
    cl = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + cl])
    off = 20 + cl
    bl = struct.unpack_from('<I', d, off)[0]
    return j, d[off + 8: off + 8 + bl]


def accessor(j, binb, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    n = NC[a['type']]; dt = np.dtype(CT[a['componentType']])
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0) or dt.itemsize * n
    raw = np.frombuffer(binb, np.uint8, stride * (a['count'] - 1) + dt.itemsize * n, start)
    out = np.lib.stride_tricks.as_strided(raw, (a['count'], dt.itemsize * n), (stride, 1)).copy().view(dt).reshape(a['count'], n)
    if a.get('normalized'):
        out = out.astype(np.float32) / np.iinfo(dt).max
    return out.astype(np.float32) if out.dtype != np.uint32 else out


def quat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def local(n):
    if 'matrix' in n:
        return np.array(n['matrix'], dtype=np.float64).reshape(4, 4).T
    M = np.eye(4)
    if n.get('name') in FLAT_NODES:
        M[:3, :3] = np.diag(n.get('scale', [1, 1, 1]))
        return M
    M[:3, :3] = quat(n.get('rotation', [0, 0, 0, 1])) * np.array(n.get('scale', [1, 1, 1]))
    M[:3, 3] = n.get('translation', [0, 0, 0])
    return M


def chunks(tri, cap=65535):
    """Split a triangle list into runs that each touch <= cap vertices (uint16 indices)."""
    if len(np.unique(tri)) <= cap:
        yield tri
        return
    seen, start = set(), 0
    for t in range(len(tri)):
        new = {int(v) for v in tri[t]} - seen
        if len(seen) + len(new) > cap:
            yield tri[start:t]
            seen, start = set(), t
            new = {int(v) for v in tri[t]}
        seen |= new
    yield tri[start:]


def main(src, dst):
    j, binb = read(src)
    TURN = np.diag([-1.0, 1.0, -1.0, 1.0])      # 180 deg about Y: bow +X -> -X
    groups = defaultdict(lambda: {'p': [], 'n': [], 'i': [], 'base': 0})

    def walk(ni, parent):
        node = j['nodes'][ni]
        W = parent @ local(node)
        if 'mesh' in node:
            R = W[:3, :3]
            NM = np.linalg.inv(R).T
            flip = np.linalg.det(R) < 0
            for pr in j['meshes'][node['mesh']]['primitives']:
                assert pr.get('mode', 4) == 4, 'triangles only'
                pos = accessor(j, binb, pr['attributes']['POSITION']).astype(np.float64)
                nrm = accessor(j, binb, pr['attributes']['NORMAL']).astype(np.float64)
                idx = (accessor(j, binb, pr['indices']).reshape(-1).astype(np.int64)
                       if 'indices' in pr else np.arange(len(pos)))
                if flip:
                    idx = idx.reshape(-1, 3)[:, ::-1].reshape(-1)
                p = pos @ R.T + W[:3, 3]
                n = nrm @ NM.T
                n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
                g = groups[pr.get('material', -1)]
                g['p'].append(p); g['n'].append(n); g['i'].append(idx + g['base']); g['base'] += len(p)
        for c in node.get('children', []):
            walk(c, W)

    for r in j['scenes'][j.get('scene', 0)]['nodes']:
        walk(r, TURN)

    # global quantisation grid (one node transform for all primitives)
    allp = np.concatenate([np.concatenate(g['p']) for g in groups.values()])
    lo, hi = allp.min(0), allp.max(0)
    centre = (lo + hi) / 2
    half = (hi - lo).max() / 2
    qscale = half / 32767.0      # int16 step; a normalized read gives q/32767, so the node scales by `half`

    blob = bytearray()
    views, accs = [], []

    def add(arr, comp, typ, target, normalized=False, minmax=False):
        while len(blob) % 4:
            blob.append(0)
        b = arr.tobytes()
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b), 'target': target})
        blob.extend(b)
        a = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(arr), 'type': typ}
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = arr[:, :3].min(0).tolist(); a['max'] = arr[:, :3].max(0).tolist()
        accs.append(a)
        return len(accs) - 1

    prims, tris, verts = [], 0, 0
    for mi in sorted(groups):
        g = groups[mi]
        p = np.concatenate(g['p']); n = np.concatenate(g['n']); idx = np.concatenate(g['i'])
        qp = np.round((p - centre) / qscale).astype(np.int16)
        qn = np.round(np.clip(n, -1, 1) * 127).astype(np.int8)
        # weld on the full quantised (pos, normal) key
        _, first, inv = np.unique(np.concatenate([qp.view(np.uint16), qn.view(np.uint8).astype(np.uint16)], 1),
                                  axis=0, return_index=True, return_inverse=True)
        qp, qn = qp[first], qn[first]
        idx = inv.reshape(-1)[idx]
        tri = idx.reshape(-1, 3)
        tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
        for ctri in chunks(tri):
            used, local_idx = np.unique(ctri.reshape(-1), return_inverse=True)
            cp, cn = qp[used], qn[used]
            qp4 = np.zeros((len(cp), 4), np.int16); qp4[:, :3] = cp      # 4-byte-aligned rows
            qn4 = np.zeros((len(cn), 4), np.int8); qn4[:, :3] = cn
            # padded to 8/4-byte rows (vertex attribute alignment), described as VEC3 with a stride
            ia = add(qp4, 5122, 'VEC4', 34962, normalized=True)
            views[-1]['byteStride'] = 8; accs[-1]['type'] = 'VEC3'
            accs[-1]['min'] = cp.min(0).astype(int).tolist(); accs[-1]['max'] = cp.max(0).astype(int).tolist()   # raw ints (spec)
            na = add(qn4, 5120, 'VEC4', 34962, normalized=True)
            views[-1]['byteStride'] = 4; accs[-1]['type'] = 'VEC3'
            ii = add(local_idx.astype(np.uint16).reshape(-1, 1), 5123, 'SCALAR', 34963)
            pr = {'attributes': {'POSITION': ia, 'NORMAL': na}, 'indices': ii, 'mode': 4}
            if mi >= 0:
                pr['material'] = mi
            prims.append(pr)
            tris += len(ctri); verts += len(cp)

    # materials: transmission -> blend, drop ior; texture refs can't survive (no UVs) and there are none
    mats = j.get('materials', [])
    for m in mats:
        ext = m.get('extensions', {})
        if 'KHR_materials_transmission' in ext or m.get('name') in GLASS:
            ext.pop('KHR_materials_transmission', None); ext.pop('KHR_materials_ior', None)
            pbr = m.setdefault('pbrMetallicRoughness', {})
            c = pbr.get('baseColorFactor', [1, 1, 1, 1])
            pbr['baseColorFactor'] = c[:3] + [GLASS.get(m.get('name'), 0.4)]
            pbr['metallicFactor'] = 0.0
            pbr['roughnessFactor'] = min(pbr.get('roughnessFactor', 0.1), 0.08)
            m['alphaMode'] = 'BLEND'
        if not ext:
            m.pop('extensions', None)
        assert 'baseColorTexture' not in m.get('pbrMetallicRoughness', {}), 'textured material: UVs needed'
    used = sorted({e for m in mats for e in m.get('extensions', {})} | {'KHR_mesh_quantization'})

    out = {
        'asset': {'version': '2.0', 'generator': 'mirissa-jetliner jetliner59.py (from Blender export)'},
        'extensionsUsed': used,
        'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'name': 'Jetliner', 'mesh': 0, 'translation': centre.tolist(), 'scale': [half] * 3}],
        'meshes': [{'name': 'Jetliner', 'primitives': prims}],
        'materials': mats,
        'accessors': accs,
        'bufferViews': views,
        'buffers': [{'byteLength': len(blob)}],
    }
    while len(blob) % 4:
        blob.append(0)
    js = json.dumps(out, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob))
    glb += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob)
    open(dst, 'wb').write(glb)
    print(f'{dst}: {len(glb) / 1e6:.2f} MB, {len(prims)} primitives, {tris} tris, {verts} verts')
    print(f'bbox (m, bow -X, waterline y=0): {lo.round(2).tolist()} .. {hi.round(2).tolist()}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
