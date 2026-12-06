# RetroFoot '98 — stadium builder for Blender (run inside Blender; LAYOUTS is injected before this code)
# Game coordinates: x along the pitch, z across, y up. Blender: X = x, Y = -z, Z = y.
import bpy, bmesh, math, random, os
from mathutils import Vector

W, H = 105.0, 68.0
OUT = os.path.expanduser("~/Documents/RetroFoot98-Blender/stadiums")
os.makedirs(OUT, exist_ok=True)

MATS = {  # name: (rgba, roughness, metallic, emission strength)
    'Concrete': ((0.62, 0.63, 0.64, 1), 0.92, 0.0, 0),
    'ConcreteDark': ((0.24, 0.26, 0.29, 1), 0.9, 0.0, 0),
    'Steps': ((0.52, 0.53, 0.55, 1), 0.95, 0.0, 0),
    'Metal': ((0.22, 0.24, 0.27, 1), 0.45, 0.7, 0),
    'Steel': ((0.6, 0.63, 0.67, 1), 0.4, 0.75, 0),
    'RoofSheet': ((0.85, 0.87, 0.9, 1), 0.55, 0.3, 0),
    'RoofUnder': ((0.35, 0.37, 0.4, 1), 0.7, 0.2, 0),
    'RoofLight': ((1.0, 0.98, 0.92, 1), 0.5, 0.0, 3.0),
    'Barrier': ((0.12, 0.3, 0.18, 1), 0.6, 0.4, 0),
    'Brick': ((0.55, 0.27, 0.18, 1), 0.9, 0.0, 0),
    'Plaster': ((0.86, 0.82, 0.72, 1), 0.9, 0.0, 0),
    'Plaster2': ((0.93, 0.9, 0.84, 1), 0.9, 0.0, 0),
    'RoofTile': ((0.55, 0.2, 0.12, 1), 0.85, 0.0, 0),
    'Glass': ((0.25, 0.32, 0.4, 1), 0.15, 0.3, 0),
    'Windows': ((0.18, 0.2, 0.24, 1), 0.3, 0.2, 0),
    'Tree': ((0.12, 0.27, 0.1, 1), 0.95, 0.0, 0),
    'Tree2': ((0.17, 0.33, 0.12, 1), 0.95, 0.0, 0),
    'Trunk': ((0.25, 0.17, 0.1, 1), 0.95, 0.0, 0),
    'Asphalt': ((0.16, 0.17, 0.18, 1), 0.95, 0.0, 0),
    'Ground': ((0.24, 0.36, 0.17, 1), 1.0, 0.0, 0),
    'Gravel': ((0.45, 0.42, 0.37, 1), 1.0, 0.0, 0),
    'Wood': ((0.42, 0.28, 0.16, 1), 0.8, 0.0, 0),
    'Fence': ((0.1, 0.24, 0.15, 1), 0.6, 0.3, 0),
    'Facade': ((0.78, 0.8, 0.83, 1), 0.7, 0.15, 0),
    'SeatsCorner': ((0.2, 0.3, 0.55, 1), 0.7, 0.0, 0),
}

