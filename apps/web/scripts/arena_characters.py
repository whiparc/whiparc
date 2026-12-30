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

    def sit_pose(p):
        """On the edge of a desk: legs out and over, swinging a little."""
        a = TAU * p
        pose = rest(p)
        for s, side, q in (('L', 1, 0.0), ('R', -1, math.pi)):
            pose[f'leg_up.{s}'] = still(turn(x=-1.45, y=-side * 0.06))
            pose[f'leg_low.{s}'] = still(turn(x=1.35 + 0.28 * math.sin(a + q)))
            pose[f'foot.{s}'] = still(turn(x=0.1))
            pose[f'arm_up.{s}'] = still(turn(x=0.25, y=-side * 0.1))
        return pose

    def stand_up(p):
        """From the desk to the feet: a lean forward, a push, settle."""
        k = p * p * (3 - 2 * p) if p < 1 else 1.0
        push = math.sin(math.pi * min(1, p))
        a_pose, b_pose = sit_pose(0.0), rest(0.0)
        pose = {}
        for bone, (rotation, move) in b_pose.items():
            other = a_pose.get(bone, (Quaternion(), None))
            pose[bone] = (other[0].slerp(rotation, k), move)
        pose['body'] = (turn(x=0.35 * push), (0, -0.04 * push, 0.05 * push))
        for s, side in (('L', 1), ('R', -1)):
            pose[f'arm_up.{s}'] = still(turn(x=0.25 - 0.9 * push, y=-side * 0.2))
        return pose

    def point(p):
        a = TAU * p
        pose = rest(p)
        pose['body'] = (turn(z=-0.18, y=0.05), (0, 0, 0.008 * math.sin(a)))
        pose['arm_up.R'] = still(turn(y=0.95, z=0.55 + 0.06 * math.sin(2 * a)))
        pose['arm_low.R'] = still(turn(y=0.3 + 0.08 * math.sin(2 * a)))
        pose['hand.R'] = still(turn(y=0.2))
        pose['arm_up.L'] = still(turn(y=0.35))
        pose['arm_low.L'] = still(turn(y=-0.9, x=-0.3))
        return pose

    def lean(p):
        """An elbow on the counter, one foot crossed over the other."""
        a = TAU * p
        pose = rest(p)
        pose['body'] = (turn(y=-0.17), (-0.03, 0, 0.008 * math.sin(a)))
        pose['arm_up.L'] = still(turn(y=-0.45, x=-0.2))
        pose['arm_low.L'] = still(turn(x=-0.9))
        pose['arm_up.R'] = still(turn(y=-0.25))
        pose['arm_low.R'] = still(turn(y=-1.0, x=-0.2))
        pose['leg_up.R'] = still(turn(y=-0.3, x=-0.12))
        pose['leg_low.R'] = still(turn(y=-0.18, x=0.35))
        return pose

    def nod(p):
        """Small things he does while waiting: a look about and an antenna twitch."""
        a = TAU * p
        pose = rest(p)
        pose['body'] = (turn(z=0.28 * math.sin(a), x=0.05 * math.sin(2 * a)), (0, 0, 0.01 * math.sin(2 * a)))
        pose['ant.L'] = still(turn(y=0.3 * max(0, math.sin(3 * a))))
        pose['ant.R'] = still(turn(y=-0.3 * max(0, math.sin(3 * a + 2))))
        return pose

    clip(armature, 'sit', 2.4, sit_pose, 20)
    clip(armature, 'stand_up', 0.8, stand_up, 16)
    clip(armature, 'point', 2.0, point, 20)
    clip(armature, 'lean', 3.0, lean, 20)
    clip(armature, 'look', 3.6, nod, 24)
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


def surface(b, centre, rx, ry, rz, low, colour, weight, sides=22, rings=7, high=math.pi / 2):
    """A shell over an ellipsoid from a hairline, low(front) in metres above its
    centre, up to the crown. front runs from -1 (back of the head) to 1 (face)."""
    c = Vector(centre)
    verts, faces = [], []
    for i in range(sides):
        a = TAU * i / sides
        bottom = math.asin(max(-0.98, min(0.98, low(-math.sin(a)) / rz)))
        for r in range(rings + 1):
            p = bottom + (high - bottom) * r / rings
            verts.append(c + Vector((math.cos(a) * math.cos(p) * rx, math.sin(a) * math.cos(p) * ry, math.sin(p) * rz)))
    n = rings + 1
    for i in range(sides):
        j = (i + 1) % sides
        for r in range(rings):
            faces.append([i * n + r, j * n + r, j * n + r + 1, i * n + r + 1])
    return b.add(verts, faces, colour, weight)


def line(back, side, front):
    return lambda f: side + (front - side) * max(0.0, f) ** 1.5 + (back - side) * max(0.0, -f)


def shade(hexa, k):
    return '#' + ''.join(f'{max(0, min(255, round(int(hexa[i:i + 2], 16) * k))):02x}' for i in (1, 3, 5))


HEAD = Vector((0, 0, 1.672))


