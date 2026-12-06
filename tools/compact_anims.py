#!/usr/bin/env python3
"""Shrinks an animation-library GLB exported from Blender (armature only, every clip on its own track).
Keeps only the clips named on the command line (or all), only rotations of body bones (no fingers, no end bones)
plus the hips translation, drops channels that never move, stores rotations as normalized int16 (core glTF)
and shares one time track per clip.   python3 tools/compact_anims.py in.glb out.glb [--skip name1,name2]"""
import json, struct, sys, re
import numpy as np
src, dst = sys.argv[1], sys.argv[2]
skip = set(sys.argv[sys.argv.index('--skip') + 1].split(',')) if '--skip' in sys.argv else set()
raw = open(src, 'rb').read()
jl = struct.unpack('<I', raw[12:16])[0]; j = json.loads(raw[20:20 + jl])
bl = struct.unpack('<I', raw[20 + jl:24 + jl])[0]; bin_ = raw[28 + jl:28 + jl + bl]
CT = {5126: np.float32, 5123: np.uint16, 5122: np.int16, 5121: np.uint8, 5120: np.int8}
NC = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def read(ai):
    a = j['accessors'][ai]; bv = j['bufferViews'][a['bufferView']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); n = a['count'] * NC[a['type']]
    v = np.frombuffer(bin_, dtype=CT[a['componentType']], count=n, offset=off).astype(np.float32)
    return v.reshape(a['count'], NC[a['type']])
FINGER = re.compile(r'(Thumb|Index|Middle|Ring|Pinky)|_End$')
nodes = j['nodes']
out = {'asset': j['asset'], 'scene': 0, 'scenes': j['scenes'], 'nodes': nodes, 'skins': j.get('skins', []), 'animations': [], 'accessors': [], 'bufferViews': [], 'buffers': []}
buf = bytearray()
def add(arr, ctype, typ, normalized=False, minmax=False):
    while len(buf) % 4: buf.append(0)
    data = arr.astype(CT[ctype]).tobytes()
    out['bufferViews'].append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(data)}); buf.extend(data)
    acc = {'bufferView': len(out['bufferViews']) - 1, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
    if normalized: acc['normalized'] = True
    if minmax: acc['min'] = [float(arr.min())]; acc['max'] = [float(arr.max())]
    out['accessors'].append(acc); return len(out['accessors']) - 1
kept = 0; stats = []
for a in j['animations']:
    if skip and a['name'] in skip: continue
    chans = []; tacc = None
    for ch in a['channels']:
        nd = nodes[ch['target']['node']]; path = ch['target']['path']; name = nd.get('name', '')
        if FINGER.search(name) or path == 'scale': continue
        if path == 'translation' and not name.endswith('Hips'): continue
        s = a['samplers'][ch['sampler']]; t = read(s['input'])[:, 0]; v = read(s['output'])
        if np.ptp(v, axis=0).max() < 1e-4 and not name.endswith('Hips'): continue   # never moves
        if tacc is None: tacc = add(t - t[0], 5126, 'SCALAR', minmax=True)
        if path == 'rotation':
            v = v / np.linalg.norm(v, axis=1, keepdims=True)
            for k in range(1, len(v)):           # keep the shortest path between keys
                if np.dot(v[k], v[k - 1]) < 0: v[k] = -v[k]
            oacc = add(np.round(v * 32767), 5122, 'VEC4', normalized=True)
        else:
            oacc = add(v, 5126, 'VEC3')
        chans.append((ch['target']['node'], path, oacc))
    if not chans: continue
    an = {'name': a['name'], 'samplers': [], 'channels': []}
    for i, (node, path, oacc) in enumerate(chans):
        an['samplers'].append({'input': tacc, 'output': oacc, 'interpolation': 'LINEAR'})
        an['channels'].append({'sampler': i, 'target': {'node': node, 'path': path}})
    out['animations'].append(an); kept += 1; stats.append((a['name'], len(chans)))
# the skin needs its inverse bind matrices accessor: copy it
for sk in out['skins']:
    if 'inverseBindMatrices' in sk:
        m = read(sk['inverseBindMatrices']); sk['inverseBindMatrices'] = add(m.reshape(-1, 16), 5126, 'MAT4')
while len(buf) % 4: buf.append(0)
out['buffers'] = [{'byteLength': len(buf)}]
js = json.dumps(out, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf)
open(dst, 'wb').write(glb)
print(f'{kept} clips, {len(glb)/1e6:.2f} MB')
