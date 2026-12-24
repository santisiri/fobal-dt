import {
  DepthTexture,
  Matrix4,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OrthographicCamera,
  Scene,
  Vector2,
  WebGLRenderTarget,
} from 'three'

// The colour fields are warped to the display. Visibility must still be
// evaluated along the rays that saw the actor, before that warp. The base,
// profile and optional video cameras share one Z buffer in GNM head units.
const resolution = 640
const span = 1440
export function captureCamera(camera, yaw, pitch) {
  camera.rotation.set(-MathUtils.degToRad(pitch), -MathUtils.degToRad(yaw), 0, 'XYZ')
  camera.position.set(0, 0, span * 0.5).applyQuaternion(camera.quaternion)
  camera.position.x += 9
  camera.position.y += 201
  camera.updateMatrixWorld()
}

export function captureAngles(yaw, pitch) {
  const side = Math.sign(yaw)
  return [[MathUtils.clamp(yaw, -30, 30), MathUtils.clamp(pitch, -16, 16)], side < 0 ? [-52, -2] : [48, -5]]
}

export function createVisibility(parts, mode, hasSweep = false) {
  const enabled = mode !== '0'
  const width = (hasSweep ? 3 : 2) * resolution
  const buffer = new WebGLRenderTarget(width, resolution, {
    depthTexture: new DepthTexture(width, resolution),
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    stencilBuffer: false,
  })
  const scene = new Scene()
  const material = new MeshBasicMaterial({ colorWrite: false })
  // Share the animated buffers. Neither a skinned rest pose nor last
  // frame's head transform is an accurate occluder for the lips.
  const surfaces = parts.map((part) => {
    const surface = new Mesh(part.geometry, material)
    surface.frustumCulled = false
    surface.matrixAutoUpdate = false
    scene.add(surface)
    return surface
  })
  const headFromWorld = new Matrix4()
  const camera = new OrthographicCamera(-352, 352, 352, -352, 1, span + 1)
  const clips = [new Matrix4(), new Matrix4(), new Matrix4()]
  const gain = new Vector2()
  const uniforms = {
    captureClip: { value: clips },
    captureDepth: { value: buffer.depthTexture },
    captureGain: { value: gain },
    inspectDepth: { value: mode === 'mapa' },
  }
  function draw(renderer, yaw, pitch, profile, sweep) {
    gain.set(enabled ? MathUtils.smoothstep(Math.abs(yaw), 14, 31) : 0, enabled && profile > 0.001 ? 1 : 0)
    const third = enabled && hasSweep && sweep
    if (!gain.x && !gain.y && !third) return
    parts[0].updateWorldMatrix(true, false)
    headFromWorld.copy(parts[0].matrixWorld).invert()
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      surfaces[i].visible = part.visible
      if (i !== 0) part.updateWorldMatrix(true, false)
      surfaces[i].matrix.multiplyMatrices(headFromWorld, part.matrixWorld)
    }
    const prev = renderer.getRenderTarget()
    const shadows = renderer.shadowMap.enabled
    const auto = renderer.autoClear
    const angles = captureAngles(yaw, pitch)
    if (third) angles.push(sweep)
    try {
      renderer.shadowMap.enabled = false
      renderer.autoClear = false
      let clear = true
      for (let i = 0; i < angles.length; i++) {
        if ((i === 0 && !gain.x) || (i === 1 && !gain.y)) continue
        captureCamera(camera, ...angles[i])
        clips[i]
          .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          .multiply(headFromWorld)
        buffer.viewport.set(i * resolution, 0, resolution, resolution)
        renderer.setRenderTarget(buffer)
        if (clear) renderer.clearDepth()
        clear = false
        renderer.render(scene, camera)
      }
    } finally {
      renderer.setRenderTarget(prev)
      renderer.autoClear = auto
      renderer.shadowMap.enabled = shadows
    }
  }
  function dispose() {
    buffer.dispose()
    material.dispose()
  }
  return { uniforms, draw, dispose }
}

export const captureVertex = `
uniform mat4 captureClip[3];
varying vec3 depthBase, depthSide, depthSweep;
`
export const capturePosition = `
  vec4 surfaceWorld=modelMatrix*vec4(position,1.);
  depthBase=(captureClip[0]*surfaceWorld).xyz*.5+.5;
  depthSide=(captureClip[1]*surfaceWorld).xyz*.5+.5;
  depthSweep=(captureClip[2]*surfaceWorld).xyz*.5+.5;
`
export const captureFragment = `
varying vec3 depthBase, depthSide, depthSweep;
uniform highp sampler2D captureDepth;
uniform vec2 captureGain;
uniform bool inspectDepth;
float visibleSurface(vec3 projected,float layer,float gain) {
  if(gain<=0.) return 1.;
  vec2 uv=projected.xy;
  if(min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y))<.003) return 1.-gain;
  // Compare before filtering. Averaging depths would invent a layer
  // between the edge of a nostril and the cheek behind it.
  vec2 grid=(uv+vec2(layer,0.))*${resolution}.-.5;
  ivec2 at=ivec2(floor(grid));
  vec2 f=fract(grid);
  vec4 front=vec4(texelFetch(captureDepth,at,0).r,
    texelFetch(captureDepth,at+ivec2(1,0),0).r,
    texelFetch(captureDepth,at+ivec2(0,1),0).r,
    texelFetch(captureDepth,at+ivec2(1,1),0).r);
  vec4 gap=(projected.z-front)*${span}.;
  vec4 hidden=smoothstep(vec4(3.),vec4(10.),gap);
  return 1.-gain*mix(mix(hidden.x,hidden.y,f.x),mix(hidden.z,hidden.w,f.x),f.y);
}
`