def face(b, skin, brow, lips):
    """A round head with a soft jaw, big glossy eyes, brows, nose and a smile."""
    b.limb((0, 0, 1.45), (0, 0, 1.55), [0.052, 0.048], skin, along((0, 0, 1.44), (0, 0, 1.57), [(0.55, 'neck', 'head')], 0.02), rings=4)
    jaw = [(-0.138, 0.048, 0.050, -0.030), (-0.118, 0.092, 0.092, -0.020), (-0.082, 0.124, 0.118, -0.010), (-0.035, 0.144, 0.136, -0.002), (0.02, 0.150, 0.146, 0.0), (0.078, 0.144, 0.142, 0.002), (0.128, 0.114, 0.114, 0.004), (0.158, 0.062, 0.062, 0.004)]
    b.loft([((0, y, HEAD.z + z), rx, ry, (0, 0, 1)) for z, rx, ry, y in jaw], skin, 'head', 22)
    for x in (-1, 1):
        b.ball((x * 0.148, 0.012, 1.655), (0.022, 0.018, 0.036), skin, 'head', 8, 6)
        b.ball((x * 0.052, -0.122, 1.676), (0.030, 0.022, 0.034), '#FBF4E6', 'head', 14, 10)
        b.ball((x * 0.050, -0.1415, 1.674), (0.019, 0.006, 0.022), '#6B3F22', 'head', 12, 8)
        b.ball((x * 0.050, -0.1465, 1.674), (0.0105, 0.003, 0.0125), '#140B06', 'head', 10, 6)
        b.ball((x * 0.044, -0.1495, 1.683), (0.0048, 0.002, 0.0055), '#FFFFFF', 'head', 6, 4)
        # The upper lid, and a brow lifted at the middle.
        b.limb((x * 0.022, -0.139, 1.701), (x * 0.052, -0.147, 1.711), [0.0045, 0.0055], shade(skin, 0.82), 'head', sides=6, rings=3)
        b.limb((x * 0.052, -0.147, 1.711), (x * 0.083, -0.134, 1.697), [0.0055, 0.004], shade(skin, 0.82), 'head', sides=6, rings=3)
        b.limb((x * 0.022, -0.141, 1.731), (x * 0.055, -0.147, 1.741), [0.0065, 0.0075], brow, 'head', sides=6, rings=3)
        b.limb((x * 0.055, -0.147, 1.741), (x * 0.088, -0.131, 1.729), [0.0075, 0.004], brow, 'head', sides=6, rings=3)
        b.ball((x * 0.092, -0.108, 1.628), (0.026, 0.014, 0.018), shade(skin, 0.95).replace(shade(skin, 0.95)[3:5], shade(skin, 0.80)[3:5]), 'head', 8, 5)
    b.ball((0, -0.146, 1.642), (0.021, 0.024, 0.021), shade(skin, 0.96), 'head', 10, 8)
    # A smile, with the lower lip dropping when they talk.
    pts = [Vector((x, -0.136 + 2.6 * x * x, 1.597 + 9.0 * x * x)) for x in (-0.040, -0.022, 0.0, 0.022, 0.040)]
    for p, q in zip(pts, pts[1:]):
        b.limb(p, q, [0.0048, 0.0048], lips, 'head', sides=5, rings=2)
    lower = b.ball((0, -0.131, 1.589), (0.024, 0.008, 0.008), shade(lips, 1.15), 'head', 10, 6)
    for v in lower:
        b.mouth.append((v, -0.02))


def hairdo(b, style, colour):
    c = (0, 0.008, 1.682)
    if style == 'bald':
        surface(b, c, 0.157, 0.155, 0.17, line(-0.075, -0.02, 0.2), colour, 'head', rings=3, high=0.25)
        return
    if style == 'bob':
        surface(b, c, 0.172, 0.168, 0.182, line(-0.12, -0.115, 0.098), colour, 'head', rings=9)
        return
    long = line(-0.09, -0.025, 0.1) if style in ('bun', 'pony') else line(-0.075, 0.0, 0.1)
    surface(b, c, 0.161, 0.159, 0.178, long, colour, 'head')
    if style == 'part':
        b.ball((0.028, -0.085, 1.822), (0.105, 0.075, 0.042), colour, 'head', 14, 8)
        b.ball((-0.085, -0.062, 1.808), (0.055, 0.06, 0.038), colour, 'head', 10, 6)
    if style == 'quiff':
        b.ball((0, -0.092, 1.835), (0.085, 0.07, 0.052), colour, 'head', 14, 8)
    if style == 'bun':
        b.ball((0, 0.085, 1.845), (0.075, 0.075, 0.066), colour, 'head', 12, 9)
    if style == 'pony':
        b.limb((0, 0.14, 1.75), (0, 0.205, 1.54), [0.052, 0.062, 0.02], colour, 'head', sides=10, rings=7)
    if style == 'curls':
        for i in range(44):
            up = 1 - (i + 0.5) / 44 * 0.95
            a = i * 2.39996
            r = math.sqrt(max(0.0, 1 - up * up))
            p = Vector((math.cos(a) * r * 0.155, math.sin(a) * r * 0.155 + 0.01, 1.69 + up * 0.165))
            if p.y < -0.06 and p.z < 1.775:
                continue
            b.ball(p, (0.042, 0.042, 0.038), colour, 'head', 7, 5)


