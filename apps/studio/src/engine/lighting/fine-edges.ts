/**
 * A rounded edge draws a line of light. Once it is thinner than a pixel, the
 * few points at which a pixel is covered hit it here and miss it there, and
 * the line breaks into dashes that crawl while the view moves.
 *
 * So no edge is drawn thinner than a pixel, or than a part of one in a picture
 * of many sub-samples. That is closer to the truth: a wide edge takes a bit of
 * the bright side of a lid away, and spreads its line of light over two pixels.
 *
 * `measureEdges` finds the roundings of a model once and stores with each
 * vertex which way it moves when the radius grows. The vertex shader lets it
 * grow to that width, and the fragment shader takes back in light what the edge
 * gained in width. Rounding only ever removes material, and both ends of it
 * slide along the faces that it joins, so it covers nothing that lies next to it.
 */

/** Longest way of a point for each unit that the radius grows. Ways are stored as a share of it. */
export const LONGEST = 2.2

/**
 * For the vertex shader. `vEdge` is the way that the point went, in view space, and the share of its width that is
 * real. `vFilled` says how much of the least width the edge has room for. Most points are on no edge. As a loop this
 * costs them nothing, even where a driver works out both ways of a condition.
 */
export const GROW_PARS = /* glsl */ `
in vec4 edgeWay;
in vec2 edgeSize;
uniform float uPixel, uThinnest;
`
export const GROW = /* glsl */ `
vEdge = vec4(0.0, 0.0, 0.0, 1.0);
vFilled = 0.0;
for (bool rounded = edgeSize.x > 0.0; rounded; rounded = false) {
  vec3 way = edgeWay.xyz * ${LONGEST.toFixed(1)};
  float radius = edgeSize.x;
  float scale = length(modelMatrix[0].xyz);
  vEdge.xyz = mat3(modelViewMatrix) * way / scale;
  // The width of a pixel at that depth, as the mesh measures it.
  float pixel = -(modelViewMatrix * vec4(position, 1.0)).z * uPixel / (projectionMatrix[1][1] * scale);
  float least = pixel * uThinnest;
  radius = clamp(least, radius, edgeSize.y);
  vFilled = radius / max(least, 1e-6);
  transformed += way * (radius - edgeSize.x);
  vEdge.w = edgeSize.x / radius;
}
`

/**
 * For the fragment shader: `edgeShare` is how much of what is drawn as an edge is
 * one, and `edgeFace` the normal of the nearer of the two faces that it joins.
 * `patchy` is 1 for what had no room to fill its pixel. A realtime frame would still draw dashes there. `cramped` is 1
 * for the edges among that, which are those of gaps and wells.
 */
export const EDGE_SHARE = /* glsl */ `
float edgeShare = 1.0;
vec3 edgeFace = normal;
float patchy = uSteady, cramped = 0.0;
#ifndef FLAT_SHADED
  float missed = 1.0 - smoothstep(0.5, 0.9, vFilled);
  patchy *= missed;
  if (vFilled > 0.0) cramped = missed;
  // Faces hold the data of their rims too, but do not turn.
  if (vEdge.w < 0.98 && curved > 15.0 * vEdge.w && gl_FrontFacing) {
    edgeShare = max(vEdge.w, 0.01);
    curved /= edgeShare;
    // Normal and way run along together, and their difference points to where the two faces would meet.
    vec3 axis = vNormal - atMiddle(vEdge).xyz;
    float cosine = min(1.0 / max(length(axis), 1.0), 0.9999);
    axis = normalize(axis);
    vec3 across = normal - axis * dot(axis, normal);
    edgeFace = axis * cosine + across * (sqrt(1.0 - cosine * cosine) / max(length(across), 1e-4));
  }
#endif
`
