# Builds the story world's characters from boards 6 to 9 and writes them as glTF.
#
#   blender --background --factory-startup --python scripts/arena_characters.py
#
# Writes public/arena/story/arcie.glb and people.glb. Characters face -Y here,
# which is +Z in the game.

import math
import os

import bpy
from mathutils import Matrix, Quaternion, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'arena', 'story')
FPS = 50
TAU = math.pi * 2


def rgb(hexa):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return tuple(lin(int(hexa[i:i + 2], 16)) for i in (1, 3, 5)) + (1.0,)


# --- Geometry -----------------------------------------------------------------

class Body:
    """Vertices, faces, a colour per face and bone weights per vertex."""

    def __init__(self):
        self.verts, self.faces, self.colours, self.weights = [], [], [], []
        self.mouth = []  # (vertex index, how far it drops when the mouth opens)

    def add(self, verts, faces, colour, weight):
        base = len(self.verts)
        for v in verts:
            v = Vector(v)
            self.verts.append(v)
            self.weights.append(weight(v) if callable(weight) else {weight: 1.0})
        for f in faces:
            self.faces.append([base + i for i in f])
            self.colours.append(rgb(colour))
        return range(base, len(self.verts))

    def loft(self, rings, colour, weight, sides=12, caps=True):
        """Skin a tube over rings of (centre, radius x, radius y, axis)."""
        verts, faces = [], []
        for centre, rx, ry, axis in rings:
            axis = Vector(axis).normalized()
            across = Vector((1, 0, 0)) if abs(axis.x) < 0.9 else Vector((0, 1, 0))
            u = (across - axis * across.dot(axis)).normalized()
            w = axis.cross(u)
            for i in range(sides):
                a = TAU * i / sides
                verts.append(Vector(centre) + u * math.cos(a) * rx + w * math.sin(a) * ry)
        for r in range(len(rings) - 1):
            for i in range(sides):
                a, b = r * sides + i, r * sides + (i + 1) % sides
                faces.append([a, b, b + sides, a + sides])
        if caps:
            faces.append([i for i in range(sides)][::-1])
            faces.append([(len(rings) - 1) * sides + i for i in range(sides)])
        return self.add(verts, faces, colour, weight)

    def limb(self, a, b, radii, colour, weight, sides=8, rings=6):
        """A tube from a to b whose radius follows `radii`, rounded at both ends."""
        a, b = Vector(a), Vector(b)
        axis = b - a

        def radius(t):
            x = t * (len(radii) - 1)
            i = min(int(x), len(radii) - 2)
            return radii[i] + (radii[i + 1] - radii[i]) * (x - i)

        d = axis.normalized()
        out = [(a - d * radius(0) * 0.7, radius(0) * 0.45, radius(0) * 0.45, axis)]
        out += [(a + axis * (i / (rings - 1)), radius(i / (rings - 1)), radius(i / (rings - 1)), axis) for i in range(rings)]
        out.append((b + d * radius(1) * 0.7, radius(1) * 0.45, radius(1) * 0.45, axis))
        return self.loft(out, colour, weight, sides)

    def ball(self, centre, size, colour, weight, sides=9, rings=6):
        verts, faces = [], []
        for r in range(rings + 1):
            p = -math.pi / 2 + math.pi * r / rings
            for i in range(sides):
                a = TAU * i / sides
                verts.append(Vector(centre) + Vector((math.cos(a) * math.cos(p) * size[0], math.sin(a) * math.cos(p) * size[1], math.sin(p) * size[2])))
        for r in range(rings):
            for i in range(sides):
                a, b = r * sides + i, r * sides + (i + 1) % sides
                faces.append([a, b, b + sides, a + sides])
        return self.add(verts, faces, colour, weight)

    def block(self, centre, size, colour, weight, bevel=0.012, turn=None, segments=1):
        """A box with chamfered edges, so it catches the light softly."""
        import bmesh

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        b = min(bevel, min(size) * 0.45)
        if b > 0.001:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=segments, affect='EDGES', profile=0.5)
        bm.verts.index_update()
        m = turn or Matrix.Identity(3)
        verts = [Vector(centre) + m @ v.co for v in bm.verts]
        faces = [[v.index for v in f.verts] for f in bm.faces]
        bm.free()
        return self.add(verts, faces, colour, weight)

    def build(self, name, armature, material):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        mesh.update()
        colour = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        i = 0
        for f, poly in enumerate(mesh.polygons):
            poly.use_smooth = True
            for _ in poly.loop_indices:
                colour.data[i].color = self.colours[f]
                i += 1
        mesh.color_attributes.active_color = colour
        mesh.set_sharp_from_angle(angle=math.radians(50))
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        groups = {}
        for v, weights in enumerate(self.weights):
            for bone, w in weights.items():
                if w <= 0.001:
                    continue
                if bone not in groups:
                    groups[bone] = obj.vertex_groups.new(name=bone)
                groups[bone].add([v], w, 'REPLACE')
        if self.mouth:
            obj.shape_key_add(name='Basis')
            open_ = obj.shape_key_add(name='talk')
            for v, drop in self.mouth:
                open_.data[v].co.z += drop
        obj.parent = armature
        obj.modifiers.new('rig', 'ARMATURE').object = armature
        return obj


def along(a, b, joints, soft=0.06):
    """Weights for a limb from a to b that bends at `joints`: [(t, bone before, bone after)]."""
    a, b = Vector(a), Vector(b)
    axis = b - a
    length = axis.length

    def weight(v):
        t = (v - a).dot(axis) / (length * length)
        bone = joints[0][1]
        for at, before, after in joints:
            k = min(1, max(0, ((t - at) * length + soft) / (2 * soft)))
            if k >= 1:
                bone = after
            elif k > 0:
                return {before: 1 - k, after: k}
        return {bone: 1.0}

    return weight


