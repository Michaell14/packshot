"""Renders the hero picture of the lamp maker's website with Blender's Cycles.

    pip install bpy numpy
    python paper_lamps.py lamps.png [percent] [samples]

The screen reads it as paper-lamps.webp in this folder, converted at quality 92.
"""
import math
import sys

import bpy
from mathutils import Vector

OUT = sys.argv[1]
PERCENT = int(sys.argv[2]) if len(sys.argv) > 2 else 100
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 256

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.threads_mode = "FIXED"
scene.render.threads = 3


def srgb(hex_color):
    c = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple((v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1,)


def nodes(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links


def plaster(name, color, bump=0.25):
    m, n, l = nodes(name)
    b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = 0.78
    b.inputs["Specular IOR Level"].default_value = 0.25
    geo = n.new("ShaderNodeNewGeometry")
    tex = n.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 9
    tex.inputs["Detail"].default_value = 8
    tex.inputs["Roughness"].default_value = 0.62
    l.new(geo.outputs["Position"], tex.inputs["Vector"])
    bn = n.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value = bump
    bn.inputs["Distance"].default_value = 0.02
    l.new(tex.outputs["Fac"], bn.inputs["Height"])
    l.new(bn.outputs["Normal"], b.inputs["Normal"])
    return m


def paper():
    """Folded washi: part reflects, most lets light through, fibres show against the bulb."""
    m, n, l = nodes("paper")
    n.remove(n["Principled BSDF"])
    geo = n.new("ShaderNodeNewGeometry")
    fibre = n.new("ShaderNodeTexNoise")
    fibre.inputs["Scale"].default_value = 26
    fibre.inputs["Detail"].default_value = 9
    fibre.inputs["Roughness"].default_value = 0.72
    fibre.inputs["Distortion"].default_value = 2.2
    l.new(geo.outputs["Position"], fibre.inputs["Vector"])
    tone = n.new("ShaderNodeValToRGB")
    tone.color_ramp.elements[0].position = 0.34
    tone.color_ramp.elements[0].color = srgb("#e8c9a0")
    tone.color_ramp.elements[1].position = 0.62
    tone.color_ramp.elements[1].color = srgb("#fff3e0")
    l.new(fibre.outputs["Fac"], tone.inputs[0])
    diffuse = n.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = srgb("#f4e6d2")
    through = n.new("ShaderNodeBsdfTranslucent")
    l.new(tone.outputs[0], through.inputs["Color"])
    mix = n.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.56
    l.new(diffuse.outputs[0], mix.inputs[1])
    l.new(through.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], n["Material Output"].inputs["Surface"])
    return m


def glow(name, color, strength):
    m, n, l = nodes(name)
    n.remove(n["Principled BSDF"])
    e = n.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = color
    e.inputs["Strength"].default_value = strength
    l.new(e.outputs[0], n["Material Output"].inputs["Surface"])
    return m


def metal(name, color, roughness):
    m, n, _ = nodes(name)
    b = n["Principled BSDF"]
    b.inputs["Metallic"].default_value = 1
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = roughness
    return m


def mesh(name, verts, faces, mat, smooth):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def spline(points, t):
    """Catmull-Rom through (radius, height) pairs."""
    n = len(points) - 1
    i = min(n - 1, int(t * n))
    f = t * n - i
    p = [points[max(0, i - 1)], points[i], points[i + 1], points[min(n, i + 2)]]
    return tuple(p[1][k] + 0.5 * f * (p[2][k] - p[0][k] + f * (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k] + f * (3 * (p[1][k] - p[2][k]) + p[3][k] - p[0][k]))) for k in (0, 1))


def pleated(profile, pleats, depth, at, mat, twist=0.0, rows=90):
    """A sheet folded into even pleats, then pulled to a profile."""
    verts, faces = [], []
    steps = pleats * 6
    for j in range(rows + 1):
        r, z = spline(profile, j / rows)
        for i in range(steps):
            fold = abs(((i / 6) % 1) * 2 - 1)
            # Paper resists a perfect crease, so the ridge is slightly rounded.
            fold = fold * fold * (3 - 2 * fold) * 0.35 + fold * 0.65
            a = i / steps * 2 * math.pi + twist * j / rows
            q = r - depth * min(1.0, r / 0.14) * (1 - fold)
            verts.append((at[0] + q * math.cos(a), at[1] + q * math.sin(a), at[2] + z))
    for j in range(rows):
        for i in range(steps):
            a, b = j * steps + i, j * steps + (i + 1) % steps
            faces.append((a, b, b + steps, a + steps))
    return mesh("shade", verts, faces, mat, True)


def lathe(profile, at, mat, steps=160, smooth=True):
    verts, faces = [], []
    for r, z in profile:
        for i in range(steps):
            a = i / steps * 2 * math.pi
            verts.append((at[0] + r * math.cos(a), at[1] + r * math.sin(a), at[2] + z))
    for j in range(len(profile) - 1):
        for i in range(steps):
            a, b = j * steps + i, j * steps + (i + 1) % steps
            faces.append((a, b, b + steps, a + steps))
    o = mesh("lathe", verts, faces, mat, smooth)
    bev = o.modifiers.new("bevel", "BEVEL")
    bev.width = 0.006
    bev.segments = 4
    bev.limit_method = "ANGLE"
    return o


