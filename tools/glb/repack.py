"""Clean and shrink a downloaded rigged GLB for the web, keeping skins and
animation intact.

usage: python -P tools/glb/repack.py SRC.glb OUT.glb [--max-tex 2048]
           [--drop-material REGEX] [--drop-unskinned] [--credit JSON]

What it does, in order:
  1. Drops meshes whose material name matches --drop-material, or every mesh
     that isn't skinned (--drop-unskinned). Alex_Pfe's dolphin ships 544
     animated bubble cubes (157k of its 188k triangles, 600 of its 615
     animation channels) as separate meshes: 544 extra draw calls per dolphin.
  2. Removes the nodes that only carried those meshes, plus the animation
     channels that drove them, and re-indexes everything that points at a node
     (scene roots, children, skin joints/skeleton, animation targets).
  3. Resizes textures to --max-tex (JPEG q86, or PNG when the image really
     uses alpha). Sketchfab exports are routinely 4-8K: Connlan_Immure's
     humpback carries 24.9 MB of textures on a 6.6k-triangle mesh.
  4. Garbage-collects every unreferenced material/texture/image/sampler/
     accessor/bufferView and repacks the binary chunk.
  5. Writes the licence credit into asset.extras (kept from the Sketchfab
     export, or set with --credit) so the file carries its own attribution.

Pure Python + Pillow; no node tooling needed.
"""
import argparse
import io
import json
import re
import struct
import sys

from PIL import Image


def read_glb(path):
    data = open(path, 'rb').read()
    if data[:4] != b'glTF':
        sys.exit(f'{path}: not a GLB')
    jlen = struct.unpack_from('<I', data, 12)[0]
    j = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    binb = b''
    if off < len(data):
        blen = struct.unpack_from('<I', data, off)[0]
        binb = data[off + 8: off + 8 + blen]
    return j, binb