def mat(name):
    m = bpy.data.materials.get('St_' + name)
    if m: return m
    c, r, me, em = MATS[name]
    m = bpy.data.materials.new('St_' + name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = c; b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = me
    if em:
        b.inputs['Emission Color'].default_value = c; b.inputs['Emission Strength'].default_value = em
    return m

class Builder:
    """One bmesh per material: the whole stadium ends as a handful of meshes (a handful of draw calls)."""
    def __init__(self): self.bms = {}
    def bm(self, m):
        if m not in self.bms: self.bms[m] = bmesh.new()
        return self.bms[m]
    @staticmethod
    def B(p): return Vector((p[0], -p[2], p[1]))  # game → Blender
    def poly(self, m, pts):
        b = self.bm(m); vs = [b.verts.new(self.B(p)) for p in pts]
        try: b.faces.new(vs)
        except ValueError: pass
    def solid(self, m, bottom, top):
        """Closed prism from two rings of game points (same count, same order)."""
        b = self.bm(m); n = len(bottom)
        vb = [b.verts.new(self.B(p)) for p in bottom]; vt = [b.verts.new(self.B(p)) for p in top]
        for f in (vb[::-1], vt):
            try: b.faces.new(f)
            except ValueError: pass
        for i in range(n):
            j = (i + 1) % n
            try: b.faces.new((vb[i], vb[j], vt[j], vt[i]))
            except ValueError: pass
    def box(self, m, c, s, ry=0.0):
        cx, cy, cz = c; sx, sy, sz = s[0] / 2, s[1] / 2, s[2] / 2
        cs, sn = math.cos(ry), math.sin(ry)
        R = lambda x, z: (cx + x * cs + z * sn, cz - x * sn + z * cs)
        ring = [R(-sx, -sz), R(sx, -sz), R(sx, sz), R(-sx, sz)]
        self.solid(m, [(x, cy - sy, z) for x, z in ring], [(x, cy + sy, z) for x, z in ring])
    def cyl(self, m, base, h, r1, r2=None, seg=8):
        r2 = r1 if r2 is None else r2; x, y, z = base
        bot = [(x + r1 * math.cos(a), y, z + r1 * math.sin(a)) for a in [i * 2 * math.pi / seg for i in range(seg)]]
        top = [(x + r2 * math.cos(a), y + h, z + r2 * math.sin(a)) for a in [i * 2 * math.pi / seg for i in range(seg)]]
        self.solid(m, bot, top)
    def beam(self, m, a, b2, t):
        """Square bar from game point a to b2 (for lattice towers and trusses)."""
        A, Bv = Vector(a), Vector(b2); d = Bv - A; L = d.length
        if L < 1e-4: return
        d.normalize(); up = Vector((0, 1, 0)) if abs(d.y) < 0.95 else Vector((1, 0, 0))
        u = d.cross(up).normalized() * t / 2; v = d.cross(u).normalized() * t / 2
        ring = [(-u - v), (u - v), (u + v), (-u + v)]
        self.solid(m, [tuple(A + o) for o in ring], [tuple(Bv + o) for o in ring])
    def finish(self, coll):
        objs = []
        for m, b in self.bms.items():
            bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.001)
            bmesh.ops.recalc_face_normals(b, faces=b.faces)
            me = bpy.data.meshes.new('St_' + m); b.to_mesh(me); b.free()
            me.materials.append(mat(m))
            ob = bpy.data.objects.new('St_' + m, me); coll.objects.link(ob); objs.append(ob)
        self.bms = {}
        return objs

def frame_fn(fr):
    fx, fz, ry = fr['x'], fr['z'], fr['ry']; cs, sn = math.cos(ry), math.sin(ry)
    return lambda lx, y, lz: (fx + lx * cs + lz * sn, y, fz - lx * sn + lz * cs)