def material():
    m = bpy.data.materials.new('cloth')
    m.use_nodes = True
    nodes = m.node_tree.nodes
    bsdf = nodes['Principled BSDF']
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Color'
    m.node_tree.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.7
    bsdf.inputs['Metallic'].default_value = 0.0
    return m


# --- Rigs and movement --------------------------------------------------------

def rig(name, bones):
    """bones: [(name, parent, head, tail)]"""
    data = bpy.data.armatures.new(name)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    for bone, parent, head, tail in bones:
        e = data.edit_bones.new(bone)
        e.head, e.tail = head, tail
        if parent:
            e.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for p in obj.pose.bones:
        p.rotation_mode = 'QUATERNION'
    return obj


def turn(x=0, y=0, z=0):
    return (Matrix.Rotation(z, 3, 'Z') @ Matrix.Rotation(y, 3, 'Y') @ Matrix.Rotation(x, 3, 'X')).to_quaternion()


def clip(armature, name, seconds, pose, keys):
    """Keys `pose(p)` for p from 0 to 1. A pose is {bone: (rotation in model axes, move)}."""
    action = bpy.data.actions.new(name)
    armature.animation_data_create()
    armature.animation_data.action = action
    frames = round(seconds * FPS)
    previous = {}
    for k in range(keys + 1):
        p = k / keys
        frame = round(p * frames)
        for bone, (rotation, move) in pose(p % 1 if k < keys else 0).items():
            pb = armature.pose.bones[bone]
            rest = pb.bone.matrix_local.to_quaternion()
            q = rest.inverted() @ rotation @ rest
            if bone in previous:
                q.make_compatible(previous[bone])
            previous[bone] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=frame)
            if move is not None:
                pb.location = rest.inverted() @ Vector(move)
                pb.keyframe_insert('location', frame=frame)
    armature.animation_data.action = None
    for pb in armature.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = (0, 0, 0)
    track = armature.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, action).name = name
    track.mute = True


def still(rotation=None):
    return (rotation or Quaternion(), None)


