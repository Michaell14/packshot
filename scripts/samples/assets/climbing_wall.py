"""Renders the bouldering wall behind the climbing log with Blender's Cycles.

    pip install bpy numpy
    python climbing_wall.py wall.png [percent] [samples]

The screen reads it as climbing-wall.webp in this folder, converted at quality 92.
"""
import math
import random
import sys

import bpy
import numpy as np
from mathutils import Vector, noise

OUT = sys.argv[1]
PERCENT = int(sys.argv[2]) if len(sys.argv) > 2 else 100
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 160
rng = random.Random(11)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.threads_mode = "FIXED"
scene.render.threads = 3


def srgb(hex_color):
    c = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple((v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1,)


def material(name, color, roughness=0.7, chalk=0.0, bump=0.12, grain=170.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Specular IOR Level"].default_value = 0.35
    pos = n.new("ShaderNodeNewGeometry")
    fine = n.new("ShaderNodeTexNoise")
    fine.inputs["Scale"].default_value = grain
    fine.inputs["Detail"].default_value = 3
    l.new(pos.outputs["Position"], fine.inputs["Vector"])
    bn = n.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value = bump
    bn.inputs["Distance"].default_value = 0.004
    l.new(fine.outputs["Fac"], bn.inputs["Height"])
    l.new(bn.outputs["Normal"], b.inputs["Normal"])
    if not chalk:
        b.inputs["Base Color"].default_value = srgb(color)
        return m
    # Chalk settles where hands go: the upward-facing side, in uneven patches.
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(pos.outputs["Normal"], sep.inputs[0])
    patch = n.new("ShaderNodeTexNoise")
    patch.inputs["Scale"].default_value = 15
    patch.inputs["Detail"].default_value = 6
    patch.inputs["Roughness"].default_value = 0.68
    l.new(pos.outputs["Position"], patch.inputs["Vector"])
    add = n.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = 0.42
    l.new(sep.outputs["Z"], add.inputs[0])
    l.new(patch.outputs["Fac"], add.inputs[2])
    ramp = n.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 0.66
    ramp.inputs["From Max"].default_value = 1.0
    ramp.inputs["To Max"].default_value = chalk
    ramp.interpolation_type = "SMOOTHSTEP"
    l.new(add.outputs[0], ramp.inputs["Value"])
    mix = n.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = srgb(color)
    mix.inputs[7].default_value = srgb("#ece8e1")
    l.new(ramp.outputs[0], mix.inputs[0])
    l.new(mix.outputs[2], b.inputs["Base Color"])
    return m


def wall_material():
    m = bpy.data.materials.new("wall")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.82
    pos = n.new("ShaderNodeNewGeometry")
    # Gritty paint, scuffed with rubber and chalk.
    grit = n.new("ShaderNodeTexNoise")
    grit.inputs["Scale"].default_value = 210
    grit.inputs["Detail"].default_value = 2
    l.new(pos.outputs["Position"], grit.inputs["Vector"])
    bn = n.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value = 0.35
    bn.inputs["Distance"].default_value = 0.003
    l.new(grit.outputs["Fac"], bn.inputs["Height"])
    l.new(bn.outputs["Normal"], b.inputs["Normal"])
    wear = n.new("ShaderNodeTexNoise")
    wear.inputs["Scale"].default_value = 2.1
    wear.inputs["Detail"].default_value = 9
    wear.inputs["Roughness"].default_value = 0.66
    l.new(pos.outputs["Position"], wear.inputs["Vector"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[0].color = srgb("#a9a7a1")
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = srgb("#d9d6cf")
    l.new(wear.outputs["Fac"], ramp.inputs[0])
    l.new(ramp.outputs[0], b.inputs["Base Color"])
    return m


def mesh_object(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def hold(kind, x, z, size, mat, turn=0.0, seed=0):
    """A resin hold bolted to the wall (the XZ plane), facing -Y."""
    nu, nv = 160, 60
    shape = {
        "jug": (1.0, 0.62, 0.62),
        "crimp": (1.0, 0.34, 0.34),
        "sloper": (1.0, 0.86, 0.5),
        "pinch": (0.5, 1.0, 0.56),
        "pocket": (0.9, 0.82, 0.52),
        "foot": (1.0, 0.72, 0.55),
        "rail": (1.7, 0.42, 0.44),
    }[kind]
    ca, sa = math.cos(turn), math.sin(turn)
    verts, faces = [], []
    for j in range(nv + 1):
        t = j / nv
        phi = t * math.pi / 2
        # A squircle profile: steep sides, softly domed front.
        r = math.sin(phi) ** 0.55
        d = math.cos(phi) ** 0.72 if t < 1 else 0
        for i in range(nu):
            a = i / nu * 2 * math.pi
            c, s = math.cos(a), math.sin(a)
            wob = 1 + 0.16 * noise.noise(Vector((c * 1.1, s * 1.1, seed * 3.7))) + 0.06 * noise.noise(Vector((c * 3, s * 3, seed + 9)))
            px, pz, py = r * c * wob * shape[0], r * s * wob * shape[1], d * shape[2]
            if kind in ("jug", "rail"):
                lip = math.exp(-(((pz - 0.24 * shape[1] / 0.62) / 0.15) ** 2)) * max(0, 1 - (px / shape[0]) ** 4 * 1.4)
                py -= 0.34 * lip
                py *= 1 + 0.26 * max(0, 0.1 - pz)
            elif kind == "crimp":
                py *= 1.0 if pz < 0.1 else max(0.32, 1 - (pz - 0.1) * 4.2)
            elif kind == "pocket":
                py -= 0.4 * math.exp(-((px / 0.24) ** 2 + ((pz - 0.12) / 0.17) ** 2) ** 2)
            elif kind == "pinch":
                px *= 1 - 0.22 * math.exp(-((pz / 0.42) ** 2))
            py += 0.045 * noise.noise(Vector((px * 2.2, pz * 2.2, seed * 1.3 + 4))) * d
            # Countersunk bolt hole.
            bolt = math.hypot(px, pz + 0.12 * shape[1])
            if bolt < 0.17:
                py -= 0.2 * (1 - max(0, (bolt - 0.115) / 0.055)) if bolt > 0.115 else 0.2
            qx, qz = px * ca - pz * sa, px * sa + pz * ca
            verts.append((x + qx * size, -max(0.0, py) * size, z + qz * size))
    for j in range(nv):
        for i in range(nu):
            a, b = j * nu + i, j * nu + (i + 1) % nu
            faces.append((a, b, b + nu, a + nu))
    o = mesh_object(kind, verts, faces, mat)
    bx, bz = -(-0.12 * shape[1]) * sa, (-0.12 * shape[1]) * ca
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.085 * size if size > 0.06 else 0.005, depth=0.012, location=(x + bx * size, -max(0.006, (shape[2] - 0.215) * size), z + bz * size), rotation=(math.pi / 2, 0, 0.3 + seed))
    bpy.context.object.data.materials.append(STEEL)
    return o


def volume(points, apex, mat):
    """A screwed-on plywood volume: a faceted pyramid with a truncated tip."""
    tip = [tuple(np.array(apex) * 0.72 + np.array((p[0], 0, p[1])) * 0.28) for p in points]
    base = [(p[0], 0.0, p[1]) for p in points]
    n = len(points)
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n, 2 * n))]
    o = mesh_object("volume", base + tip, faces, mat, smooth=False)
    bev = o.modifiers.new("bevel", "BEVEL")
    bev.width = 0.004
    bev.segments = 3
    for p in points:
        q = np.array((p[0], 0, p[1])) * 0.86 + np.array(apex) * 0.14
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.0065, location=tuple(q), segments=16, ring_count=8)
        bpy.context.object.data.materials.append(STEEL)