def write_glb(path, j, binb):
    js = json.dumps(j, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    binb += b'\0' * ((4 - len(binb) % 4) % 4)
    total = 12 + 8 + len(js) + (8 + len(binb) if binb else 0)
    out = io.BytesIO()
    out.write(struct.pack('<III', 0x46546C67, 2, total))
    out.write(struct.pack('<II', len(js), 0x4E4F534A))
    out.write(js)
    if binb:
        out.write(struct.pack('<II', len(binb), 0x004E4942))
        out.write(binb)
    open(path, 'wb').write(out.getvalue())
    return total


def view_bytes(j, binb, bv_index):
    bv = j['bufferViews'][bv_index]
    s = bv.get('byteOffset', 0)
    return binb[s:s + bv['byteLength']]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--max-tex', type=int, default=2048)
    ap.add_argument('--drop-material', default=None)
    ap.add_argument('--drop-unskinned', action='store_true')
    ap.add_argument('--opaque', action='store_true',
                    help='force alphaMode OPAQUE and drop alpha (skin is not see-through; '
                         'BLEND also breaks depth sorting on a body)')
    ap.add_argument('--credit', default=None, help='JSON object merged into asset.extras')
    ap.add_argument('--yaw', type=float, default=0.0,
                    help='degrees about +Y, applied by a new root node, so the model ends up '
                         'nose-first down +Z like the rest of the cast (humpback: 90)')
    a = ap.parse_args()

    j, binb = read_glb(a.src)
    meshes = j.get('meshes', [])
    mats = j.get('materials', [])
    drop_re = re.compile(a.drop_material) if a.drop_material else None

    # ---- 1. which meshes go -------------------------------------------------
    def mesh_dropped(mi):
        m = meshes[mi]
        if a.drop_unskinned and not any('JOINTS_0' in p['attributes'] for p in m['primitives']):
            return True
        if drop_re:
            for p in m['primitives']:
                if 'material' in p and drop_re.search(mats[p['material']].get('name', '')):
                    return True
        return False

    dropped_mesh = {mi for mi in range(len(meshes)) if mesh_dropped(mi)}

    # ---- 2. which nodes go: mesh-carriers of dropped meshes, then any node
    #        left with nothing under it that nothing else needs --------------
    nodes = j.get('nodes', [])
    needed = set()
    for s in j.get('skins', []):
        needed.update(s['joints'])
        if 'skeleton' in s:
            needed.add(s['skeleton'])
    for ni, n in enumerate(nodes):
        if 'mesh' in n and n['mesh'] in dropped_mesh:
            del n['mesh']
            n.pop('skin', None)
    dead = set()
    changed = True
    while changed:
        changed = False
        for ni, n in enumerate(nodes):
            if ni in dead or ni in needed:
                continue
            kids = [c for c in n.get('children', []) if c not in dead]
            if not kids and 'mesh' not in n and 'camera' not in n and 'extensions' not in n:
                # Only prune nodes that used to hold something we removed, or
                # whose whole subtree is gone; plain empty transforms that an
                # animation drives are kept unless they were bubble carriers.
                dead.add(ni)
                changed = True
    # Keep empties that still have live animation on them AND sit above
    # something live; drop everything in `dead` otherwise.
    remap = {}
    new_nodes = []
    for ni, n in enumerate(nodes):
        if ni in dead:
            continue
        remap[ni] = len(new_nodes)
        new_nodes.append(n)
    for n in new_nodes:
        if 'children' in n:
            n['children'] = [remap[c] for c in n['children'] if c in remap]
            if not n['children']:
                del n['children']
    for s in j.get('scenes', []):
        s['nodes'] = [remap[x] for x in s.get('nodes', []) if x in remap]
    for s in j.get('skins', []):
        s['joints'] = [remap[x] for x in s['joints']]
        if 'skeleton' in s:
            s['skeleton'] = remap[s['skeleton']]
    j['nodes'] = new_nodes

    # Animations: drop channels on removed nodes, then unused samplers
    anims = []
    for an in j.get('animations', []):
        keep = [ch for ch in an['channels'] if ch['target'].get('node') in remap]
        for ch in keep:
            ch['target']['node'] = remap[ch['target']['node']]
        used = sorted({ch['sampler'] for ch in keep})
        smap = {old: i for i, old in enumerate(used)}
        an['samplers'] = [an['samplers'][i] for i in used]
        for ch in keep:
            ch['sampler'] = smap[ch['sampler']]
        an['channels'] = keep
        if keep:
            anims.append(an)
    if anims:
        j['animations'] = anims
    else:
        j.pop('animations', None)

    # ---- 3/4. garbage-collect and rebuild arrays --------------------------
    used_mesh = sorted({n['mesh'] for n in new_nodes if 'mesh' in n})
    mesh_map = {old: i for i, old in enumerate(used_mesh)}
    j['meshes'] = [meshes[i] for i in used_mesh]
    for n in new_nodes:
        if 'mesh' in n:
            n['mesh'] = mesh_map[n['mesh']]

    used_skin = sorted({n['skin'] for n in new_nodes if 'skin' in n})
    skins = j.get('skins', [])
    skin_map = {old: i for i, old in enumerate(used_skin)}
    j['skins'] = [skins[i] for i in used_skin]
    for n in new_nodes:
        if 'skin' in n:
            n['skin'] = skin_map[n['skin']]
    if not j['skins']:
        del j['skins']

    used_mat = sorted({p['material'] for m in j['meshes'] for p in m['primitives'] if 'material' in p})
    mat_map = {old: i for i, old in enumerate(used_mat)}
    j['materials'] = [mats[i] for i in used_mat]
    for m in j['meshes']:
        for p in m['primitives']:
            if 'material' in p:
                p['material'] = mat_map[p['material']]

    def tex_refs(obj, out):
        if isinstance(obj, dict):
            for k, v in obj.items():
                # Inside materials, every textureInfo (core or extension)
                # points at its texture through an integer `index`.
                if k == 'index' and isinstance(v, int):
                    out.append((obj, k))
                else:
                    tex_refs(v, out)
        elif isinstance(obj, list):
            for v in obj:
                tex_refs(v, out)

    refs = []
    tex_refs(j['materials'], refs)
    textures = j.get('textures', [])
    used_tex = sorted({o[k] for o, k in refs})
    tex_map = {old: i for i, old in enumerate(used_tex)}
    for o, k in refs:
        o[k] = tex_map[o[k]]
    j['textures'] = [textures[i] for i in used_tex]

    images = j.get('images', [])
    used_img = sorted({t['source'] for t in j['textures'] if 'source' in t})
    img_map = {old: i for i, old in enumerate(used_img)}
    for t in j['textures']:
        if 'source' in t:
            t['source'] = img_map[t['source']]
    j['images'] = [images[i] for i in used_img]

    samplers = j.get('samplers', [])
    used_smp = sorted({t['sampler'] for t in j['textures'] if 'sampler' in t})
    smp_map = {old: i for i, old in enumerate(used_smp)}
    for t in j['textures']:
        if 'sampler' in t:
            t['sampler'] = smp_map[t['sampler']]
    j['samplers'] = [samplers[i] for i in used_smp]
    for key in ('textures', 'images', 'samplers', 'materials'):
        if not j[key]:
            del j[key]

    if a.opaque:
        for m in j.get('materials', []):
            m.pop('alphaMode', None)
            m.pop('alphaCutoff', None)
            pbr = m.get('pbrMetallicRoughness', {})
            if 'baseColorFactor' in pbr:
                pbr['baseColorFactor'][3] = 1.0

    # UV sets nothing samples from (Sketchfab often exports 2-3) are dead weight
    used_uv = {0}
    def uv_refs(obj):
        if isinstance(obj, dict):
            if 'index' in obj and isinstance(obj.get('index'), int):
                used_uv.add(obj.get('texCoord', 0))
            for v in obj.values():
                uv_refs(v)
        elif isinstance(obj, list):
            for v in obj:
                uv_refs(v)
    uv_refs(j.get('materials', []))
    for m in j['meshes']:
        for p in m['primitives']:
            for k in [k for k in p['attributes'] if k.startswith('TEXCOORD_')]:
                if int(k.split('_')[1]) not in used_uv:
                    del p['attributes'][k]

    # Re-encode images; their new bytes go into fresh bufferViews below
    new_image_bytes = {}
    tex_report = []
    for ii, im in enumerate(j.get('images', [])):
        raw = view_bytes(j, binb, im['bufferView'])
        img = Image.open(io.BytesIO(raw))
        w, h = img.size
        has_alpha = not a.opaque and (img.mode in ('RGBA', 'LA') or (img.mode == 'P' and 'transparency' in img.info))
        if has_alpha:
            img = img.convert('RGBA')
            if img.getextrema()[3][0] == 255:
                has_alpha = False
        scale = min(1.0, a.max_tex / max(w, h))
        if scale < 1.0:
            img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
        buf = io.BytesIO()
        if has_alpha:
            img.save(buf, 'PNG', optimize=True)
            im['mimeType'] = 'image/png'
        else:
            img.convert('RGB').save(buf, 'JPEG', quality=86, optimize=True, progressive=False)
            im['mimeType'] = 'image/jpeg'
        new_image_bytes[ii] = buf.getvalue()
        tex_report.append(f'{w}x{h}->{img.size[0]}x{img.size[1]} {len(raw)//1024}k->{len(new_image_bytes[ii])//1024}k')
        im.pop('uri', None)

    # Accessors still in use
    acc_used = set()
    for m in j['meshes']:
        for p in m['primitives']:
            acc_used.update(p['attributes'].values())
            if 'indices' in p:
                acc_used.add(p['indices'])
            for t in p.get('targets', []):
                acc_used.update(t.values())
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            acc_used.add(s['inverseBindMatrices'])
    for an in j.get('animations', []):
        for sm in an['samplers']:
            acc_used.add(sm['input'])
            acc_used.add(sm['output'])
    accessors = j.get('accessors', [])
    acc_list = sorted(acc_used)
    acc_map = {old: i for i, old in enumerate(acc_list)}
    j['accessors'] = [accessors[i] for i in acc_list]
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: acc_map[v] for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = acc_map[p['indices']]
            if 'targets' in p:
                p['targets'] = [{k: acc_map[v] for k, v in t.items()} for t in p['targets']]
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            s['inverseBindMatrices'] = acc_map[s['inverseBindMatrices']]
    for an in j.get('animations', []):
        for sm in an['samplers']:
            sm['input'] = acc_map[sm['input']]
            sm['output'] = acc_map[sm['output']]

    # Repack: one bufferView per used accessor view + one per image
    old_views = j.get('bufferViews', [])
    out = bytearray()
    new_views = []
    view_map = {}

    def add_view(raw, extra):
        while len(out) % 4:
            out.append(0)
        v = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw)}
        v.update(extra)
        out.extend(raw)
        new_views.append(v)
        return len(new_views) - 1

    # Copy each accessor's own bytes into its own tightly packed view.
    # Sketchfab packs many accessors into a few huge shared views; copying
    # whole views would carry every dropped mesh's data along with the kept
    # ones (the first version of this did exactly that: 8.9 MB dolphin).
    comp_size = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    n_comp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
    for acc in j['accessors']:
        if 'sparse' in acc:
            sys.exit('sparse accessors not supported')
        if 'bufferView' not in acc:
            continue
        src = old_views[acc['bufferView']]
        elem = comp_size[acc['componentType']] * n_comp[acc['type']]
        stride = src.get('byteStride', 0) or elem
        start = src.get('byteOffset', 0) + acc.get('byteOffset', 0)
        count = acc['count']
        if stride == elem:
            raw = binb[start:start + elem * count]
        else:
            raw = b''.join(binb[start + i * stride:start + i * stride + elem] for i in range(count))
        extra = {}
        if 'target' in src:
            extra['target'] = src['target']
        # Vertex attributes need a 4-byte-aligned stride
        if src.get('target') == 34962 and elem % 4:
            padded = elem + (4 - elem % 4)
            raw = b''.join(raw[i * elem:(i + 1) * elem] + b'\0' * (padded - elem) for i in range(count))
            extra['byteStride'] = padded
        acc['bufferView'] = add_view(raw, extra)
        acc.pop('byteOffset', None)
    for ii, im in enumerate(j.get('images', [])):
        im['bufferView'] = add_view(new_image_bytes[ii], {})

    j['bufferViews'] = new_views
    j['buffers'] = [{'byteLength': len(out)}]

    if a.yaw:
        import math
        h = math.radians(a.yaw) / 2
        for s in j.get('scenes', []):
            j['nodes'].append({'name': 'face_plus_z', 'rotation': [0, math.sin(h), 0, math.cos(h)],
                               'children': s['nodes']})
            s['nodes'] = [len(j['nodes']) - 1]

    extras = j.setdefault('asset', {}).setdefault('extras', {})
    if a.credit:
        extras.update(json.loads(a.credit))
    extras['processed'] = 'tools/glb/repack.py'

    size = write_glb(a.out, j, bytes(out))
    tris = 0
    for m in j['meshes']:
        for p in m['primitives']:
            if 'indices' in p:
                tris += j['accessors'][p['indices']]['count'] // 3
    print(f'{a.out}: {size / 1e6:.2f} MB  meshes={len(j["meshes"])} nodes={len(j["nodes"])} '
          f'tris={tris} anims={[(x.get("name"), len(x["channels"])) for x in j.get("animations", [])]}')
    for r in tex_report:
        print('   tex', r)


if __name__ == '__main__':
    main()
