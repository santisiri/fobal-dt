import {
  AdditiveBlending,
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  GLSL3,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'
import { inflateSync } from 'three/addons/libs/fflate.module.js'
import { decodeCloud, stride, vertices } from './beto-cloud-data.js'
import { coordinates, cloudVertex, cloudFragment, screenVertex } from './beto-cloud-glsl.js'

export async function loadCloud(renderer, dir, source) {
  if (
    new URLSearchParams(location.search).get('nube') === '0' ||
    !(
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float')
    )
  )
    return null
  try {
    const res = await fetch(dir + 'cabeza.bin')
    if (!res.ok) throw Error('Falta cabeza.bin')
    const cloud = decodeCloud(inflateSync(new Uint8Array(await res.arrayBuffer())), source)
    if (!cloud) throw Error('Registro volumétrico incompatible')
    return cloud
  } catch (error) {
    console.warn('Beto conserva el relieve fotográfico.', error)
    return null
  }
}

function ellipsoids({ count, packed, colors }) {
  const quad = new PlaneGeometry(2, 2)
  const geo = new InstancedBufferGeometry()
  geo.setIndex(quad.index)
  geo.setAttribute('position', quad.attributes.position)
  geo.instanceCount = count
  for (const [k, name] of ['leftLight', 'frontLight', 'rightLight'].entries()) {
    const color = new Uint8Array(count * 3)
    for (let i = 0; i < count; i++) for (let j = 0; j < 3; j++) color[i * 3 + j] = colors[9 * i + k * 3 + j]
    geo.setAttribute(name, new InstancedBufferAttribute(color, 3, true))
  }
  const bytes = new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength)
  for (const [name, offset, size] of [
    ['origin', 0, 4],
    ['oct', 4, 2],
    ['indices', 6, 4],
    ['influence', 10, 4],
  ]) {
    const weights = name === 'influence'
    const out = weights ? new Uint8Array(count * size) : new Int16Array(count * size)
    for (let i = 0; i < count; i++) {
      const start = i * stride + offset
      for (let j = 0; j < size; j++) out[i * size + j] = weights ? bytes[start * 2 + j] : packed[start + j]
    }
    geo.setAttribute(name, new InstancedBufferAttribute(out, size, weights || name === 'oct'))
  }
  return geo
}
function sceneOf(geo, config) {
  const scene = new Scene()
  const obj = new Mesh(geo, new ShaderMaterial({ ...config, depthTest: false, depthWrite: false }))
  obj.frustumCulled = false
  scene.add(obj)
  return scene
}
function buffer(width, height, count = 1) {
  return new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    count,
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  })
}
export function bindCloud(asset, head, rig, data) {
  const { position, gnmRest } = rig.attributes
  if (!asset || position.count !== vertices || gnmRest.count !== vertices) return null
  const photo = head.material
  const grid = head.geometry
  const g = grid.parameters
  const map = buffer(g.widthSegments * 2, g.heightSegments * 2, 3)
  const field = buffer(744, 1020, 2)
  const viewer = new OrthographicCamera()
  const style = new URLSearchParams(location.search).get('nube')
  const inspect = { value: style === 'puntos' }
  const reg = sceneOf(grid, {
    uniforms: photo.uniforms,
    vertexShader: photo.vertexShader,
    defines: { CLOUD_MAP: 1 },
    side: DoubleSide,
    glslVersion: GLSL3,
    fragmentShader: coordinates,
  })
  const shape = new DataTexture(new Float32Array(256 * 70 * 4), 256, 70, undefined, FloatType)
  const shot = new Vector4(),
    shift = new Vector2(),
    eye = new Vector3()
  const actorClip = new Matrix4()
  const shared = { eye: { value: eye }, inspect }
  const view = new Vector4()
  const cloud = sceneOf(ellipsoids(asset), {
    uniforms: {
      ...shared,
      movements: { value: map.textures[0] },
      shape: { value: shape },
      shot: { value: shot },
      view: { value: view },
      shift: { value: shift },
      exterior: { value: asset.outer },
      turn: photo.uniforms.turn,
    },
    transparent: true,
    premultipliedAlpha: true,
    blending: AdditiveBlending,
    glslVersion: GLSL3,
    vertexShader: cloudVertex,
    fragmentShader: cloudFragment,
  })
  const display = new ShaderMaterial({
    uniforms: {
      ...photo.uniforms,
      ...shared,
      moments: { value: field.texture },
      radiance: { value: field.textures[1] },
      baseOnly: { value: style === 'base' },
      actorClip: { value: actorClip },
      opticalMap: { value: map.textures[1] },
      lightMap: { value: map.textures[2] },
    },
    defines: { CLOUD_RESOLVE: 1 },
    vertexShader: screenVertex,
    fragmentShader: photo.fragmentShader,
    transparent: true,
    depthWrite: false,
  })
  const quad = new PlaneGeometry(2, 2)
  const color = new Color()
  data.cloudCount = String(asset.count)
  function select(on) {
    head.material = on ? display : photo
    head.geometry = on ? quad : grid
    data.cloud = on ? 'ready' : 'off'
  }
  select(true)
  function render(renderer, camera, raw) {
    const active = !raw && data.skipCloud !== 'true'
    select(active)
    if (!active) return
    inspect.value = style === 'puntos' || data.cloudInspect === 'true'
    const buffer = shape.image.data
    const a = position.array,
      b = gnmRest.array
    let travel = 0
    for (let i = 0; i < vertices; i++) {
      const k = i * 3,
        j = i * 4
      buffer[j] = a[k] - b[k]
      buffer[j + 1] = a[k + 1] - b[k + 1]
      buffer[j + 2] = a[k + 2] - b[k + 2]
      travel = Math.max(travel, Math.abs(buffer[j]), Math.abs(buffer[j + 1]), Math.abs(buffer[j + 2]))
    }
    data.cloudTravel = travel.toFixed(2)
    shape.needsUpdate = true
    camera.updateMatrixWorld()
    head.updateWorldMatrix(true, false)
    eye.setFromMatrixPosition(camera.matrixWorld)
    head.worldToLocal(eye)
    actorClip
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(head.matrixWorld)
    const { turn, motion } = photo.uniforms
    const yaw = turn.value.x
    // Reconstruct the angle of the registered exposure, separately from
    // the residual tilt supplied by the head motion at this instant.
    const pitch = motion.value.z
    const lift = pitch * (pitch > 0 ? 1.4 : 1.22) - turn.value.y
    shot.set(Math.cos(yaw), Math.sin(yaw), Math.cos(lift), Math.sin(lift))
    const targetYaw = yaw + turn.value.z
    const targetLift = lift + turn.value.y
    view.set(Math.cos(targetYaw), Math.sin(targetYaw), Math.cos(targetLift), Math.sin(targetLift))
    shift.set(0, ((pitch > 0 ? 2 : 8.4) * lift * 180) / Math.PI / (pitch > 0 ? 1.4 : 1.22))
    const previous = renderer.getRenderTarget(),
      shadows = renderer.shadowMap.enabled
    const alpha = renderer.getClearAlpha(),
      auto = renderer.autoClear
    renderer.getClearColor(color)
    try {
      renderer.shadowMap.enabled = false
      renderer.autoClear = false
      renderer.setClearColor(0, 0)
      renderer.setRenderTarget(map)
      renderer.clear(true, false, false)
      renderer.render(reg, viewer)
      renderer.setRenderTarget(field)
      renderer.clear(true, false, false)
      renderer.render(cloud, viewer)
    } finally {
      renderer.setClearColor(color, alpha)
      renderer.setRenderTarget(previous)
      renderer.autoClear = auto
      renderer.shadowMap.enabled = shadows
    }
  }
  return { render }
}