def hat(b, style, colour):
    dark = shade(colour, 0.6)
    if style == 'pith':
        b.ball((0, 0.006, 1.815), (0.172, 0.18, 0.11), colour, 'head', 22, 10)
        b.loft([((0, 0.006, z), rx, ry, (0, 0, 1)) for z, rx, ry in ((1.79, 0.21, 0.235), (1.805, 0.205, 0.23))], colour, 'head', 24)
        b.loft([((0, 0.006, z), 0.172, 0.18, (0, 0, 1)) for z in (1.818, 1.84)], dark, 'head', 22, caps=False)
    if style == 'jester':
        b.ball((0, 0.006, 1.83), (0.15, 0.15, 0.08), colour, 'head', 20, 8)
        b.loft([((0, 0.006, z), 0.164, 0.164, (0, 0, 1)) for z in (1.785, 1.82)], colour, 'head', 22, caps=False)
        b.limb((0.09, 0.02, 1.86), (0.17, 0.05, 2.0), [0.022, 0.006], '#F4F1EA', 'head', sides=8, rings=5)
    if style == 'flat':
        b.ball((0, 0.004, 1.805), (0.172, 0.175, 0.062), colour, 'head', 20, 8)
        b.block((0, -0.168, 1.792), (0.17, 0.085, 0.018), dark, 'head', bevel=0.008)
        b.ball((0, -0.01, 1.868), (0.018, 0.018, 0.01), dark, 'head', 8, 5)
    if style == 'round':
        b.loft([((0, 0.008, z), r, r, (0, 0, 1)) for z, r in ((1.775, 0.158), (1.81, 0.162), (1.87, 0.15), (1.885, 0.09))], colour, 'head', 22)
        b.loft([((0, 0.008, z), 0.165, 0.165, (0, 0, 1)) for z in (1.782, 1.808)], '#C9962F', 'head', 22, caps=False)
        b.block((0, -0.168, 1.772), (0.15, 0.075, 0.016), dark, 'head', bevel=0.007)
    if style == 'brim':
        b.loft([((0, 0.006, z), rx, ry, (0, 0, 1)) for z, rx, ry in ((1.792, 0.235, 0.245), (1.808, 0.232, 0.242))], colour, 'head', 24)
        b.loft([((0, 0.006, z), r, r, (0, 0, 1)) for z, r in ((1.805, 0.158), (1.885, 0.142), (1.915, 0.10))], colour, 'head', 22)
        b.loft([((0, 0.006, z), 0.161, 0.161, (0, 0, 1)) for z in (1.812, 1.838)], dark, 'head', 22, caps=False)


def specs(b, frame):
    for x in (-1, 1):
        ring = [Vector((x * 0.053 + math.cos(TAU * i / 12) * 0.036, -0.158, 1.674 + math.sin(TAU * i / 12) * 0.031)) for i in range(13)]
        for i in range(12):
            b.limb(ring[i], ring[i + 1], [0.0042, 0.0042], frame, 'head', sides=4, rings=2)
        b.limb((x * 0.088, -0.155, 1.678), (x * 0.152, -0.01, 1.678), [0.004, 0.004], frame, 'head', sides=4, rings=2)
    b.block((0, -0.158, 1.682), (0.034, 0.006, 0.006), frame, 'head', bevel=0.002)


def goggles(b):
    for x in (-1, 1):
        b.limb((x * 0.055, -0.135, 1.676), (x * 0.055, -0.168, 1.676), [0.044, 0.042], '#2A1D14', 'head', sides=16, rings=3)
        b.ball((x * 0.055, -0.172, 1.676), (0.031, 0.008, 0.031), '#7FA8A0', 'head', 12, 8)
    b.loft([((0, 0.004, z), 0.162, 0.158, (0, 0, 1)) for z in (1.662, 1.69)], '#3A2418', 'head', 20, caps=False)


def phones(b):
    for x in (-1, 1):
        b.ball((x * 0.165, 0.01, 1.668), (0.028, 0.045, 0.055), '#2A1D14', 'head', 10, 8)
    ring = [Vector((math.cos(math.pi * i / 10) * 0.172, 0.012, 1.682 + math.sin(math.pi * i / 10) * 0.185)) for i in range(11)]
    for p, q in zip(ring, ring[1:]):
        b.limb(p, q, [0.01, 0.01], '#C9962F', 'head', sides=6, rings=2)


SPINE = along((0, 0, 0.9), (0, 0, 1.45), [(0.3, 'hips', 'spine'), (0.6, 'spine', 'chest')], 0.07)


def skirt_weight(v):
    k = min(1, max(0, (0.98 - v.z) / 0.42))
    side = 'thigh.L' if v.x > 0 else 'thigh.R'
    share = k * min(1, abs(v.x) / 0.1) * 0.85
    return {'hips': 1 - share, side: share}


def skirt(b, colour, hem=0.55, flare=1.0):
    rings = [(1.0, 0.150, 0.112), (0.90, 0.178, 0.13), (0.74, 0.186 * flare, 0.138 * flare), (hem, 0.192 * flare, 0.146 * flare)]
    b.loft([((0, 0, z), rx, ry, (0, 0, -1)) for z, rx, ry in rings], colour, skirt_weight, 20, caps=False)


