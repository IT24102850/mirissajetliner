"""Software z-buffered splat render of a textured mesh from a few views."""
import sys
import numpy as np
from PIL import Image
sys.path.insert(0, sys.argv[3]); import glbio

j, mesh, images = glbio.read(sys.argv[1])
P = mesh['POSITION'].astype(np.float64); UV = mesh['TEXCOORD_0']; N = mesh['NORMAL']
idx = mesh['indices'].reshape(-1, 3)
tex = np.asarray(Image.open(sys.argv[2] + '/tex0.jpg').convert('RGB'))
H, W = tex.shape[:2]
# sample several points per triangle so the splat is dense
rng = np.random.default_rng(0)
r = rng.random((len(idx), 2)); m = r.sum(1) > 1; r[m] = 1 - r[m]
w = np.stack([1 - r[:, 0] - r[:, 1], r[:, 0], r[:, 1]], 1)
pts = (P[idx] * w[:, :, None]).sum(1)
uvs = (UV[idx] * w[:, :, None]).sum(1)
nrm = (N[idx] * w[:, :, None]).sum(1)
pts = np.concatenate([pts, P]); uvs = np.concatenate([uvs, UV]); nrm = np.concatenate([nrm, N])
tx = np.clip((uvs[:, 0] % 1) * (W - 1), 0, W - 1).astype(int)
ty = np.clip((uvs[:, 1] % 1) * (H - 1), 0, H - 1).astype(int)
col = tex[ty, tx].astype(np.float64)
light = np.array([0.4, 0.8, 0.45]); light /= np.linalg.norm(light)
shade = 0.55 + 0.45 * np.clip((nrm / (np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9)) @ light, 0, 1)
col = np.clip(col * shade[:, None], 0, 255).astype(np.uint8)

def view(name, right, up, fwd, size=900):
    x = pts @ right; y = pts @ up; z = pts @ fwd
    lo = np.array([x.min(), y.min()]); span = max(x.max() - x.min(), y.max() - y.min())
    px = ((x - lo[0]) / span * (size - 1)).astype(int); py = (size - 1 - (y - lo[1]) / span * (size - 1)).astype(int)
    order = np.argsort(z)  # far first, near last overwrite
    img = np.full((size, size, 3), 235, np.uint8)
    img[py[order], px[order]] = col[order]
    Image.fromarray(img).save(f"{sys.argv[2]}/view_{name}.png")

X, Y, Z = np.eye(3)
view('side_from_pz', X, Y, Z)        # camera on +z looking -z
view('side_from_nz', -X, Y, -Z)
view('top', X, -Z, Y)                # from above
view('three_quarter', (X - Z) / np.sqrt(2), Y * 0.9 + 0.1 * (X + Z), (X + Z) / np.sqrt(2))
print('ok', len(pts))