STEEL = bpy.data.materials.new("steel")
STEEL.use_nodes = True
STEEL.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 1
STEEL.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.35
STEEL.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = srgb("#6e6d6a")

ORANGE = material("orange", "#ff4a14", 0.6, chalk=0.85)
BLACK = material("black", "#232427", 0.72, chalk=0.7)
MOSS = material("moss", "#4d6b45", 0.7, chalk=0.6)
SKY = material("sky", "#7fb0c9", 0.65, chalk=0.6)
BONE = material("bone", "#e7ddc6", 0.7, chalk=0.5)
PLY_DARK = material("volume", "#3a3c40", 0.85, chalk=0.25, bump=0.5, grain=240)
PLY_PALE = material("volume pale", "#c8c3b8", 0.85, chalk=0.2, bump=0.5, grain=240)
HOLE = material("hole", "#26241f", 0.9)

# The visible panel is 2.4 m wide. X runs right, Z up, the origin is the middle of the picture.
bpy.ops.mesh.primitive_plane_add(size=9, rotation=(math.pi / 2, 0, 0))
bpy.context.object.data.materials.append(wall_material())
for gx in range(-7, 8):
    for gz in range(-11, 12):
        ox = 0.1 if gz % 2 else 0
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.0062, depth=0.002, location=(gx * 0.2 + ox, -0.0006, gz * 0.17), rotation=(math.pi / 2, 0, 0))
        bpy.context.object.data.materials.append(HOLE)