def patch(b, rows, colour, lift=0.0, weight=None):
    """A strip down the front of the body: rows of (height, depth, half width)."""
    for (z0, y0, w0), (z1, y1, w1) in zip(rows, rows[1:]):
        b.add([(-w0, -y0 - lift, z0), (w0, -y0 - lift, z0), (w1, -y1 - lift, z1), (-w1, -y1 - lift, z1)], [[0, 1, 2, 3]], colour, weight or SPINE)


def person(skin, hair, style, top, coat, shirt='#F2E9D8', tie='#6B2A22', legs_=('#3B2A1E', None), shoe='#2A170E',
           cap=None, cap_colour='#6B4A32', glasses=None, extra=(), lips='#A8503E', width=1.0, prop=None):
    b = Body()
    trousers, skirt_colour = legs_
    legs(b, trousers, shoe, width=0.92 if skirt_colour else 1.04)
    b.ball((0, 0, 0.955), (0.142 * width, 0.105, 0.085), skirt_colour or trousers, 'hips', 16, 8)
    sleeve = shirt if top in ('waistcoat', 'apron') else coat
    body_colour = shirt if top == 'apron' else coat
    trunk(b, body_colour, width=width, depth=1.04, top=1.44)
    arms(b, sleeve, shirt if sleeve != shirt else shade(shirt, 0.88), skin, glove='#4A2E1E' if 'gloves' in extra else None, fingers=True)
    for s, x in (('L', 1), ('R', -1)):
        b.ball((x * 0.192 * width, 0, 1.385), (0.068, 0.066, 0.062), sleeve, f'shoulder.{s}', 12, 8)
        b.ball((x * 0.264, -0.012, 0.802), (0.036, 0.048, 0.05), '#4A2E1E' if 'gloves' in extra else skin, f'hand.{s}', 10, 7)
    w = width
    if top in ('waistcoat', 'jacket', 'cardigan', 'coat'):
        # Shirt in the open neck, the tie over it and two collar points.
        patch(b, [(1.16, 0.112, 0.012), (1.28, 0.124, 0.042 * w), (1.38, 0.119, 0.068 * w), (1.44, 0.092, 0.06)], shirt, 0.004)
        if tie:
            patch(b, [(1.16, 0.114, 0.004), (1.22, 0.122, 0.022), (1.39, 0.121, 0.013), (1.425, 0.105, 0.02)], tie, 0.01)
        for x in (-1, 1):
            b.add([(x * 0.005, -0.104, 1.455), (x * 0.068, -0.1, 1.462), (x * 0.052, -0.128, 1.405)], [[0, 1, 2] if x > 0 else [2, 1, 0]], '#FFFFFF', 'chest')
    if top in ('jacket', 'coat'):
        for x in (-1, 1):
            b.add([(x * 0.068, -0.126, 1.40), (x * 0.115, -0.105, 1.40), (x * 0.03, -0.128, 1.19), (x * 0.014, -0.128, 1.18)], [[0, 1, 2, 3] if x > 0 else [3, 2, 1, 0]], shade(coat, 0.72), SPINE)
        b.ball((0.075, -0.124, 1.30), (0.02, 0.008, 0.02), '#C9962F' if top == 'coat' else shade(coat, 0.6), 'chest', 8, 5)
    if top in ('waistcoat', 'cardigan', 'jacket', 'coat'):
        for z in (1.135, 1.065, 0.995):
            b.ball((0, -0.116 if z < 1.1 else -0.12, z), (0.012, 0.008, 0.012), '#E0B45A', 'spine' if z > 1.0 else 'hips', 8, 5)
    if top == 'waistcoat':
        b.loft([((0, 0, z), 0.152 * w, 0.112, (0, 0, 1)) for z in (0.945, 0.985)], '#1A120B', 'hips', 20, caps=False)
    if top == 'cardigan':
        b.loft([((0, 0, z), 0.156 * w, 0.116, (0, 0, 1)) for z in (0.94, 1.0)], shade(coat, 0.8), 'hips', 20, caps=False)
    if top == 'coat':
        skirt(b, coat, hem=0.52, flare=1.08)
    if top == 'apron':
        patch(b, [(1.0, 0.122, 0.11), (1.15, 0.122, 0.085), (1.30, 0.128, 0.07)], coat, 0.008)
        patch(b, [(0.60, 0.16, 0.14), (0.80, 0.146, 0.135), (1.0, 0.128, 0.115)], coat, 0.006, skirt_weight)
        patch(b, [(0.79, 0.154, 0.06), (0.88, 0.148, 0.058)], shade(coat, 0.82), 0.012, skirt_weight)
        for x in (-1, 1):
            b.limb((x * 0.055, -0.128, 1.30), (x * 0.08, -0.07, 1.455), [0.009, 0.009], coat, 'chest', sides=6, rings=3)
    if top == 'overalls':
        b.loft([((0, 0, z), 0.158 * w, 0.118, (0, 0, 1)) for z in (0.95, 1.0)], '#4A2E1E', 'hips', 20, caps=False)
        for x in (-0.07, 0.07):
            b.block((x, -0.122, 1.27), (0.075, 0.012, 0.085), shade(coat, 0.82), 'chest', bevel=0.006)
        b.block((0, -0.116, 1.12), (0.014, 0.012, 0.34), shade(coat, 0.6), SPINE, bevel=0.003)
    if skirt_colour:
        skirt(b, skirt_colour, hem=0.56)
    face(b, skin, shade(hair, 0.8) if style != 'bald' else '#5A4A3A', lips)
    hairdo(b, style, hair)
    if cap:
        hat(b, cap, cap_colour)
    if glasses:
        specs(b, glasses)
    if 'goggles' in extra:
        goggles(b)
    if 'headset' in extra:
        phones(b)
    if 'moustache' in extra:
        for x in (-1, 1):
            b.ball((x * 0.022, -0.146, 1.616), (0.026, 0.01, 0.009), hair, 'head', 10, 6)
    if prop:
        prop(b)
    return b