def export(path, objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_animation_mode='NLA_TRACKS',
        export_vertex_color='ACTIVE',
        export_morph_normal=False,
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print('WROTE', path, os.path.getsize(path), 'bytes')


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS


# --- Arcie --------------------------------------------------------------------
# Board 7: 1.05 m to the antenna tips; the set is 0.62 x 0.42 x 0.50.

def arcie():
    fresh()
    bones = [('root', None, (0, 0, 0), (0, 0, 0.1)), ('body', 'root', (0, 0, 0.34), (0, 0, 0.62))]
    for s, x in (('L', 1), ('R', -1)):
        bones += [
            (f'ant.{s}', 'body', (x * 0.025, 0, 0.865), (x * 0.16, 0, 1.04)),
            (f'arm_up.{s}', 'body', (x * 0.31, 0, 0.6), (x * 0.43, -0.01, 0.53)),
            (f'arm_low.{s}', f'arm_up.{s}', (x * 0.43, -0.01, 0.53), (x * 0.47, -0.03, 0.4)),
            (f'hand.{s}', f'arm_low.{s}', (x * 0.47, -0.03, 0.4), (x * 0.475, -0.035, 0.32)),
            (f'leg_up.{s}', 'root', (x * 0.15, 0, 0.36), (x * 0.155, -0.01, 0.21)),
            (f'leg_low.{s}', f'leg_up.{s}', (x * 0.155, -0.01, 0.21), (x * 0.16, 0, 0.065)),
            (f'foot.{s}', f'leg_low.{s}', (x * 0.16, 0, 0.065), (x * 0.16, -0.12, 0.04)),
        ]
    armature = rig('arcie_rig', bones)
    b = Body()
    # The set: a gold back behind a yellow front, a pale lip along the top.
    b.block((0.0, 0.055, 0.615), (0.59, 0.31, 0.47), '#D99A2A', 'body', bevel=0.11, segments=3)
    b.block((0.0, -0.10, 0.61), (0.62, 0.22, 0.50), '#FFCF4A', 'body', bevel=0.09, segments=3)
    b.block((0.0, -0.10, 0.852), (0.44, 0.17, 0.016), '#FFE68F', 'body', bevel=0.007)
    b.block((0.0, -0.08, 0.372), (0.46, 0.18, 0.02), '#8E6216', 'body', bevel=0.008)
    # Screen surround; the face itself is drawn in the game.
    b.block((-0.075, -0.212, 0.61), (0.43, 0.02, 0.40), '#140D08', 'body', bevel=0.05, segments=3)
    for z in (0.71, 0.60):
        b.limb((0.225, -0.205, z), (0.225, -0.235, z), [0.04, 0.036], '#5A3E2E', 'body', sides=14, rings=3)
        b.block((0.225, -0.252, z), (0.01, 0.006, 0.046), '#FFD4B0', 'body', bevel=0.002)
    for z in (0.50, 0.47, 0.44):
        b.block((0.225, -0.212, z), (0.10, 0.012, 0.012), '#8E6216', 'body', bevel=0.004)
    # The back panel with its vents and screws.
    b.block((0.0, 0.213, 0.62), (0.40, 0.014, 0.30), '#C98D22', 'body', bevel=0.04)
    for x in (-0.085, 0.085):
        for z in (0.70, 0.66, 0.62, 0.58):
            b.block((x, 0.223, z), (0.13, 0.008, 0.018), '#8E6216', 'body', bevel=0.006)
    b.block((0.0, 0.223, 0.515), (0.16, 0.008, 0.03), '#FFE68F', 'body', bevel=0.006)
    for x in (-0.25, 0.25):
        for z in (0.43, 0.80):
            b.ball((x, 0.208, z), (0.014, 0.008, 0.014), '#8E6216', 'body', 8, 4)
    b.ball((0, 0, 0.862), (0.075, 0.075, 0.032), '#5A3E2E', 'body')
    for s, x in (('L', 1), ('R', -1)):
        b.limb((x * 0.025, 0, 0.87), (x * 0.158, 0, 1.03), [0.008, 0.006], '#5A3E2E', f'ant.{s}', sides=6, rings=4)
        b.ball((x * 0.16, 0, 1.033), (0.022, 0.022, 0.022), '#FFB08A', f'ant.{s}', 10, 6)
        # Noodle arms and legs that bend smoothly, gloves and boots.
        shoulder, elbow, wrist = Vector((x * 0.30, 0, 0.60)), Vector((x * 0.43, -0.01, 0.53)), Vector((x * 0.47, -0.03, 0.40))
        b.limb(shoulder, elbow, [0.027, 0.023], '#E9AE35', along(shoulder, wrist, [(0.5, f'arm_up.{s}', f'arm_low.{s}')], 0.04), rings=7)
        b.limb(elbow, wrist, [0.023, 0.021], '#E9AE35', along(shoulder, wrist, [(0.5, f'arm_up.{s}', f'arm_low.{s}')], 0.04), rings=7)
        b.ball((x * 0.473, -0.033, 0.372), (0.053, 0.05, 0.055), '#F6E3C4', f'hand.{s}')
        b.ball((x * 0.435, -0.048, 0.385), (0.022, 0.022, 0.03), '#F6E3C4', f'hand.{s}', 8, 6)
        b.limb((x * 0.47, -0.031, 0.408), (x * 0.47, -0.033, 0.39), [0.034, 0.036], '#FFE68F', f'hand.{s}', sides=10, rings=3)
        hip, knee, ankle = Vector((x * 0.15, 0, 0.38)), Vector((x * 0.155, -0.01, 0.21)), Vector((x * 0.16, 0, 0.07))
        b.limb(hip, ankle, [0.033, 0.026, 0.025], '#E9AE35', along(hip, ankle, [(0.53, f'leg_up.{s}', f'leg_low.{s}')], 0.04), rings=9)
        b.ball((x * 0.16, -0.035, 0.047), (0.068, 0.105, 0.047), '#8E624A', f'foot.{s}', 14, 8)
        b.block((x * 0.16, -0.035, 0.012), (0.125, 0.19, 0.022), '#5A3E2E', f'foot.{s}', bevel=0.01)
    mesh = b.build('arcie', armature, material())

    def walk(p):
        a = TAU * p
        pose = {'root': (Quaternion(), None)}
        # Quick waddle: 6 cm of bob, rocking side to side and leaning into the step.
        pose['body'] = (turn(x=0.09 + 0.05 * math.sin(2 * a), y=0.09 * math.sin(a)), (0, 0, -0.03 * math.sin(2 * a)))
        for s, q in (('L', 0.0), ('R', math.pi)):
            swing = math.cos(a + q)
            lift = max(0.0, -math.sin(a + q))
            pose[f'leg_up.{s}'] = still(turn(x=-0.62 * swing - 0.35 * lift))
            pose[f'leg_low.{s}'] = still(turn(x=1.0 * lift))
            pose[f'foot.{s}'] = still(turn(x=0.62 * swing - 0.55 * lift))
            side = 1 if s == 'L' else -1
            pose[f'arm_up.{s}'] = still(turn(x=0.5 * swing, y=-side * 0.12))
            pose[f'arm_low.{s}'] = still(turn(x=-0.25 - 0.2 * math.sin(a + q)))
            pose[f'ant.{s}'] = still(turn(x=0.16 * math.sin(2 * a - 0.9), y=0.07 * math.sin(a - 0.6) ))
        return pose

    def rest(p, extra=None):
        a = TAU * p
        breathe = math.sin(a)
        pose = {
            'body': (turn(y=0.012 * math.sin(a)), (0, 0, 0.012 * breathe)),
        }
        for s, side in (('L', 1), ('R', -1)):
            pose[f'arm_up.{s}'] = still(turn(y=-side * 0.05 * breathe))
            pose[f'arm_low.{s}'] = still()
            pose[f'hand.{s}'] = still()
            pose[f'ant.{s}'] = still(turn(y=side * 0.06 * math.sin(a * 2 + side)))
            for part in ('leg_up', 'leg_low', 'foot'):
                pose[f'{part}.{s}'] = still()
        return pose

    def wave(p):
        a = TAU * p
        pose = rest(p)
        pose['arm_up.R'] = still(turn(y=1.55))
        pose['arm_low.R'] = still(turn(y=1.15 + 0.35 * math.sin(2 * a)))
        pose['hand.R'] = still(turn(y=0.3 * math.sin(2 * a - 0.5)))
        pose['body'] = (turn(y=0.05 * math.sin(a)), (0, 0, 0.01 * math.sin(2 * a)))
        return pose

    def talk(p):
        a = TAU * p
        pose = rest(p)
        pose['body'] = (turn(x=0.045 * math.sin(2 * a), z=0.06 * math.sin(a)), (0, 0, 0.014 * abs(math.sin(2 * a))))
        pose['arm_up.R'] = still(turn(x=-0.5 - 0.15 * math.sin(2 * a), y=0.45))
        pose['arm_low.R'] = still(turn(x=-0.9 + 0.3 * math.sin(2 * a)))
        return pose

    def cheer(p):
        a = TAU * p
        hop = abs(math.sin(a))
        pose = {'body': (turn(y=0.1 * math.sin(a)), (0, 0, 0.2 * hop - 0.03))}
        for s, side in (('L', 1), ('R', -1)):
            pose[f'arm_up.{s}'] = still(turn(y=-side * 2.2))
            pose[f'arm_low.{s}'] = still(turn(y=-side * (0.35 + 0.3 * math.sin(2 * a))))
            pose[f'hand.{s}'] = still()
            pose[f'ant.{s}'] = still(turn(y=side * 0.25 * math.cos(2 * a)))
            pose[f'leg_up.{s}'] = (turn(x=-0.3 * hop), (0, 0, 0.2 * hop - 0.03))
            pose[f'leg_low.{s}'] = still(turn(x=0.6 * hop))
            pose[f'foot.{s}'] = still(turn(x=-0.3 * hop))
        return pose

    clip(armature, 'idle', 2.6, rest, 16)
    clip(armature, 'walk', 0.56, walk, 16)
    clip(armature, 'wave', 1.0, wave, 20)
    clip(armature, 'talk', 1.4, talk, 20)
    clip(armature, 'cheer', 0.9, cheer, 18)
    export(os.path.join(OUT, 'arcie.glb'), [armature, mesh])
    print('TRIANGLES arcie', sum(len(f) - 2 for f in b.faces))


# --- People -------------------------------------------------------------------
# One 22-bone skeleton for every human, you included.

def human_bones():
    bones = [
        ('root', None, (0, 0, 0), (0, 0, 0.1)),
        ('hips', 'root', (0, 0, 0.93), (0, 0, 1.03)),
        ('spine', 'hips', (0, 0, 1.03), (0, 0, 1.2)),
        ('chest', 'spine', (0, 0, 1.2), (0, 0, 1.44)),
        ('neck', 'chest', (0, 0, 1.44), (0, 0, 1.53)),
        ('head', 'neck', (0, 0, 1.53), (0, 0, 1.78)),
    ]
    for s, x in (('L', 1), ('R', -1)):
        bones += [
            (f'shoulder.{s}', 'chest', (x * 0.05, 0, 1.41), (x * 0.19, 0, 1.40)),
            (f'upperarm.{s}', f'shoulder.{s}', (x * 0.215, 0, 1.39), (x * 0.245, 0, 1.11)),
            (f'forearm.{s}', f'upperarm.{s}', (x * 0.245, 0, 1.11), (x * 0.26, -0.01, 0.85)),
            (f'hand.{s}', f'forearm.{s}', (x * 0.26, -0.01, 0.85), (x * 0.265, -0.015, 0.75)),
            (f'thigh.{s}', 'hips', (x * 0.095, 0, 0.93), (x * 0.1, -0.008, 0.50)),
            (f'shin.{s}', f'thigh.{s}', (x * 0.1, -0.008, 0.50), (x * 0.1, 0, 0.085)),
            (f'foot.{s}', f'shin.{s}', (x * 0.1, 0, 0.085), (x * 0.1, -0.13, 0.035)),
            (f'toe.{s}', f'foot.{s}', (x * 0.1, -0.13, 0.035), (x * 0.1, -0.2, 0.03)),
        ]
    return bones


def trunk(b, colour, width=1.0, depth=1.0, top=1.45):
    """Hips to shoulders, bending smoothly through the spine."""
    weight = along((0, 0, 0.9), (0, 0, 1.45), [(0.3, 'hips', 'spine'), (0.6, 'spine', 'chest')], 0.07)
    rings = [(0.90, 0.135, 0.095), (0.96, 0.148, 0.105), (1.06, 0.135, 0.097), (1.17, 0.150, 0.108), (1.28, 0.172, 0.118), (1.37, 0.190, 0.112), (top - 0.02, 0.165, 0.095), (top + 0.02, 0.09, 0.07)]
    b.loft([((0, 0, z), rx * width, ry * depth, (0, 0, 1)) for z, rx, ry in rings], colour, weight, 14)


def legs(b, trousers, shoe, gloss='#C9C2B8', width=1.0):
    for s, x in (('L', 1), ('R', -1)):
        hip, ankle = Vector((x * 0.09, 0, 0.95)), Vector((x * 0.1, 0, 0.09))
        b.limb(hip, ankle, [0.086 * width, 0.062 * width, 0.047 * width], trousers, along(hip, ankle, [(0.52, f'thigh.{s}', f'shin.{s}')], 0.06), rings=10)
        foot = along((x * 0.1, 0.06, 0.05), (x * 0.1, -0.22, 0.05), [(0.68, f'foot.{s}', f'toe.{s}')], 0.02)
        b.ball((x * 0.1, -0.06, 0.055), (0.062, 0.135, 0.052), shoe, foot, 14, 8)
        b.block((x * 0.1, -0.06, 0.014), (0.118, 0.265, 0.026), '#0A0706', foot, bevel=0.012)
        b.ball((x * 0.085, -0.13, 0.094), (0.016, 0.038, 0.008), gloss, foot, 8, 4)


def arms(b, sleeve, cuff, skin, glove=None, fore=None, fingers=False):
    for s, x in (('L', 1), ('R', -1)):
        shoulder, elbow, wrist = Vector((x * 0.205, 0, 1.39)), Vector((x * 0.245, 0, 1.11)), Vector((x * 0.26, -0.01, 0.855))
        bend = along(shoulder, wrist, [(0.52, f'upperarm.{s}', f'forearm.{s}')], 0.05)

        def shoulder_weight(v, s=s, bend=bend):
            if v.z > 1.40:
                k = min(1, (v.z - 1.40) / 0.06)
                return {f'upperarm.{s}': 1 - k * 0.6, f'shoulder.{s}': k * 0.6}
            return bend(v)

        b.limb(shoulder, elbow, [0.064, 0.05], sleeve, shoulder_weight, rings=5)
        b.limb(elbow, wrist, [0.05, 0.038], fore or sleeve, bend, rings=5)
        b.limb((x * 0.259, -0.009, 0.87), (x * 0.261, -0.011, 0.84), [0.043, 0.043], cuff, f'forearm.{s}', rings=3)
        hand = glove or skin
        b.ball((x * 0.264, -0.012, 0.79), (0.03, 0.045, 0.055), hand, f'hand.{s}')
        b.ball((x * 0.245, -0.05, 0.805), (0.016, 0.016, 0.034), hand, f'hand.{s}', 8, 6)
        if fingers:
            for i, long in enumerate((0.062, 0.076, 0.072, 0.052)):
                y = -0.044 + i * 0.022
                b.limb((x * 0.264, y, 0.768), (x * 0.264, y * 1.15, 0.768 - long), [0.0115, 0.009], hand, f'hand.{s}', sides=6, rings=3)


def head(b, skin, mouth='#5E2A22', brow='#2A1D14'):
    b.limb((0, 0, 1.45), (0, 0, 1.53), [0.047, 0.044], skin, along((0, 0, 1.44), (0, 0, 1.56), [(0.55, 'neck', 'head')], 0.02), rings=4)
    b.ball((0, 0, 1.655), (0.13, 0.122, 0.14), skin, 'head', 14, 10)
    for x in (-1, 1):
        b.ball((x * 0.127, 0.008, 1.645), (0.02, 0.014, 0.03), skin, 'head', 8, 6)
        b.ball((x * 0.046, -0.114, 1.668), (0.021, 0.012, 0.025), '#F6EEDC', 'head', 10, 8)
        b.ball((x * 0.044, -0.126, 1.666), (0.012, 0.007, 0.015), '#1A0F08', 'head', 10, 8)
        b.ball((x * 0.04, -0.132, 1.673), (0.0035, 0.002, 0.004), '#FFFFFF', 'head', 6, 4)
        b.block((x * 0.047, -0.118, 1.704), (0.04, 0.012, 0.009), brow, 'head', bevel=0.004, turn=Matrix.Rotation(x * 0.14, 3, 'Y'))
        b.ball((x * 0.073, -0.096, 1.618), (0.02, 0.01, 0.014), '#C4795C', 'head', 8, 5)
    b.ball((0, -0.128, 1.63), (0.016, 0.018, 0.02), skin, 'head', 8, 6)
    lips = b.ball((0, -0.116, 1.59), (0.024, 0.01, 0.007), mouth, 'head', 10, 6)
    for v in lips:
        if b.verts[v].z < 1.5895:
            b.mouth.append((v, -0.022))


def hair(b, colour, style):
    if style == 'bald':
        b.ball((0, 0.035, 1.70), (0.138, 0.11, 0.10), colour, 'head', 12, 8)
    elif style == 'bun':
        b.ball((0, 0.02, 1.715), (0.14, 0.135, 0.095), colour, 'head', 12, 8)
        b.ball((0, 0.015, 1.83), (0.06, 0.06, 0.052), colour, 'head')
        b.limb((-0.075, -0.01, 1.815), (0.085, 0.02, 1.86), [0.008, 0.008], '#E0B45A', 'head', sides=6, rings=3)


def glasses(b, frame, cat=False):
    for x in (-1, 1):
        ring = []
        for i in range(11):
            a = TAU * i / 10
            ring.append(Vector((x * 0.048 + math.cos(a) * 0.033, -0.14, 1.667 + math.sin(a) * (0.022 if cat else 0.031))))
        for i in range(10):
            b.limb(ring[i], ring[i + 1], [0.004, 0.004], frame, 'head', sides=4, rings=2)
        if cat:
            b.block((x * 0.085, -0.135, 1.695), (0.022, 0.01, 0.014), frame, 'head', bevel=0.003, turn=Matrix.Rotation(-x * 0.6, 3, 'Y'))
    b.block((0, -0.14, 1.672), (0.032, 0.006, 0.006), frame, 'head', bevel=0.002)


def records_clerk(look):
    b = Body()
    skin, hair_colour, coat, sleeve, tie, trousers = look
    legs(b, trousers, '#17100C')
    trunk(b, coat)
    arms(b, sleeve, sleeve, skin)
    for x in (-1, 1):
        b.limb((x * 0.232, 0, 1.235), (x * 0.234, 0, 1.205), [0.064, 0.064], '#E0B45A', f'upperarm.{"L" if x > 0 else "R"}', rings=3)
    b.block((0, -0.108, 1.35), (0.09, 0.02, 0.17), sleeve, 'chest', bevel=0.008)
    for x in (-1, 1):
        b.ball((x * 0.033, -0.128, 1.435), (0.034, 0.012, 0.02), tie, 'chest', 8, 6)
    b.ball((0, -0.132, 1.435), (0.014, 0.012, 0.015), tie, 'chest', 8, 6)
    for z in (1.24, 1.15, 1.06):
        b.ball((0, -0.115 if z < 1.2 else -0.125, z), (0.012, 0.008, 0.012), '#E0B45A', 'spine', 8, 5)
    head(b, skin, brow=hair_colour)
    hair(b, hair_colour, 'bald')
    glasses(b, '#B8862A')
    b.ball((0, -0.128, 1.605), (0.045, 0.012, 0.012), hair_colour, 'head', 10, 6)
    # A file box, held in front.
    b.block((0, -0.27, 1.09), (0.34, 0.2, 0.22), '#E9D3A3', 'chest', bevel=0.014)
    b.block((0, -0.27, 1.19), (0.355, 0.215, 0.028), '#D4BC88', 'chest', bevel=0.008)
    b.block((0, -0.374, 1.10), (0.12, 0.006, 0.045), '#F4E8D0', 'chest', bevel=0.003)
    return b


def typist(look):
    b = Body()
    skin, hair_colour, cardigan, blouse, frame, trousers = look
    legs(b, trousers, '#3A2418', width=0.93)
    trunk(b, cardigan, width=0.94)
    arms(b, cardigan, cardigan, skin)
    b.block((0, -0.104, 1.29), (0.075, 0.025, 0.28), blouse, along((0, 0, 1.0), (0, 0, 1.45), [(0.44, 'spine', 'chest')]), bevel=0.01)
    b.ball((0, -0.125, 1.39), (0.016, 0.01, 0.02), '#E0B45A', 'chest', 8, 5)
    head(b, skin, mouth='#8A2F24', brow=hair_colour)
    hair(b, hair_colour, 'bun')
    glasses(b, frame, cat=True)
    b.block((0, -0.245, 1.14), (0.22, 0.022, 0.30), '#7A5638', 'chest', bevel=0.012)
    b.block((0, -0.26, 1.125), (0.18, 0.006, 0.24), '#F4E8D0', 'chest', bevel=0.002)
    for i in range(5):
        b.block((-0.01, -0.264, 1.20 - i * 0.036), (0.12 - (i % 2) * 0.025, 0.002, 0.008), '#8A7560', 'chest', bevel=0)
    b.block((0, -0.262, 1.28), (0.07, 0.014, 0.028), '#E0B45A', 'chest', bevel=0.006)
    return b


def runner(look):
    b = Body()
    skin, hair_colour, jacket, shirt, strap, trousers = look
    legs(b, trousers, '#3A2418')
    trunk(b, jacket)
    arms(b, jacket, shirt, skin)
    b.block((0, -0.108, 1.27), (0.07, 0.022, 0.34), shirt, along((0, 0, 1.0), (0, 0, 1.45), [(0.44, 'spine', 'chest')]), bevel=0.008)
    for i in range(9):
        t = i / 8
        b.block((0.13 - 0.29 * t, -0.13 - 0.01 * math.sin(math.pi * t), 1.40 - 0.42 * t), (0.038, 0.012, 0.072), strap, 'chest' if t < 0.45 else 'spine', bevel=0.004, turn=Matrix.Rotation(0.6, 3, 'Y'))
    b.block((-0.19, -0.075, 0.97), (0.14, 0.09, 0.15), strap, 'hips', bevel=0.025)
    for x in (-0.225, -0.185, -0.145):
        b.limb((x, -0.085, 1.02), (x, -0.085, 1.09), [0.018, 0.018], '#E0B45A', 'hips', sides=8, rings=3)
    head(b, skin, brow=hair_colour)
    b.ball((0, 0.02, 1.695), (0.137, 0.132, 0.092), hair_colour, 'head', 12, 8)
    b.ball((0, -0.008, 1.772), (0.148, 0.15, 0.052), '#4A3222', 'head', 16, 8)
    b.block((0, -0.135, 1.757), (0.17, 0.09, 0.018), '#3A2418', 'head', bevel=0.008)
    return b


def porter(look):
    b = Body()
    skin, hair_colour, coat, collar = look
    legs(b, '#2A1D14', '#0B0807', width=1.02)
    trunk(b, coat, width=1.14, depth=1.12)
    arms(b, coat, collar, skin, glove='#3A2418')

    def skirt(v):
        k = min(1, max(0, (0.98 - v.z) / 0.42))
        side = 'thigh.L' if v.x > 0 else 'thigh.R'
        share = k * min(1, abs(v.x) / 0.12) * 0.75
        return {'hips': 1 - share, side: share}

    rings = [(0.99, 0.162, 0.118), (0.86, 0.19, 0.135), (0.72, 0.205, 0.15), (0.57, 0.22, 0.162), (0.55, 0.205, 0.15)]
    b.loft([((0, 0, z), rx, ry, (0, 0, -1)) for z, rx, ry in rings], coat, skirt, 18, caps=False)
    for z in (1.33, 1.24, 1.15):
        b.loft([((0, 0, z + 0.008), 0.198 if z > 1.2 else 0.174, 0.136 if z > 1.2 else 0.123, (0, 0, 1)), ((0, 0, z - 0.008), 0.194 if z > 1.2 else 0.171, 0.133 if z > 1.2 else 0.121, (0, 0, 1))], '#2A1D14', 'chest' if z > 1.2 else 'spine', 18, caps=False)
    for x in (-0.055, 0.055):
        for z in (1.37, 1.28, 1.19, 1.10):
            b.ball((x, -0.135 if z > 1.15 else -0.122, z), (0.015, 0.01, 0.015), '#E0B45A', 'chest' if z > 1.2 else 'spine', 8, 5)
    b.loft([((0, 0, z), 0.168, 0.124, (0, 0, 1)) for z in (0.975, 1.015)], '#1A120B', 'hips', 18, caps=False)
    b.block((0, -0.128, 0.995), (0.065, 0.014, 0.05), '#E0B45A', 'hips', bevel=0.006)
    for s, x in (('L', 1), ('R', -1)):
        b.block((x * 0.19, 0, 1.425), (0.14, 0.17, 0.052), '#5A3E2E', f'shoulder.{s}', bevel=0.024)
    b.loft([((0, 0, 1.44), 0.092, 0.08, (0, 0, 1)), ((0, 0, 1.51), 0.064, 0.06, (0, 0, 1))], collar, 'chest', 14, caps=False)
    head(b, skin, brow=hair_colour)
    b.ball((0, 0.035, 1.675), (0.134, 0.115, 0.11), hair_colour, 'head', 14, 8)
    b.limb((0, 0, 1.745), (0, 0, 1.775), [0.14, 0.14], '#8A6216', 'head', sides=18, rings=3)
    b.loft([((0, 0, z), r, r, (0, 0, 1)) for z, r in ((1.775, 0.138), (1.81, 0.158), (1.85, 0.15), (1.862, 0.10))], '#2A1D14', 'head', 18)
    b.block((0, -0.145, 1.743), (0.2, 0.1, 0.016), '#140D08', 'head', bevel=0.007)
    b.limb((0, -0.152, 1.815), (0, -0.168, 1.815), [0.028, 0.028], '#E0B45A', 'head', sides=12, rings=2)
    b.block((0, -0.172, 1.815), (0.028, 0.004, 0.008), '#5E2A22', 'head', bevel=0.001)
    # The long brass stamp, in place of a weapon.
    b.limb((-0.305, -0.04, 0.12), (-0.305, -0.04, 1.62), [0.016, 0.016], '#E0B45A', 'hand.R', sides=8, rings=4)
    b.ball((-0.305, -0.04, 1.65), (0.042, 0.042, 0.042), '#E0B45A', 'hand.R')
    b.block((-0.305, -0.04, 0.085), (0.11, 0.11, 0.07), '#5E2A22', 'hand.R', bevel=0.016)
    return b


def you():
    """Your own body: no head, because you never see your face."""
    b = Body()
    jacket, shade, shirt, tie, stripe, trousers, shoe, brass, skin = '#6B4A32', '#4A3222', '#F2EDE4', '#3A2418', '#8E6A48', '#5A3E2B', '#141010', '#E0B45A', '#B67A55'
    legs(b, trousers, shoe)
    trunk(b, jacket, top=1.43)
    arms(b, jacket, shirt, skin, fingers=True)
    bend = along((0, 0, 0.9), (0, 0, 1.45), [(0.3, 'hips', 'spine'), (0.6, 'spine', 'chest')], 0.07)
    front = [(1.02, 0.105, 0.012), (1.12, 0.118, 0.03), (1.22, 0.128, 0.048), (1.32, 0.13, 0.066), (1.40, 0.116, 0.075)]
    # The shirt in the open front of the jacket, then the striped tie over it.
    for (z0, y0, w0), (z1, y1, w1) in zip(front, front[1:]):
        b.add([(-w0, -y0, z0), (w0, -y0, z0), (w1, -y1, z1), (-w1, -y1, z1)], [[0, 1, 2, 3]], shirt, bend)
        for side in (-1, 1):
            b.add([(side * w0, -y0 - 0.006, z0), (side * (w0 + 0.035), -y0 - 0.002, z0), (side * (w1 + 0.045), -y1 - 0.002, z1), (side * w1, -y1 - 0.006, z1)], [[0, 1, 2, 3] if side > 0 else [3, 2, 1, 0]], shade, bend)
    for i in range(14):
        z = 1.03 + i * 0.027
        y = 0.108 + min(i, 11) * 0.0022 + 0.012
        half = 0.028 - max(0, i - 11) * 0.004
        b.add([(-half, -y, z), (half, -y, z + 0.008), (half, -y - 0.0022, z + 0.035), (-half, -y - 0.0022, z + 0.027)], [[0, 1, 2, 3]], stripe if i % 3 == 1 else tie, bend)
    b.block((0, -0.146, 1.412), (0.05, 0.022, 0.04), tie, 'chest', bevel=0.01)
    b.block((0, -0.146, 1.21), (0.078, 0.008, 0.012), brass, 'spine', bevel=0.003)
    for side in (-1, 1):
        b.block((side * 0.1, -0.104, 1.04), (0.085, 0.016, 0.014), shade, 'spine', bevel=0.004)
        b.block((side * 0.1, -0.1, 1.0), (0.08, 0.012, 0.07), shade, 'hips', bevel=0.004)
    for z in (1.12, 1.02):
        b.ball((0.055, -0.132, z), (0.013, 0.008, 0.013), brass, 'spine', 8, 5)
    b.loft([((0, 0, z), 0.15, 0.11, (0, 0, 1)) for z in (0.935, 0.975)], '#1A120B', 'hips', 18, caps=False)
    b.block((0, -0.115, 0.955), (0.06, 0.012, 0.045), brass, 'hips', bevel=0.005)
    # Tipped for your own eyes: the belt stands forward of the collar, so the tie
    # faces you, and the legs stand forward, so your shoes show beyond it.
    for v in b.verts:
        if v.z >= 0.93 and abs(v.x) < 0.2:
            v.y -= max(0.0, 1.45 - v.z) * 0.2
        elif v.z < 0.93 and abs(v.x) < 0.2:
            v.y -= 0.104 + (0.93 - v.z) / 0.93 * 0.12
    return b


def holding(pose, p):
    """Both hands on something held at the waist."""
    for s, side in (('L', 1), ('R', -1)):
        pose[f'upperarm.{s}'] = still(turn(x=-0.22, y=side * 0.02))
        pose[f'forearm.{s}'] = still(turn(x=-1.32, z=-side * 0.28))
        pose[f'hand.{s}'] = still(turn(x=-0.1))


def walk_pose(stride, bob, arm, style):
    swing_leg = math.asin(stride / 2 / 0.86)

    def pose(p):
        a = TAU * p
        out = {
            'hips': (turn(z=0.07 * math.cos(a), y=0.025 * math.sin(a)), (0, 0, -bob / 2 * math.sin(2 * a) - 0.012)),
            'spine': still(turn(x=0.035)),
            'chest': still(turn(z=-0.11 * math.cos(a), x=0.012 * math.sin(2 * a))),
            'neck': still(turn(z=0.04 * math.cos(a))),
            'head': still(turn(x=-0.025 - 0.012 * math.sin(2 * a))),
        }
        for s, q, side in (('L', 0.0, 1), ('R', math.pi, -1)):
            c, sn = math.cos(a + q), math.sin(a + q)
            lift = max(0.0, -sn)
            knee = 1.05 * lift ** 1.3 + 0.16 * max(0.0, sn) * max(0.0, c)
            thigh = -swing_leg * c - 0.16 * lift
            out[f'thigh.{s}'] = still(turn(x=thigh))
            out[f'shin.{s}'] = still(turn(x=knee))
            out[f'foot.{s}'] = still(turn(x=-thigh - knee - 0.22 * max(0.0, c) * max(0.0, sn) + 0.3 * lift * c))
            out[f'toe.{s}'] = still(turn(x=-0.35 * max(0.0, -c) * max(0.0, sn + 0.3)))
            out[f'shoulder.{s}'] = still(turn(z=0.03 * c * side))
            out[f'upperarm.{s}'] = still(turn(x=arm * c, y=-side * 0.06))
            out[f'forearm.{s}'] = still(turn(x=-0.18 - 0.4 * max(0.0, -c) * (arm / 0.44)))
            out[f'hand.{s}'] = still()
        if style == 'hold':
            holding(out, p)
        return out

    return pose


def idle_pose(style):
    def pose(p):
        a = TAU * p
        out = {
            'hips': (turn(y=0.012 * math.sin(a)), (0.006 * math.sin(a), 0, 0)),
            'spine': still(turn(x=0.012 * math.sin(2 * a))),
            'chest': still(turn(x=-0.018 * math.sin(2 * a), y=-0.01 * math.sin(a))),
            'neck': still(),
            'head': still(turn(z=0.09 * math.sin(a), x=0.02 * math.sin(2 * a + 1))),
        }
        for s, side in (('L', 1), ('R', -1)):
            out[f'shoulder.{s}'] = still(turn(y=-side * 0.012 * math.sin(2 * a)))
            out[f'upperarm.{s}'] = still(turn(y=-side * (0.05 + 0.012 * math.sin(2 * a))))
            out[f'forearm.{s}'] = still(turn(x=-0.14))
            out[f'hand.{s}'] = still()
            for part in ('thigh', 'shin', 'foot', 'toe'):
                out[f'{part}.{s}'] = still()
        if style == 'hold':
            holding(out, p)
        if style == 'porter':
            out['upperarm.R'] = still(turn(y=0.1))
            out['forearm.R'] = still(turn(x=-0.3))
        return out

    return pose


def wave_pose(raise_y, forward):
    """Board 9: raise in 0.25 s, two waves of 18 degrees, lower."""

    def ease(t):
        return t * t * (3 - 2 * t)

    def pose(p):
        t = p * 1.1
        up = ease(min(1, t / 0.25)) * (1 - ease(min(1, max(0, (t - 0.85) / 0.25))))
        sway = math.radians(18) * math.sin((t - 0.25) / 0.6 * 2 * TAU) if 0.25 < t < 0.85 else 0
        return {
            'shoulder.R': still(turn(y=0.16 * up)),
            'upperarm.R': still(turn(x=-forward * up, y=raise_y * up + 0.06 * (1 - up))),
            'forearm.R': still(turn(y=(math.pi - raise_y - 0.35) * up + sway * up, x=-0.14 * (1 - up))),
            'hand.R': still(turn(y=sway * 0.6)),
        }

    return pose


def own_wave():
    """Your wave, held out where your eyes can see it: up, two sways, down."""

    def ease(t):
        return t * t * (3 - 2 * t)

    def pose(p):
        t = p * 1.1
        up = ease(min(1, t / 0.25)) * (1 - ease(min(1, max(0, (t - 0.85) / 0.25))))
        sway = math.radians(18) * math.sin((t - 0.25) / 0.6 * 2 * TAU) if 0.25 < t < 0.85 else 0
        reach, lift = -1.22 * up, -2.6 * up
        fore = turn(x=-reach) @ turn(y=sway) @ turn(x=lift)
        return {
            'shoulder.R': still(turn(y=0.1 * up)),
            'upperarm.R': still(turn(x=reach, y=-0.12 * up + 0.06 * (1 - up))),
            'forearm.R': still(fore),
            'hand.R': still(turn(z=1.45 * up)),
        }

    return pose


def people():
    fresh()
    armature = rig('person_rig', human_bones())
    cloth = material()
    meshes = []
    looks = [
        ('records_a', records_clerk(('#C9946A', '#C9C1B0', '#7A5638', '#F0E7D4', '#5E2A22', '#3B2A1E'))),
        ('records_b', records_clerk(('#8D5A3B', '#2A1D14', '#5E2A22', '#F0E7D4', '#3A2418', '#3B2A1E'))),
        ('typist_a', typist(('#A87150', '#1A120B', '#C9962E', '#F4F1EA', '#5E2A22', '#5E2A22'))),
        ('typist_b', typist(('#E0B48C', '#8A3A22', '#8A6848', '#F4F1EA', '#3A2418', '#3B2A1E'))),
        ('runner_a', runner(('#E0B48C', '#3A2418', '#5A3E2E', '#F4F1EA', '#8A3A2A', '#7A5638'))),
        ('porter_a', porter(('#8D5A3B', '#1A120B', '#4A3426', '#5E2A22'))),
        ('porter_b', porter(('#C9946A', '#3A2418', '#43301F', '#6B4426'))),
        ('porter_c', porter(('#E0B48C', '#6B4A33', '#553A28', '#5E2A22'))),
        ('you', you()),
    ]
    for name, body in looks:
        print('TRIANGLES', name, sum(len(f) - 2 for f in body.faces))
        meshes.append(body.build(name, armature, cloth))
    clip(armature, 'idle', 4.0, idle_pose('free'), 16)
    clip(armature, 'idle_hold', 4.0, idle_pose('hold'), 16)
    clip(armature, 'idle_porter', 4.0, idle_pose('porter'), 16)
    # Step length and time from board 9.
    clip(armature, 'walk', 1.0, walk_pose(0.70, 0.03, math.radians(25), 'free'), 16)
    clip(armature, 'walk_hold', 1.0, walk_pose(0.70, 0.03, 0.0, 'hold'), 16)
    clip(armature, 'walk_porter', 1.2, walk_pose(0.75, 0.02, math.radians(12), 'porter'), 16)
    clip(armature, 'wave', 1.1, wave_pose(1.75, 0.35), 22)
    clip(armature, 'wave_you', 1.1, own_wave(), 22)
    export(os.path.join(OUT, 'people.glb'), [armature] + meshes)


os.makedirs(OUT, exist_ok=True)
arcie()
people()
