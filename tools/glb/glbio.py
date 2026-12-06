"""Minimal GLB reader/writer for a single-mesh, single-material model."""
import json, struct
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def read(path):
    data = open(path, 'rb').read()
    clen = struct.unpack_from('<I', data, 12)[0]
    j = json.loads(data[20:20 + clen])
    off = 20 + clen
    blen = struct.unpack_from('<I', data, off)[0]
    binb = data[off + 8: off + 8 + blen]
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        n = NC[a['type']]; dt = np.dtype(CT[a['componentType']])
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', 0) or dt.itemsize * n
        if stride == dt.itemsize * n:
            arr = np.frombuffer(binb, dt, a['count'] * n, start).reshape(a['count'], n)
        else:
            raw = np.frombuffer(binb, np.uint8, stride * a['count'], start).reshape(a['count'], stride)
            arr = raw[:, :dt.itemsize * n].copy().view(dt).reshape(a['count'], n)
        return arr.copy()
    p = j['meshes'][0]['primitives'][0]
    mesh = {k: acc(v) for k, v in p['attributes'].items()}
    mesh['indices'] = acc(p['indices']).reshape(-1) if 'indices' in p else np.arange(len(mesh['POSITION']))
    images = []
    for im in j.get('images', []):
        bv = j['bufferViews'][im['bufferView']]
        s = bv.get('byteOffset', 0)
        images.append((im.get('mimeType'), binb[s:s + bv['byteLength']]))
    return j, mesh, images