def file_box(b):
    b.block((0, -0.27, 1.09), (0.34, 0.2, 0.22), '#E9D3A3', 'chest', bevel=0.02)
    b.block((0, -0.27, 1.19), (0.355, 0.215, 0.028), '#D4BC88', 'chest', bevel=0.008)
    b.block((0, -0.374, 1.10), (0.12, 0.006, 0.045), '#F4E8D0', 'chest', bevel=0.003)


def parcel(b):
    b.block((0, -0.28, 1.10), (0.38, 0.26, 0.26), '#B98A54', 'chest', bevel=0.02)
    b.block((0, -0.28, 1.235), (0.05, 0.265, 0.008), '#8A3A2A', 'chest', bevel=0.002)
    b.block((0, -0.413, 1.10), (0.05, 0.006, 0.262), '#8A3A2A', 'chest', bevel=0.002)


def tray(b):
    b.block((0, -0.30, 1.085), (0.42, 0.26, 0.018), '#C9962F', 'chest', bevel=0.006)
    for x, c in ((-0.11, '#F4F1EA'), (0.02, '#F4F1EA'), (0.13, '#8A3A2A')):
        b.limb((x, -0.30, 1.11), (x, -0.30, 1.165), [0.032, 0.036], c, 'chest', sides=10, rings=3)


def suitcase(b):
    b.block((-0.315, -0.02, 0.56), (0.11, 0.42, 0.30), '#7A4326', 'hand.R', bevel=0.035, segments=2)
    for y in (-0.13, 0.09):
        b.block((-0.315, y, 0.56), (0.118, 0.035, 0.305), '#3A2418', 'hand.R', bevel=0.008)
    b.limb((-0.29, -0.06, 0.73), (-0.29, 0.02, 0.73), [0.012, 0.012], '#3A2418', 'hand.R', sides=6, rings=3)


def clipboard(b):
    b.block((0, -0.245, 1.14), (0.22, 0.022, 0.30), '#7A5638', 'chest', bevel=0.012)
    b.block((0, -0.26, 1.125), (0.18, 0.006, 0.24), '#F4E8D0', 'chest', bevel=0.002)
    b.block((0, -0.262, 1.28), (0.07, 0.014, 0.028), '#E0B45A', 'chest', bevel=0.006)


def cart(b):
    """The archive cart, pushed in front: three shelves of files on four wheels."""
    for z in (0.30, 0.62, 0.92):
        b.block((0, -0.68, z), (0.60, 0.40, 0.028), '#6B4028', 'root', bevel=0.008)
    for x in (-0.28, 0.28):
        for y in (-0.86, -0.50):
            b.limb((x, y, 0.10), (x, y, 0.98), [0.016, 0.016], '#C9962F', 'root', sides=8, rings=3)
            b.ball((x, y, 0.065), (0.022, 0.062, 0.062), '#1A120B', 'root', 10, 8)
    b.limb((-0.28, -0.47, 1.0), (0.28, -0.47, 1.0), [0.018, 0.018], '#E0B45A', 'root', sides=10, rings=3)
    colours = ('#E9D3A3', '#8A3A2A', '#35506A', '#D4BC88', '#5A6A3A')
    for z in (0.32, 0.64, 0.94):
        for i in range(7):
            high = 0.17 + ((i * 5 + int(z * 10)) % 4) * 0.015
            b.block((-0.225 + i * 0.075, -0.70, z + high / 2), (0.055, 0.30, high), colours[(i + int(z * 7)) % 5], 'root', bevel=0.008)


def wrench(b):
    b.limb((-0.265, -0.03, 0.80), (-0.265, -0.19, 0.80), [0.014, 0.014], '#9A968C', 'hand.R', sides=8, rings=3)
    b.ball((-0.265, -0.21, 0.80), (0.03, 0.035, 0.012), '#9A968C', 'hand.R', 10, 6)


BROWN, TAN, PLUM, OLIVE, NAVY, CREAM_ = '#6B4028', '#8A6038', '#5E2A32', '#5A5A34', '#2E3A52', '#D9C8A4'


def belly(b):
    b.ball((0, -0.035, 1.11), (0.215, 0.175, 0.21), '#E6D3A0', 'spine', 22, 14)
    for s, x in (('L', 1), ('R', -1)):
        b.ball((x * 0.11, 0, 0.82), (0.13, 0.13, 0.14), '#5E8A36', f'thigh.{s}', 16, 10)
    b.ball((0, 0.01, 1.14), (0.25, 0.19, 0.3), '#6E9A3A', 'spine', 22, 14)


