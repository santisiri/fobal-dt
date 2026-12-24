import * as THREE from 'three'
import { createArm } from './coach-arm.js'
import { createSleeve } from './coach-sleeve.js'

const { smoothstep, lerp, clamp } = THREE.MathUtils

// Fixed coordinates on the open hand keep the freckles, folds and the
// extensor tendons in register while the finger joints flex. The three
// vertex channels are baked occlusion, nail bed and knuckle flush.
export function handSkin(tint = 0xffffff, relief = 1) {
  const skin = new THREE.MeshStandardMaterial({ color: tint, vertexColors: true, roughness: 0.64 })
  skin.onBeforeCompile = (shader) => {
    shader.uniforms.skinRelief = { value: relief }
    shader.vertexShader =
      'attribute float dorsal; varying float backWeight; varying vec2 handUv;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n backWeight=dorsal; handUv = uv * vec2(400.,600.) - vec2(192.,100.);',
      )
    shader.fragmentShader =
      /* glsl */ `
      varying vec2 handUv;
      varying float backWeight;
      uniform float skinRelief;
      float fleck(vec2 p) {
        vec3 f=fract(p.xyx*vec3(.1031,.11369,.13787));
        f+=dot(f,f.yzx+19.19);
        return fract((f.x+f.y)*f.z);
      }
      float tissue(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        vec2 a=f*f*(3.-2.*f);
        return mix(mix(fleck(i),fleck(i+vec2(1,0)),a.x),
                   mix(fleck(i+vec2(0,1)),fleck(i+vec2(1,1)),a.x),a.y);
      }
      float band(float x, float w) { return exp(-x*x/(w*w)); }
      float joint(vec2 q) {
        q.y+=.008*q.x*q.x+1.4*sin(.26*q.x);
        return band(q.x,17.)*(band(q.y,1.4)+.6*band(q.y+5.,.93)+.4*band(q.y-4.,1.1));
      }
      ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
        vec2 h=handUv;
        float nail=smoothstep(.43,.82,vColor.g);
        float grain=tissue(h*.53);
        float patches=tissue(h*.049);
        float sun=smoothstep(.77,.97,tissue(h*.178));
        float line=joint(h-vec2(72.,334.))+joint(h-vec2(-2.,355.))
                   +joint(h-vec2(-61.,321.))+joint(h-vec2(-104.,282.))
                   +joint(h-vec2(82.,379.))+joint(h-vec2(151.,223.));
        float back=band(h.y-144.,94.);
        float vein=back*band(h.x+.07*h.y-21.*sin(.015*h.y+1.)+6.*sin(.043*h.y),5.);
        vein+=back*.72*band(h.x-39.+.18*h.y+5.*sin(.067*h.y),3.6);
        float folds=joint(h-vec2(55.,264.))+joint(h-vec2(0.,260.))
                   +joint(h-vec2(-49.,245.))+joint(h-vec2(-83.,226.));
        vec3 skin=mix(vec3(.305,.136,.106),vec3(.316,.109,.087),vColor.b*.87);
        skin*=1.+.16*(grain-.5)+.24*(patches-.5)-.155*sun-.24*line-.145*folds;
        vein*=backWeight;
        skin*=1.-vec3(.18,.065,.047)*vein;
        float palm=(1.-backWeight)*band(h.y-155.,118.);
        float crease = band(h.y-202.-.23*h.x+.003*h.x*h.x,2.2) * band(h.x+31.,55.)
                     + band(h.y-172.-.27*h.x-.001*h.x*h.x,1.6) * band(h.x,84.)
                     + band(h.x-8.-.0052*(h.y-115.)*(h.y-115.),2.3)*band(h.y-123.,68.);
        skin*=1.+palm*(.26-.31*crease+.072*sin(h.x*.074+h.y*.038));
        skin*=mix(.5,1.,smoothstep(5.,58.,h.y));
        vec3 keratin=mix(vec3(.34,.169,.135),vec3(.415,.262,.199),smoothstep(421.,441.,h.y));
        diffuseColor.rgb*=vColor.r*mix(skin,keratin,nail);
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor=mix(.61+.12*(grain-.5),.435,nail);
      `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
        #include <normal_fragment_maps>
        float relief=skinRelief*(1.-nail)*(.20*grain-.44*line-.27*folds+.49*vein-.52*palm*crease);
        vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
        vec3 across=cross(dy,normal), along=cross(normal,dx);
        float det=dot(dx,across);
        vec3 slope=across*dFdx(relief)+along*dFdy(relief);
        normal=normalize(max(.001,abs(det))*normal-sign(det)*slope);
      `,
        )
  }
  return skin
}

export function createHand(model, photo) {
  const wrist = new THREE.Group()
  wrist.name = 'Muñeca de Beto'
  const hand = model.scene.getObjectByName('ManoBeto')
  const geo = hand.geometry
  // Taper the two hidden rings under the elastic. Otherwise the tail of
  // the mesh can poke through the cuff when the palm turns to the lens.
  const position = geo.attributes.position
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    if (y >= 2) continue
    const s = lerp(0.47, 1, smoothstep(y, -47, 2))
    position.setXYZ(i, position.getX(i) * s, y * (0.45 + 0.55 * s), position.getZ(i) * s)
  }
  const open = geo.morphAttributes.normal?.[hand.morphTargetDictionary.abrir]
  const normals = geo.attributes.normal
  const back = new Float32Array(normals.count)
  for (let i = 0; i < back.length; i++) {
    const z = open ? open.getZ(i) + (geo.morphTargetsRelative ? normals.getZ(i) : 0) : normals.getZ(i)
    back[i] = smoothstep(z, -0.6, 0.46)
  }
  geo.setAttribute('dorsal', new THREE.BufferAttribute(back, 1))
  hand.material = handSkin()
  hand.castShadow = hand.receiveShadow = true
  wrist.add(hand)
  const duplicate = () => rig(new THREE.Group().add(hand.clone()), true, photo)
  return { ...rig(wrist, false, photo), duplicate }
}

function rig(wrist, secondary, photo) {
  wrist.visible = false
  const hand = wrist.children[0]
  const arm = createArm()
  const sleeve = createSleeve(photo)
  wrist.add(sleeve.mesh)
  if (secondary) {
    wrist.name = 'Segunda muñeca de Beto'
    hand.name = 'ManoBeto2'
  }
  const bends = ['pulgar', 'indice', 'medio', 'anular', 'menique']
  const keys = hand.morphTargetDictionary
  const curl = hand.morphTargetDictionary.recoger
  const touch = hand.morphTargetDictionary.tocar
  const weights = hand.morphTargetInfluences
  weights.fill(0)

  // Solve the wrist from the pad of the fully bent index finger, in the
  // jacket's frame. The whole arm then rides the breathing and torso twist.
  const impact = new THREE.Euler(-0.415, 0.26, 1.105, 'ZXY')
  const pad = new THREE.Vector3(85, 389, -114)
  const target = new THREE.Vector3(14, -286, 233.85)
  const contact = target.clone().sub(pad.applyEuler(impact))

  function touchMedal(state, age) {
    const { lift, strike, beat, side, offsetX = 0, offsetY = 0 } = state
    const sign = side === 'left' ? -1 : 1
    const low = 1 - lift
    const poised = 1 - strike
    const firm = beat === 2 ? strike : 0
    const rebound = age >= 0 && age < 0.4 ? Math.sin(7.854 * age) ** 2 * poised : 0
    weights[curl] = 1 - smoothstep(lift, 0.27, 0.96)
    weights[touch] = strike * (1 - weights[curl])
    // The elbow comes forward first. Extend the index only on approach,
    // rock the wrist for each knock and let the other fingers fold back in.
    const arc = 4 * lift * low
    // Reflect the wrist and sleeve across the pendant in jacket space.
    // Local negative X scale needs matching Y and Z angle sign changes.
    // The tracked offset is already screen-relative on either side.
    const reach = contact.x - target.x + 90 * poised + 108 * low + 26 * arc - 10 * rebound
    const hover = lift * smoothstep(poised, 0, 1)
    wrist.scale.x = sign
    wrist.position.set(
      target.x + sign * reach + hover * clamp(offsetX, -70, 70),
      contact.y - 8 * poised - 524 * low + 18 * arc + 10 * rebound + hover * clamp(offsetY, -70, 70),
      contact.z + 36 * poised - 59 * low + 43 * arc - 1.3 * firm + 16 * rebound,
    )
    wrist.rotation.set(
      impact.x + 0.064 * poised + 0.16 * low,
      sign * (impact.y - 0.03 * poised - 0.18 * low + 0.054 * rebound),
      sign * (impact.z - 0.056 * poised - 0.175 * low + 0.034 * rebound),
      'ZXY',
    )
  }
  const pos = new THREE.Vector3(),
    rotation = new THREE.Quaternion()
  const angles = new THREE.Euler(0, 0, 0, 'ZXY')
  const up = new THREE.Vector3(0, 1, 0),
    axis = new THREE.Vector3()
  const eyes = new THREE.Vector3(9, 185, 0)
  function update(state, age, free, view, hint) {
    const effort = hint ? hint.weight * hint.raised : 0
    wrist.visible = !!(state || free || effort > 0.16)
    if (!wrist.visible) return 0
    weights.fill(0)
    hand.rotation.set(0, 0, 0, 'ZXY')
    wrist.scale.set(1, 1, 1)
    if (!state && !free) {
      const lift = smoothstep(effort, 0.16, 0.93)
      arm.hanging(wrist.position, hint.side, hint, lift)
      wrist.scale.x = hint.side
      wrist.quaternion.setFromUnitVectors(up, axis.subVectors(wrist.position, arm.elbow).normalize())
      weights[curl] = 1
      sleeve.fit(wrist, arm)
      return lift
    }
    if (state) touchMedal(state, age)
    if (free) followHand(state, free, view, hint)
    const side = Math.sign(wrist.scale.x)
    const raised = smoothstep(wrist.position.y, -1050, 115)
    const lift = Math.max(
      state ? Math.sqrt(state.lift) * (0.9 + 0.1 * state.strike) : 0,
      (free?.presence ?? 0) * (0.42 + 0.58 * raised),
      effort * 0.87,
    )
    arm.solve(wrist.position, side, lift, hint)
    sleeve.fit(wrist, arm)
    return lift
  }
  function followHand(state, free, view, hint) {
    // When the hand approaches the chest, give the solved fingertip
    // priority. At contact the index still meets the physical pendant.
    const amount = state ? 1 - Math.max(state.strike, smoothstep(state.lift, 0.15, 0.88)) : 1
    if (amount <= 0) return
    const sign = free.side === 'left' ? -1 : 1
    const scale = clamp(0.8 + 0.32 * free.size, 0.86, 1.18) * clamp((view?.halfWidth ?? 800) / 510, 0.81, 1)
    const roll = clamp(sign * 0.115 + free.angle * 0.34, -0.59, 0.59)
    const angle = clamp(free.angle - roll, -1.03, 1.03)
    const pitch = clamp(free.tilt * 0.55, -0.25, 0.3)
    // Leave room for the fingertips at the top, including after the
    // portrait camera reframes. Locate the palm, then solve for the wrist.
    const reachX = Math.max(
      55,
      (view?.halfWidth ?? 1050) * (view?.glass ?? 0.72) -
        (147 + 152 * Math.abs(Math.sin(roll + angle))) * scale,
    )
    const ceiling = (view?.y ?? -80) + (view?.halfHeight ?? 820) * 0.89 - 332 * scale
    const center = view?.x ?? 0
    const x = clamp(free.x * 396, center - reachX, center + reachX)
    const y = clamp(214 + free.y * 390, -398, Math.min(408, ceiling))
    const z = 559 + clamp((free.size - 0.48) * 330, -65, 260)
    // Start inside the resting sleeve and swing forward before the hand
    // clears the frame. The elbow leads on the way back down.
    const rise = free.presence
    const swing = rise * (1 - rise)
    pos.set(
      lerp(14 + sign * 470, x + 144 * scale * Math.sin(roll + angle), rise) + sign * 155 * swing,
      lerp(-1555, y - 144 * scale * Math.cos(roll + angle), rise),
      lerp(192, z, rise) + 782 * swing,
    )
    rotation.setFromEuler(angles.set(-0.05, 0, roll + sign * 0.59 * swing))
    // The palm comes from face-relative camera coordinates. Undo the
    // torso turn here, otherwise the same turn moves the fingers twice.
    if (hint) {
      axis.copy(pos).sub(eyes).applyQuaternion(hint.inverse).add(eyes)
      pos.lerp(axis, rise)
      rotation.premultiply(hint.inverse)
    }
    wrist.position.lerp(pos, amount)
    wrist.quaternion.slerp(rotation, amount)
    const s = lerp(1, scale, amount)
    wrist.scale.set(sign * s, s, s)
    hand.rotation.set(
      pitch * amount,
      Math.atan2(Math.sin(free.turn), Math.cos(free.turn)) * amount,
      sign * angle * amount,
      'ZXY',
    )
    weights[curl] *= 1 - amount
    weights[touch] *= 1 - amount
    if (keys.abrir !== undefined) {
      weights[keys.abrir] = amount
      for (let i = 0; i < 5; i++) {
        const f = free.fingers[i],
          key = bends[i]
        weights[keys[key]] = amount * f
        const mid = keys[key + 'Mitad']
        if (mid !== undefined) weights[mid] = amount * 4 * f * (1 - f)
      }
    }
  }
  return { wrist, update }
}