for x in (-0.61, 0.83):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, 0.0, 0), scale=(0.0035, 0.0016, 9))
    bpy.context.object.data.materials.append(HOLE)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.0, -0.42), scale=(9, 0.0016, 0.0035))
bpy.context.object.data.materials.append(HOLE)

volume([(0.02, 0.34), (0.68, 0.62), (0.98, 0.1), (0.46, -0.24)], (0.56, -0.25, 0.2), PLY_DARK)
volume([(-1.32, -0.62), (-0.72, -0.4), (-0.46, -0.98), (-1.1, -1.24)], (-0.9, -0.2, -0.82), PLY_PALE)
volume([(-1.1, 1.2), (-0.58, 1.44), (-0.4, 0.98)], (-0.68, -0.16, 1.2), PLY_DARK)

# The problem: orange, bottom to top. Keep in step with HOLDS in screens/climb-log.html.
hold("jug", -0.38, -1.22, 0.125, ORANGE, 0.12, 1)
hold("crimp", 0.1, -1.12, 0.105, ORANGE, -0.1, 2)
hold("pinch", -0.24, -0.66, 0.135, ORANGE, 0.35, 3)
hold("sloper", 0.36, -0.42, 0.185, ORANGE, -0.2, 4)
hold("pocket", -0.44, 0.06, 0.12, ORANGE, 0.1, 5)
hold("crimp", 0.06, 0.6, 0.12, ORANGE, 0.22, 6)
hold("pinch", -0.5, 0.86, 0.13, ORANGE, -0.45, 7)
hold("rail", 0.24, 1.34, 0.15, ORANGE, 0.05, 8)
hold("foot", 0.42, -1.55, 0.05, ORANGE, 0.4, 21)
hold("foot", -0.62, -1.62, 0.045, ORANGE, -0.3, 22)
hold("foot", 0.52, -0.9, 0.045, ORANGE, 0.8, 23)

OTHERS = [
    ("sloper", 0.86, -1.18, 0.2, BLACK, 0.3), ("jug", -0.98, -0.05, 0.13, SKY, -0.2), ("pinch", 0.92, 0.8, 0.15, MOSS, 0.4),
    ("crimp", -0.88, 0.4, 0.12, BLACK, 0.1), ("pocket", 0.62, 1.02, 0.1, BONE, 0.2), ("jug", 1.02, 1.28, 0.12, SKY, 0.1),
    ("sloper", -1.04, 0.82, 0.12, BONE, 0.2), ("foot", -0.08, -1.62, 0.055, BLACK, 0.3), ("foot", 0.74, -0.62, 0.05, SKY, 0.6),
    ("foot", 0.6, 1.36, 0.045, MOSS, -0.15), ("pocket", -0.12, 1.74, 0.09, BLACK, 0), ("jug", 0.66, -1.62, 0.11, BONE, 0.2),
    ("foot", -0.12, 0.26, 0.05, MOSS, 0.4), ("foot", 0.98, -0.3, 0.055, BONE, 1.2), ("rail", -0.98, -1.5, 0.12, MOSS, 0.2),
    ("foot", -0.72, 0.2, 0.045, BONE, 0.9), ("foot", 0.3, 0.92, 0.045, BLACK, 0.2), ("foot", -0.1, -0.18, 0.05, BONE, 0.1),
    ("foot", 0.18, 0.02, 0.04, SKY, 0.5), ("foot", -0.7, -0.24, 0.05, BLACK, 0.5),
]
for i, (kind, x, z, size, mat, turn) in enumerate(OTHERS):
    hold(kind, x, z, size, mat, turn, 40 + i)

# One big window to the upper left, a low fill from the hall.
def area(name, loc, target, size, power, color):
    d = bpy.data.lights.new(name, "AREA")
    d.shape = "RECTANGLE"
    d.size, d.size_y = size
    d.energy = power
    d.color = color
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


area("window", (-3.0, -1.9, 3.4), (0, 0, 0.1), (1.0, 1.2), 300, (1.0, 0.965, 0.9))
area("hall", (3.5, -4.0, -1.0), (0, 0, 0), (3.0, 3.0), 45, (0.86, 0.93, 1.0))
world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.82, 0.9, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.16

cam = bpy.data.cameras.new("cam")
cam.lens = 60
cam.sensor_fit = "HORIZONTAL"
cam.sensor_width = 36
camera = bpy.data.objects.new("cam", cam)
# Distance that makes 2.4 m fill the width.
camera.location = (0, -2.4 * cam.lens / cam.sensor_width, 0)
camera.rotation_euler = (math.pi / 2, 0, 0)
scene.collection.objects.link(camera)
scene.camera = camera

scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.render.resolution_x = 1206
scene.render.resolution_y = 1800
scene.render.resolution_percentage = PERCENT
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.35
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