def lantern(b):
    b.limb((-0.27, -0.03, 0.80), (-0.27, -0.03, 0.66), [0.008, 0.008], '#C9962F', 'hand.R', sides=6, rings=2)
    b.ball((-0.27, -0.03, 0.58), (0.075, 0.075, 0.095), '#E0B45A', 'hand.R', 12, 8)
    b.block((-0.27, -0.03, 0.675), (0.11, 0.11, 0.025), '#C9962F', 'hand.R', bevel=0.008)


def great_key(b):
    b.limb((0, -0.27, 0.75), (0, -0.27, 1.34), [0.022, 0.022], '#E0B45A', 'chest', sides=10, rings=3)
    ring = [Vector((math.cos(TAU * i / 14) * 0.085, -0.27, 1.43 + math.sin(TAU * i / 14) * 0.085)) for i in range(15)]
    for p, q in zip(ring, ring[1:]):
        b.limb(p, q, [0.02, 0.02], '#E0B45A', 'chest', sides=8, rings=2)
    for z in (0.79, 0.87):
        b.block((0.045, -0.27, z), (0.07, 0.03, 0.035), '#E0B45A', 'chest', bevel=0.006)


def mug(b):
    b.limb((-0.11, -0.34, 1.08), (-0.11, -0.34, 1.16), [0.035, 0.04], '#D9C8A4', 'hand.R', sides=10, rings=3)


def fuzz():
    """A round red creature, all tufts and two eyes."""
    b = Body()
    reds = ('#C03A2E', '#A82C24', '#D24A38')
    legs(b, '#A82C24', '#5A1A14', width=1.5)
    trunk(b, '#B8342A', width=1.45, depth=1.5)
    arms(b, '#B8342A', '#A82C24', '#D24A38')
    b.ball((0, 0, 1.6), (0.24, 0.22, 0.23), '#B8342A', 'head', 24, 16)
    for i in range(130):
        up = 1 - 2 * (i + 0.5) / 130
        a = i * 2.39996
        r = math.sqrt(1 - up * up)
        high = i % 2 == 0
        c = Vector((math.cos(a) * r * (0.23 if high else 0.22), math.sin(a) * r * (0.21 if high else 0.17), (1.6 if high else 1.18) + up * (0.22 if high else 0.3)))
        if high and c.y < -0.13 and 1.54 < c.z < 1.76:
            continue
        b.ball(c, (0.052, 0.052, 0.052), reds[i % 3], 'head' if high else ('chest' if c.z > 1.2 else 'spine'), 6, 4)
    for x in (-1, 1):
        b.ball((x * 0.075, -0.205, 1.65), (0.052, 0.035, 0.058), '#FBF4E6', 'head', 14, 10)
        b.ball((x * 0.07, -0.238, 1.645), (0.022, 0.008, 0.028), '#140B06', 'head', 10, 8)
    lower = b.ball((0, -0.23, 1.55), (0.05, 0.012, 0.014), '#3A0E0A', 'head', 10, 6)
    for v in lower:
        b.mouth.append((v, -0.03))
    return b