def bulb(at, radius, strength):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=at, segments=32, ring_count=16)
    o = bpy.context.object
    o.data.materials.append(glow("bulb", (1.0, 0.56, 0.23, 1), strength))
    return o


WALL = plaster("wall", "#8f1d12")
TABLE = plaster("table", "#93200f", 0.12)
PLINTH = plaster("plinth", "#a02a17", 0.1)
PAPER = paper()
BRASS = metal("brass", "#c08a4a", 0.32)

# Wall and floor joined by a wide sweep, so the light has no corner to stop at.
sweep = [(-9, 0)] + [(1.6 + 0.9 * math.sin(a), 0.9 - 0.9 * math.cos(a)) for a in [i / 24 * math.pi / 2 for i in range(25)]] + [(2.5, 7)]
verts, faces = [], []
for y, z in sweep:
    verts += [(-9, y, z), (9, y, z)]
for i in range(len(sweep) - 1):
    faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
mesh("sweep", verts, faces, WALL, True)

# Left to right: a low plinth with the squat lamp, the tall lamp on the floor, a small one behind.
lathe([(0, 0.34), (0.5, 0.34), (0.5, 0)], (0.42, -0.1, 0), PLINTH)
lathe([(0, 0.92), (0.3, 0.92), (0.3, 0)], (1.62, 0.5, 0), PLINTH)

pleated([(0.1, 0.0), (0.3, 0.05), (0.42, 0.2), (0.44, 0.34), (0.36, 0.5), (0.2, 0.6), (0.085, 0.63)], 64, 0.046, (0.42, -0.1, 0.4), PAPER)
lathe([(0, 0.055), (0.13, 0.055), (0.13, 0.0)], (0.42, -0.1, 0.345), BRASS)
lathe([(0.086, 0), (0.09, 0.012), (0.03, 0.02), (0.012, 0.05), (0, 0.05)], (0.42, -0.1, 1.025), BRASS)
bulb((0.42, -0.1, 0.7), 0.06, 40)

pleated([(0.17, 0.0), (0.2, 0.25), (0.245, 0.62), (0.255, 0.95), (0.21, 1.28), (0.12, 1.45), (0.07, 1.48)], 44, 0.046, (1.16, 0.02, 0.07), PAPER, twist=0.9)
lathe([(0, 0.05), (0.16, 0.05), (0.16, 0.0)], (1.16, 0.02, 0.01), BRASS)
lathe([(0.072, 0), (0.076, 0.012), (0.026, 0.02), (0.012, 0.05), (0, 0.05)], (1.16, 0.02, 1.545), BRASS)
bulb((1.16, 0.02, 0.62), 0.045, 36)
bulb((1.16, 0.02, 1.12), 0.04, 26)

pleated([(0.05, 0.0), (0.2, 0.015), (0.275, 0.1), (0.26, 0.24), (0.15, 0.36), (0.06, 0.39)], 46, 0.036, (1.7, 0.46, 1.19), PAPER)
lathe([(0, 0.29), (0.012, 0.29), (0.012, 0.02), (0.1, 0.02), (0.1, 0.0)], (1.7, 0.46, 0.925), BRASS)
lathe([(0.062, 0), (0.065, 0.01), (0.022, 0.018), (0.01, 0.04), (0, 0.04)], (1.7, 0.46, 1.578), BRASS)
bulb((1.7, 0.46, 1.38), 0.04, 34)


def area(loc, target, size, power, color):
    d = bpy.data.lights.new("area", "AREA")
    d.size = size
    d.energy = power
    d.color = color
    o = bpy.data.objects.new("area", d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


# Late daylight from the left keeps the shadow side of the room readable.
area((-4.5, -3.2, 3.6), (0.4, 0.6, 0.8), 1.6, 440, (1.0, 0.78, 0.68))
world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (1.0, 0.5, 0.42, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.42

cam = bpy.data.cameras.new("cam")
cam.lens = 70
cam.dof.use_dof = True
cam.dof.aperture_fstop = 1.6
camera = bpy.data.objects.new("cam", cam)
camera.location = (0.26, -6.4, 1.18)
camera.rotation_euler = (Vector((0.26, 0, 0.92)) - camera.location).to_track_quat("-Z", "Y").to_euler()
cam.dof.focus_distance = 6.2
scene.collection.objects.link(camera)
scene.camera = camera

scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 10
scene.cycles.diffuse_bounces = 7
scene.cycles.transmission_bounces = 8
scene.cycles.sample_clamp_indirect = 6
scene.render.resolution_x = 3024
scene.render.resolution_y = 1964
scene.render.resolution_percentage = PERCENT
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