# ------------------------------------------------------------------ stands
def build_stand(B, st, L):
    F = frame_fn(st['frame']); half = st['len'] / 2
    tiers = st['tiers']
    for ti, t in enumerate(tiers):
        rows, rise, dep, h0, z0 = t['rows'], t['rise'], t['depth'], t['h0'], t['z0']
        # stepped profile (z, y) in the stand frame
        under = 0.0 if ti == 0 else h0 - 2.2          # upper tier: a slab underneath, open below
        prof = [(z0, under), (z0, h0)]
        for r in range(rows):
            y = h0 + r * rise
            prof += [(z0 + r * dep, y), (z0 + (r + 1) * dep, y)]
            if r < rows - 1: prof.append((z0 + (r + 1) * dep, y + rise))
        back = z0 + rows * dep
        prof.append((back, under if ti == 0 else h0 + (rows - 1) * rise - 2.0))
        # clean duplicates
        clean = []
        for p in prof:
            if not clean or (abs(p[0] - clean[-1][0]) > 1e-4 or abs(p[1] - clean[-1][1]) > 1e-4): clean.append(p)
        left = [F(-half, y, z) for z, y in clean]; right = [F(half, y, z) for z, y in clean]
        B.solid('Steps', left, right)
        # front wall (painted dark) and railing
        B.box('ConcreteDark', F(0, (h0 - under) / 2 + under, z0 - 0.15), (st['len'], h0 - under + 0.2, 0.3), st['frame']['ry'])
        B.box('Metal', F(0, h0 + 1.05, z0 + 0.05), (st['len'], 0.06, 0.06), st['frame']['ry'])
        # stairways: lighter strips every 14 m, plus handrails
        for x in [(-half + 7 + k * 14) for k in range(int(st['len'] // 14) + 1) if -half + 7 + k * 14 < half - 1]:
            for r in range(rows):
                y = h0 + r * rise
                B.box('Concrete', F(x, y + 0.03, z0 + r * dep + dep / 2), (1.1, 0.06, dep), st['frame']['ry'])
        if st['kind'] == 'terrace':
            # crush barriers every 3 steps: posts and a top rail
            for r in range(2, rows, 3):
                y = h0 + r * rise; z = z0 + r * dep + dep * 0.3
                B.box('Barrier', F(0, y + 1.0, z), (st['len'] - 2, 0.07, 0.07), st['frame']['ry'])
                for x in [-half + 1 + k * 3 for k in range(int((st['len'] - 2) // 3) + 1)]:
                    B.box('Barrier', F(x, y + 0.5, z), (0.06, 1.0, 0.06), st['frame']['ry'])
        if ti == 1:
            # concourse front (the balcony face of the upper tier)
            B.box('Facade', F(0, h0 - 1.1, z0 - 0.2), (st['len'], 2.4, 0.4), st['frame']['ry'])
    top = st['top']; depth = st['depth2']
    roofed = st['roof'] in ('cantilever', 'full', 'small')
    # back wall / facade
    backH = (top + 5.0) if roofed else (top + 1.4)
    B.box('Facade' if L['env'] == 'city' else 'Concrete', F(0, backH / 2, depth + 0.4), (st['len'] + 0.4, backH, 0.8), st['frame']['ry'])
    # side walls closing the ends of the stand
    for sx in (-1, 1):
        prof = [(0, 0), (0, tiers[0]['h0']), (depth, top + (1.0 if not roofed else 4.0)), (depth + 0.8, top + (1.0 if not roofed else 4.0)), (depth + 0.8, 0)]
        a = [F(sx * (half + 0.0), y, z) for z, y in prof]; b2 = [F(sx * (half + 0.4), y, z) for z, y in prof]
        B.solid('ConcreteDark', a, b2)
    if L['env'] != 'village' and roofed:
        # entrances / vomitories at the back: dark openings
        for x in [(-half + 10 + k * 18) for k in range(int(st['len'] // 18))]:
            B.box('Windows', F(x, 2.2, depth + 0.85), (3.2, 4.4, 0.1), st['frame']['ry'])
    # roofs
    if st['roof'] == 'small':
        # a simple shed roof on posts at the front
        rh = top + 3.2
        B.box('RoofSheet', F(0, rh, depth / 2 - 0.3), (st['len'] + 1, 0.15, depth + 2.4), st['frame']['ry'])
        for x in [(-half + k * 9.2) for k in range(int(st['len'] // 9.2) + 1)]:
            B.box('Metal', F(x, rh / 2, -0.6), (0.18, rh, 0.18), st['frame']['ry'])
    elif st['roof'] in ('cantilever', 'full'):
        roofD = depth * (0.95 if st['roof'] == 'full' else 0.82) + (4 if st['roof'] == 'full' else 0)
        y0 = top + 5.5; tilt = 0.07
        zf = depth + 0.4 - roofD; yf = y0 + math.tan(tilt) * roofD
        extra = 6 if st['roof'] == 'full' else 1
        # roof plate (top and underside), front fascia with the light strip
        pts_b = [F(-half - extra, y0, depth + 0.4), F(half + extra, y0, depth + 0.4), F(half + extra, yf, zf), F(-half - extra, yf, zf)]
        pts_t = [(p[0], p[1] + 0.35, p[2]) for p in pts_b]
        B.solid('RoofSheet', pts_b, pts_t)
        B.box('Metal', F(0, yf - 0.4, zf), (st['len'] + 2 * extra, 1.3, 0.35), st['frame']['ry'])
        B.box('RoofLight', F(0, yf - 1.12, zf + 0.25), (st['len'] + 2 * extra - 2, 0.12, 0.22), st['frame']['ry'])
        # rear columns, rafters and ties
        n = max(2, int(st['len'] // 16) + 1)
        for k in range(n):
            x = -half + 4 + k * (st['len'] - 8) / (n - 1)
            B.box('Metal', F(x, (y0 + 0.4) / 2, depth + 1.0), (0.7, y0 + 0.4, 0.7), st['frame']['ry'])
            B.beam('Metal', F(x, y0 + 1.8, depth + 0.6), F(x, yf + 0.9, zf + 0.4), 0.35)
            B.beam('Metal', F(x, y0 + 0.2, depth + 0.6), F(x, yf - 0.1, zf + 0.4), 0.3)
            for f in (0.25, 0.5, 0.75):
                za = depth + 0.6 + (zf - depth) * f
                B.beam('Metal', F(x, y0 + 0.2 + (yf - y0) * f, za), F(x, y0 + 1.8 + (yf - y0 - 0.9) * f, za + 1.5), 0.12)

def build_corners(B, L):
    """Closed corners (levels 4 and 5): a stepped quarter between the two neighbouring stands, plus roof."""
    S = {s['side']: s for s in L['stands']}
    for sx, sz, a_side, b_side in ((-1, -1, 'W', 'N'), (1, -1, 'E', 'N'), (-1, 1, 'W', 'S'), (1, 1, 'E', 'S')):
        ns, es = S[b_side], S[a_side]
        cx = sx * (W / 2 + es['off']); cz = sz * (H / 2 + ns['off'])
        rows = min(ns['rows'], es['rows']); rise = ns['rise']; dep = ns['depth']; h0 = ns['h0']
        seg = 8
        for r in range(rows):
            y = h0 + r * rise; r0 = r * dep; r1 = (r + 1) * dep
            for k in range(seg):
                a0 = (math.pi / 2) * k / seg; a1 = (math.pi / 2) * (k + 1) / seg
                P = lambda rad, a, yy: (cx + sx * rad * math.cos(a), yy, cz + sz * rad * math.sin(a))
                bot = [P(r0, a0, 0), P(r1, a0, 0), P(r1, a1, 0), P(r0, a1, 0)]
                top = [P(r0, a0, y), P(r1, a0, y), P(r1, a1, y), P(r0, a1, y)]
                B.solid('SeatsCorner' if r % 5 else 'Steps', bot, top)
        # outer wall
        R = rows * dep + 0.6; top = h0 + rows * rise + (5 if L['stands'][0]['roof'] in ('cantilever', 'full') else 1.2)
        for k in range(seg):
            a0 = (math.pi / 2) * k / seg; a1 = (math.pi / 2) * (k + 1) / seg
            P = lambda rad, a, yy: (cx + sx * rad * math.cos(a), yy, cz + sz * rad * math.sin(a))
            B.solid('Facade', [P(R, a0, 0), P(R + 0.8, a0, 0), P(R + 0.8, a1, 0), P(R, a1, 0)], [P(R, a0, top), P(R + 0.8, a0, top), P(R + 0.8, a1, top), P(R, a1, top)])
            # roof over the corner
            y0 = top + 0.5
            B.solid('RoofSheet', [P(R * 0.15, a0, y0 + 1.2), P(R + 0.8, a0, y0), P(R + 0.8, a1, y0), P(R * 0.15, a1, y0 + 1.2)],
                    [P(R * 0.15, a0, y0 + 1.55), P(R + 0.8, a0, y0 + 0.35), P(R + 0.8, a1, y0 + 0.35), P(R * 0.15, a1, y0 + 1.55)])

# ------------------------------------------------------------------ floodlights (structure only; the game adds the lamps)
def build_lights(B, L):
    lt = L['lights']
    for (x, z) in lt['at']:
        if lt['type'] == 'pole':
            B.cyl('Steel', (x, 0, z), lt['h'], 0.28, 0.16, 8)
            B.box('Metal', (x, lt['h'] + 0.2, z), (2.6, 0.18, 0.18), 0)
        elif lt['type'] == 'tower':
            h = lt['h']; b0 = 2.4; b1 = 0.8
            legs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            P = lambda sx, sz, f: (x + sx * (b0 + (b1 - b0) * f), h * f, z + sz * (b0 + (b1 - b0) * f))
            for sx, sz in legs: B.beam('Steel', P(sx, sz, 0), P(sx, sz, 1), 0.28)
            nseg = int(h // 4)
            for i in range(nseg):
                f0, f1 = i / nseg, (i + 1) / nseg
                for k in range(4):
                    a, b2 = legs[k], legs[(k + 1) % 4]
                    B.beam('Steel', P(a[0], a[1], f0), P(b2[0], b2[1], f1), 0.1)
                    B.beam('Steel', P(a[0], a[1], f1), P(b2[0], b2[1], f1), 0.1)
            # platform under the lamp head
            B.box('Metal', (x, h + 0.1, z), (3.4, 0.25, 3.4), 0)
            B.cyl('Concrete', (x, -0.1, z), 0.6, 3.4, 3.4, 4)

# ------------------------------------------------------------------ surroundings
def house(B, x, z, ry, w, d, h, rnd):
    wall = rnd.choice(['Plaster', 'Plaster2', 'Brick', 'Plaster'])
    B.box(wall, (x, h / 2, z), (w, h, d), ry)
    cs, sn = math.cos(ry), math.sin(ry)
    R = lambda lx, lz, y: (x + lx * cs + lz * sn, y, z - lx * sn + lz * cs)
    rh = h + d * 0.35
    # pitched roof
    for s in (-1, 1):
        B.solid('RoofTile', [R(-w / 2 - 0.3, s * (d / 2 + 0.3), h - 0.05), R(w / 2 + 0.3, s * (d / 2 + 0.3), h - 0.05), R(w / 2 + 0.3, 0, rh - 0.05), R(-w / 2 - 0.3, 0, rh - 0.05)],
                [R(-w / 2 - 0.3, s * (d / 2 + 0.3), h + 0.1), R(w / 2 + 0.3, s * (d / 2 + 0.3), h + 0.1), R(w / 2 + 0.3, 0, rh + 0.1), R(-w / 2 - 0.3, 0, rh + 0.1)])
    for s in (-1, 1):
        B.solid(wall, [R(s * w / 2, -d / 2, h), R(s * w / 2, d / 2, h), R(s * w / 2, 0, rh)], [R(s * (w / 2 - 0.01), -d / 2, h), R(s * (w / 2 - 0.01), d / 2, h), R(s * (w / 2 - 0.01), 0, rh)])
    # windows
    for s in (-1, 1):
        for k in range(max(1, int(w // 3))):
            lx = -w / 2 + 1.5 + k * 3
            if lx > w / 2 - 1: break
            B.box('Windows', R(lx, s * (d / 2 + 0.03), h * 0.6), (1.1, 1.2, 0.06), ry)

def tree(B, x, z, s, rnd):
    B.cyl('Trunk', (x, 0, z), 2.2 * s, 0.25 * s, 0.18 * s, 6)
    m = rnd.choice(['Tree', 'Tree2'])
    if rnd.random() < 0.5:
        B.cyl(m, (x, 1.8 * s, z), 6.5 * s, 2.4 * s, 0.05, 7)       # conifer
    else:
        B.cyl(m, (x, 2.0 * s, z), 2.2 * s, 2.0 * s, 2.6 * s, 7)    # broadleaf: two stacked frustums
        B.cyl(m, (x, 4.2 * s, z), 2.2 * s, 2.6 * s, 0.6 * s, 7)

def block(B, x, z, ry, w, d, h):
    B.box('Facade', (x, h / 2, z), (w, h, d), ry)
    cs, sn = math.cos(ry), math.sin(ry)
    R = lambda lx, lz, y: (x + lx * cs + lz * sn, y, z - lx * sn + lz * cs)
    # window bands on the four faces (the game lights them at night)
    floors = int(h // 3.2)
    for f in range(1, floors):
        y = f * 3.2 + 0.4
        for s in (-1, 1):
            B.box('Windows', R(0, s * (d / 2 + 0.04), y), (w - 1.2, 1.4, 0.08), ry)
            B.box('Windows', R(s * (w / 2 + 0.04), 0, y), (0.08, 1.4, d - 1.2), ry)

def build_env(B, L, rnd):
    env = L['env']
    # ground around the stadium
    B.box('Ground' if env != 'city' else 'Asphalt', (0, -0.08, 0), (700, 0.1, 700))
    reach = max(s['off'] + s['depth2'] for s in L['stands']) + 8
    # hard standing / concourse right around the stands
    B.box('Gravel' if env == 'village' else 'Asphalt', (0, -0.04, 0), (W + 2 * reach + 20, 0.06, H + 2 * reach + 20))
    if env in ('village', 'town'):
        # perimeter wall around the ground
        R0x, R0z = W / 2 + reach + 8, H / 2 + reach + 8
        for (a, b2) in (((-R0x, -R0z), (R0x, -R0z)), ((R0x, -R0z), (R0x, R0z)), ((R0x, R0z), (-R0x, R0z)), ((-R0x, R0z), (-R0x, -R0z))):
            mid = ((a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2); ln = math.hypot(b2[0] - a[0], b2[1] - a[1]); ry = math.atan2(-(b2[1] - a[1]), b2[0] - a[0])
            B.box('Plaster2' if env == 'village' else 'Concrete', (mid[0], 1.25, mid[1]), (ln, 2.5, 0.35), ry)
        # pitchside rail (small grounds): low green fence around the pitch
        for (a, b2) in (((-W / 2 - 3, -H / 2 - 2.5), (W / 2 + 3, -H / 2 - 2.5)), ((-W / 2 - 3, H / 2 + 2.5), (W / 2 + 3, H / 2 + 2.5))):
            if env == 'village':
                mid = ((a[0] + b2[0]) / 2, a[1]); ln = b2[0] - a[0]
                B.box('Fence', (mid[0], 1.0, mid[1]), (ln, 0.08, 0.08)); B.box('Fence', (mid[0], 0.5, mid[1]), (ln, 0.06, 0.06))
                for k in range(int(ln // 2.5) + 1): B.box('Fence', (a[0] + k * 2.5, 0.5, a[1]), (0.07, 1.0, 0.07))
        # clubhouse near the main stand (small grounds)
        if env == 'village':
            B.box('Plaster2', (-W / 2 - 4, 2.0, -H / 2 - 16), (18, 4.0, 8)); B.box('RoofTile', (-W / 2 - 4, 4.15, -H / 2 - 16), (19, 0.3, 9))
            B.box('Windows', (-W / 2 - 4, 2.2, -H / 2 - 11.95), (12, 1.3, 0.1))
        n_h = 46 if env == 'village' else 70
        placed = []
        for i in range(n_h):
            for _ in range(20):
                ang = rnd.random() * 2 * math.pi; rad = rnd.uniform(R0x + 14, R0x + 120 if env == 'village' else R0x + 160)
                x, z = math.cos(ang) * rad * 1.05, math.sin(ang) * rad * 0.85
                if abs(x) < R0x + 10 and abs(z) < R0z + 10: continue
                if all((x - px) ** 2 + (z - pz) ** 2 > 220 for px, pz in placed): break
            placed.append((x, z))
            if env == 'town' and rnd.random() < 0.35: block(B, x, z, rnd.uniform(0, math.pi), rnd.uniform(14, 22), rnd.uniform(10, 14), rnd.choice([9.6, 12.8, 16, 19.2]))
            else: house(B, x, z, rnd.uniform(0, math.pi), rnd.uniform(7, 11), rnd.uniform(6, 9), rnd.uniform(3, 6.5), rnd)
        n_t = 140 if env == 'village' else 90
        for i in range(n_t):
            ang = rnd.random() * 2 * math.pi; rad = rnd.uniform(R0x + 4, R0x + 140)
            x, z = math.cos(ang) * rad * 1.05, math.sin(ang) * rad * 0.85
            if abs(x) < R0x + 4 and abs(z) < R0z + 4: continue
            if any((x - px) ** 2 + (z - pz) ** 2 < 60 for px, pz in placed): continue
            tree(B, x, z, rnd.uniform(0.8, 1.5), rnd)
    else:
        # city: car parks with lines, then towers of offices and flats further away
        for i in range(60):
            ang = rnd.random() * 2 * math.pi; rad = rnd.uniform(150, 320)
            x, z = math.cos(ang) * rad * 1.1, math.sin(ang) * rad * 0.9
            block(B, x, z, rnd.uniform(0, math.pi), rnd.uniform(16, 30), rnd.uniform(14, 24), rnd.choice([16, 22.4, 28.8, 35.2, 44.8, 57.6, 70.4]))
        for i in range(50):
            ang = rnd.random() * 2 * math.pi; rad = rnd.uniform(115, 145)
            tree(B, math.cos(ang) * rad * 1.1, math.sin(ang) * rad * 0.9, rnd.uniform(1.0, 1.4), rnd)

# ------------------------------------------------------------------ one level
def build_level(n):
    L = LAYOUTS[str(n)]
    coll = bpy.data.collections.get('Stadium')
    if coll:
        for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    else:
        coll = bpy.data.collections.new('Stadium'); bpy.context.scene.collection.children.link(coll)
    rnd = random.Random(1000 + n)
    B = Builder()
    for st in L['stands']: build_stand(B, st, L)
    if L['corners']: build_corners(B, L)
    build_lights(B, L)
    build_env(B, L, rnd)
    objs = B.finish(coll)
    return coll, objs

def export_level(n):
    coll, objs = build_level(n)
    for o in bpy.context.selected_objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    path = os.path.join(OUT, f'stadium_{n}.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=False, export_skins=False,
                              export_materials='EXPORT', export_yup=True, export_apply=True)
    tris = sum(len(o.data.polygons) for o in objs)
    return {'level': n, 'meshes': len(objs), 'faces': tris, 'size': os.path.getsize(path)}