def looks():
    """Every body in the building, each in our own clothes."""
    return {
        'clerk_m': person('#C9946A', '#3A2418', 'part', 'waistcoat', BROWN, prop=file_box),
        'clerk_f': person('#E8B894', '#7A3E22', 'bun', 'waistcoat', TAN, legs_=('#C9946A', '#4A2E22'), lips='#B4483A'),
        'typist': person('#A87150', '#1A120B', 'bob', 'cardigan', '#B4822E', tie=None, legs_=('#A87150', '#5E2A22'), glasses='#5E2A22', prop=clipboard, lips='#8A2F24', width=0.94),
        'archivist': person('#E0B48C', '#B9AC9A', 'bun', 'cardigan', '#7A4A5A', tie=None, legs_=('#8A6A5A', '#4A3A2E'), glasses='#B8862A', prop=cart),
        'porter': person('#8D5A3B', '#1A120B', 'short', 'waistcoat', '#4A3222', cap='flat', cap_colour='#5A3E2A', extra=('gloves',), width=1.12, prop=parcel),
        'attendant': person('#C9946A', '#2A1D14', 'short', 'waistcoat', NAVY, legs_=('#2A2A36', None), cap='round', cap_colour=NAVY, extra=('moustache',)),
        'traveller_m': person('#E0B48C', '#6B4A33', 'short', 'coat', OLIVE, cap='brim', cap_colour='#6B4A32', prop=suitcase),
        'traveller_f': person('#8D5A3B', '#1A120B', 'curls', 'coat', PLUM, tie=None, legs_=('#8D5A3B', '#2E1E1A'), prop=suitcase, lips='#8A2F24', width=0.94),
        'server': person('#A87150', '#1A120B', 'short', 'apron', CREAM_, prop=tray),
        'tinker': person('#E0B48C', '#8A4A22', 'quiff', 'overalls', TAN, shirt='#B89A6A', tie=None, legs_=('#8A6038', None), shoe='#3A2418', extra=('gloves', 'goggles'), prop=wrench, width=1.06),
        'sorter_m': person('#8D5A3B', '#2A1D14', 'curls', 'waistcoat', '#553A28', cap='flat', cap_colour='#7A5638'),
        'sorter_f': person('#E0B48C', '#2A1D14', 'pony', 'waistcoat', BROWN, width=0.94),
        'operator_m': person('#E0B48C', '#2A1D14', 'part', 'waistcoat', '#5A3E2B', extra=('headset',)),
        'operator_f': person('#C9946A', '#5A2A1A', 'bun', 'waistcoat', PLUM, legs_=('#C9946A', '#3A2A22'), extra=('headset',), width=0.94, lips='#B4483A'),
        'diner_m': person('#C9946A', '#1A120B', 'quiff', 'waistcoat', TAN),
        'diner_f': person('#E8B894', '#4A2414', 'bob', 'waistcoat', BROWN, legs_=('#E8B894', '#3A2A22'), width=0.94, lips='#B4483A'),
        'member_grey': person('#E0B48C', '#B9AC9A', 'part', 'jacket', '#4A4A4E', legs_=('#35353A', None), glasses='#3A2418'),
        'member_navy': person('#8D5A3B', '#1A120B', 'short', 'jacket', NAVY, tie='#8A2A2A', legs_=('#242E42', None)),
        'member_cream': person('#A87150', '#1A120B', 'bun', 'jacket', CREAM_, tie=None, legs_=('#A87150', '#B9A884'), width=0.94, lips='#8A2F24'),
        'member_brown': person('#E8B894', '#8A5A2A', 'quiff', 'jacket', '#7A5638'),
        'held_captain': person('#C9946A', '#2A1D14', 'short', 'jacket', '#6B4028', legs_=('#4A2E1E', None), cap='round', cap_colour='#7A4A2A', tie='#8A2A2A'),
        'held_green': person('#E8B894', '#5A3A1A', 'short', 'jacket', '#6E9A3A', shirt='#6E9A3A', tie=None, legs_=('#5E8A36', None), cap='jester', cap_colour='#E0B030', width=1.5, prop=belly),
        'held_explorer': person('#A87150', '#1A120B', 'short', 'jacket', '#C9BFA4', legs_=('#8A7A58', None), cap='pith', cap_colour='#E2D6B4'),
        'held_capman': person('#E0B48C', '#8A4A22', 'part', 'jacket', '#8A6A44', legs_=('#5A4028', None), cap='flat', cap_colour='#7A5A38'),
        'held_curly': person('#8D5A3B', '#1A120B', 'curls', 'cardigan', '#5A3A2A', tie=None, legs_=('#3A2A22', None), prop=mug, width=1.1),
        'held_diver': person('#E0B48C', '#3A2418', 'short', 'overalls', '#B8862A', shirt='#8A6A2A', tie=None, legs_=('#8A6A2A', None), extra=('gloves',)),
        'held_fuzz': fuzz(),
        'statue_lamp': person('#C9946A', '#3A2418', 'bun', 'coat', '#6B4028', legs_=('#4A2E1E', None), prop=lantern),
        'statue_key': person('#C9946A', '#3A2418', 'short', 'coat', '#6B4028', legs_=('#4A2E1E', None), extra=('moustache',), prop=great_key),
        'elder': person('#C9946A', '#D8D2C6', 'bald', 'waistcoat', '#4A3A2E', glasses='#B8862A', extra=('moustache',), prop=file_box, width=1.08),
    }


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


def seated(p, kind):
    """Sat on a seat half a metre high: still, typing, or eating and chatting."""
    a = TAU * p
    out = {
        'hips': (turn(y=0.008 * math.sin(a)), (0, 0, -0.43)),
        'spine': still(turn(x=0.03 + 0.012 * math.sin(a))),
        'chest': still(turn(x=-0.015 * math.sin(2 * a))),
        'neck': still(),
        'head': still(turn(z=0.14 * math.sin(a), x=0.03 * math.sin(2 * a + 1))),
    }
    for s, side in (('L', 1), ('R', -1)):
        out[f'shoulder.{s}'] = still()
        out[f'thigh.{s}'] = still(turn(x=-1.52, z=side * 0.05))
        out[f'shin.{s}'] = still(turn(x=1.5))
        out[f'foot.{s}'] = still(turn(x=0.02))
        out[f'toe.{s}'] = still()
        out[f'upperarm.{s}'] = still(turn(x=-0.3, y=-side * 0.06))
        out[f'forearm.{s}'] = still(turn(x=-0.9))
        out[f'hand.{s}'] = still()
    if kind == 'type':
        out['head'] = still(turn(x=0.2, z=0.06 * math.sin(a)))
        for s, side in (('L', 1), ('R', -1)):
            out[f'upperarm.{s}'] = still(turn(x=-0.55, y=-side * 0.04))
            out[f'forearm.{s}'] = still(turn(x=-0.95 + 0.09 * math.sin(6 * a + side * 1.6), z=-side * 0.12))
            out[f'hand.{s}'] = still(turn(x=0.18 * math.sin(8 * a + side)))
    if kind == 'eat':
        lift = max(0.0, math.sin(a)) ** 2
        out['upperarm.R'] = still(turn(x=-0.45 - 0.35 * lift, y=0.06))
        out['forearm.R'] = still(turn(x=-1.0 - 1.0 * lift, z=0.3 * lift))
        out['upperarm.L'] = still(turn(x=-0.45, y=-0.06))
        out['forearm.L'] = still(turn(x=-1.05, z=-0.2))
        out['head'] = still(turn(z=0.22 * math.sin(a * 2), x=0.07 * lift))
    return out


def working(p):
    """Stood at a bench or belt, both hands busy."""
    a = TAU * p
    out = {
        'hips': (turn(z=0.06 * math.sin(a)), (0.012 * math.sin(a), 0, -0.008)),
        'spine': still(turn(x=0.09)),
        'chest': still(turn(x=0.06, z=0.07 * math.sin(a))),
        'neck': still(turn(x=0.06)),
        'head': still(turn(x=0.16 + 0.04 * math.sin(2 * a), z=0.1 * math.sin(a + 1))),
    }
    for s, side in (('L', 1), ('R', -1)):
        out[f'shoulder.{s}'] = still()
        out[f'upperarm.{s}'] = still(turn(x=-0.5 - 0.14 * math.sin(2 * a + side), y=-side * 0.07))
        out[f'forearm.{s}'] = still(turn(x=-0.95 - 0.25 * math.sin(2 * a + side * 1.3), z=-side * (0.18 + 0.12 * math.sin(a))))
        out[f'hand.{s}'] = still(turn(x=0.25 * math.sin(4 * a + side)))
        for part in ('thigh', 'shin', 'foot', 'toe'):
            out[f'{part}.{s}'] = still()
    return out


def arms_as(base, style):
    """Another clip's legs and body with the arms held for a suitcase or a cart."""
    def pose(p):
        out = base(p)
        if style == 'case':
            out['upperarm.R'] = still(turn(y=0.1, x=0.04 * math.sin(TAU * p)))
            out['forearm.R'] = still(turn(x=-0.05))
            out['hand.R'] = still()
        else:
            for s, side in (('L', 1), ('R', -1)):
                out[f'upperarm.{s}'] = still(turn(x=-0.62, y=side * 0.03))
                out[f'forearm.{s}'] = still(turn(x=-0.8))
                out[f'hand.{s}'] = still(turn(x=0.2))
        return out

    return pose


def thinned(obj, armature, ratio):
    """A light copy for the far side of a room and for phones."""
    copy = obj.copy()
    copy.data = obj.data.copy()
    copy.name = obj.name + '_lod'
    bpy.context.collection.objects.link(copy)
    bpy.context.view_layer.objects.active = copy
    if copy.data.shape_keys:
        copy.shape_key_clear()
    copy.modifiers.clear()
    mod = copy.modifiers.new('thin', 'DECIMATE')
    mod.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=mod.name)
    copy.modifiers.new('rig', 'ARMATURE').object = armature
    return copy


def people():
    fresh()
    armature = rig('person_rig', human_bones())
    cloth = material()
    meshes = []
    for name, body in {**looks(), 'you': you()}.items():
        mesh = body.build(name, armature, cloth)
        meshes.append(mesh)
        line_ = f'TRIANGLES {name} {sum(len(f) - 2 for f in body.faces)}'
        if name != 'you':
            light = thinned(mesh, armature, 0.3)
            light.data.calc_loop_triangles()
            line_ += f' lod {len(light.data.loop_triangles)}'
            meshes.append(light)
        print(line_)
    clip(armature, 'idle', 4.0, idle_pose('free'), 16)
    clip(armature, 'idle_hold', 4.0, idle_pose('hold'), 16)
    clip(armature, 'idle_case', 4.0, arms_as(idle_pose('free'), 'case'), 16)
    clip(armature, 'idle_push', 4.0, arms_as(idle_pose('free'), 'push'), 16)
    # Step length and time from board 9.
    clip(armature, 'walk', 1.0, walk_pose(0.70, 0.03, math.radians(25), 'free'), 16)
    clip(armature, 'walk_hold', 1.0, walk_pose(0.70, 0.03, 0.0, 'hold'), 16)
    clip(armature, 'walk_case', 1.0, arms_as(walk_pose(0.70, 0.03, math.radians(22), 'free'), 'case'), 16)
    clip(armature, 'walk_push', 1.2, arms_as(walk_pose(0.62, 0.02, 0.0, 'free'), 'push'), 16)
    clip(armature, 'sit', 6.0, lambda p: seated(p, 'sit'), 24)
    clip(armature, 'type', 2.4, lambda p: seated(p, 'type'), 24)
    clip(armature, 'eat', 4.8, lambda p: seated(p, 'eat'), 24)
    clip(armature, 'work', 3.2, working, 24)
    clip(armature, 'wave', 1.1, wave_pose(1.75, 0.35), 22)
    clip(armature, 'wave_you', 1.1, own_wave(), 22)
    export(os.path.join(OUT, 'people.glb'), [armature] + meshes)


os.makedirs(OUT, exist_ok=True)
arcie()
people()
