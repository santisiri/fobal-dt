import { hairRoots } from './coach-roots.js'
import { ascensoPigment, ascensoFolds } from './coach-ascenso.js'
import { browTint } from './coach-brows.js'
import { createComplexionMap, complexion } from './coach-complexion.js'
import { lidSkin, browFolds } from './coach-lids.js'
import * as THREE from 'three'

const { clamp } = THREE.MathUtils
const { min } = Math

// Let the movable cheek pads follow the mouth without slowing the articulation
// itself. Never carry a previous expression over a seek or a suspended tab.
function follow(current, target, dt, rise, fall) {
  if (!(dt > 0 && dt < 0.2)) return target
  return target + (current - target) * Math.exp(-dt * (target > current ? rise : fall))
}

export function createSkin(photo, expression, reference) {
  const cheeks = [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)]
  const orbits = [new THREE.Vector3(), new THREE.Vector3()]
  const mouth = new THREE.Vector3()
  const material = skinMaterial(photo, expression, cheeks, orbits, mouth, reference)
  let last
  function update(p, t, { close, spread, rounded, upperLip, aperture }, weight) {
    const dt = t - last
    last = t
    const seal = min(1, p.press + 0.38 * close * p.jaw + 0.53 * p.rollLower)
    mouth.x = follow(mouth.x, seal, dt, 40, 24)
    mouth.y = follow(mouth.y, rounded, dt, 35, 21)
    mouth.z = min(1, 0.85 * aperture + 0.7 * spread)
    weight('mentalis', mouth.x)

    for (const [i, suffix] of ['Left', 'Right'].entries()) {
      const cheek = cheeks[i]
      const smile = p['smile' + suffix] * (1 - 0.46 * p.pucker)
      const squint = p['squint' + suffix]
      const frown = p['frown' + suffix] * (1 - smile)
      // Lift, gather and orbital compression can overlap. The cheek can
      // keep the lower lid engaged after the brow has begun to release.
      const orbit = orbits[i]
      const brow = p['brow' + suffix]
      const liftBrow = Math.max(0, brow) * (1 - 0.43 * p.browInner)
      const knit = Math.max(0, -brow)
      const load = min(1, Math.max(squint, 0.51 * smile, 0.18 * knit) + 0.085 * p.noseSneer)
      orbit.x = follow(orbit.x, min(1, liftBrow + 0.33 * p.browInner), dt, 30, 14)
      orbit.y = follow(orbit.y, min(1, knit + 0.19 * p.noseSneer), dt, 33, 16)
      orbit.z = follow(orbit.z, load, dt, 42, 20)
      weight('browUp' + suffix, 0.8 * liftBrow + 0.2 * Math.max(0, orbit.x - 0.33 * p.browInner))
      weight('browDown' + suffix, 0.79 * knit + 0.21 * orbit.y)
      // The corners can pull back without the eyes tightening. An actual
      // squint recruits the orbital part even with the mouth at rest.
      const lift = min(1, 0.73 * smile + 0.68 * squint + 0.17 * upperLip + 0.12 * spread)
      const fold = clamp(
        0.91 * smile +
          0.32 * spread +
          0.52 * upperLip +
          0.38 * p.noseSneer +
          0.15 * squint -
          0.18 * rounded -
          0.22 * p.cheekPuff,
        0,
        1,
      )
      cheek.x = smile
      cheek.y = follow(cheek.y, lift, dt, 21, 12)
      cheek.z = follow(cheek.z, fold, dt, 32, 19)
      cheek.w = frown
      weight('smile' + suffix, smile)
      weight('frown' + suffix, frown)
      weight('cheekRaise' + suffix, cheek.y)
      weight('compression' + suffix, cheek.z)
    }
  }
  return { material, cheeks, orbits, update }
}

// Fine creases live on the undeformed surface, following the same skin
// vertices through a head turn. Fade subpixel detail at mirror distance.
const details = /* glsl */ `
  varying vec3 bindPoint;
  varying float pixel;
  uniform vec4 expression, leftCheek, rightCheek;
  uniform vec3 leftOrbit, rightOrbit;
  uniform vec3 mouthMotion;
  uniform sampler2D complexionMap;

  float furrow(float d, float width) {
    float r = inversesqrt(width * width + pixel * pixel);
    return width * r * exp(-d * d * r * r);
  }

  // x is signed relief, y is local occlusion, z is cheek compression.
  vec3 relief(vec3 p, vec4 muscle) {
    float raised = muscle.y, folded = muscle.z;
    float a = abs(p.x - 6. * (1. - smoothstep(47.,242.,p.y)));
    float surface = smoothstep(119.,186.,p.z);
    float outer = abs(p.x) - 129.;
    float arc = abs(p.x) - 91.;
    float eye = p.y - 243. + .8 * sign(p.x);
    float fan = smoothstep(-5.,11.,outer)*(1.-smoothstep(23.,55.,outer));
    float sweep = eye + .003*outer*outer;
    float rays = fan * raised * (
        .75 * furrow(sweep - .23*outer - 2.,1.2)
      + .95 * furrow(sweep + .14*outer + 3.,1.55)
      + .68 * furrow(sweep + .49*outer + 8.,1.28));
    float bag = eye + 24. - .0042*arc*arc;
    float lower = raised * (1.-smoothstep(21.,51.,abs(arc-3.))) *
      (furrow(bag,2.15) + .38*furrow(bag+6.+.04*arc,1.4));

    // The roll adjacent to the crease is actual geometry in cabeza.py.
    // Add just its narrow contact shadow and the bend towards the dimple.
    float along = clamp((142.-p.y)/115.,0.,1.);
    float line = a - (49.+40.*along+9.*sin(3.141593*along));
    float span = smoothstep(22.,60.,p.y)*(1.-smoothstep(130.,149.,p.y));
    float groove = folded * span * furrow(line,3.7);
    float dimple = muscle.x * furrow(a-88.+.19*(p.y-49.),4.7)*furrow(p.y-48.,14.);
    float down = muscle.w * furrow(a-86.+.24*(p.y-20.),5.)*furrow(p.y-17.,27.);
    float press = mouthMotion.x*furrow(p.y-5.-.003*a*a,4.9)*furrow(a,41.);
    float pocket = mouthMotion.y*furrow(a-86.-.35*(p.y-56.),11.)*furrow(p.y-54.,25.);
    float cheek = furrow(a-108.,56.)*furrow(p.y-162.,54.);
    float height = -.52*rays-.71*lower-1.34*groove-1.02*dimple-.94*down-.86*press-.85*pocket;
    float occlusion = .17*rays+.15*lower+.19*groove+.29*dimple+.16*down+.17*press+.09*pocket;
    return surface*vec3(height,occlusion,raised*cheek);
  }
`

// A local approximation to subsurface scattering. Convolve the diffuse
// cosine with a distribution of nearby normals. The wider red lobe crosses
// the light terminator first. Keep the specular response on the surface.
const skinLighting = /* glsl */ `
  vec3 dermisNormal;
  float curvature, flesh, thinSkin;

  // Exact integral of max(0,x) over [cosine-width,cosine+width].
  // The denominator compensates for energy spread into the dark hemisphere.
  vec3 diffuseBand(float cosine, vec3 width) {
    vec3 t = max(width-abs(cosine),0.);
    return (max(0.,cosine) + .25*t*t/width) / (1. + width*width/3.);
  }

  void skinLight(const in IncidentLight lamp, const in vec3 positionVS,
      const in vec3 n, const in vec3 viewDir, const in vec3 coatNormal,
      const in PhysicalMaterial skin, inout ReflectedLight result) {
    RE_Direct_Physical(lamp,positionVS,n,viewDir,coatNormal,skin,result);
    vec3 L=lamp.direction;
    float nl=dot(dermisNormal,L);
    vec3 spread=vec3(.46,.235,.15)*(.62+.98*curvature);
    vec3 irradiance=mix(diffuseBand(nl,spread*.42),diffuseBand(nl,spread),.72);
    vec3 delta=(irradiance-max(0.,dot(n,L)))*flesh;

    // Light through the thin edges of the pinna, nasal wings and lips.
    // Attenuate oblique paths and suppress rays from the camera side.
    float behind=smoothstep(.02,.82,-dot(viewDir,L));
    float back=max(0.,-nl);
    vec3 through=thinSkin*behind*back*vec3(.88,.18,.07);
    result.directDiffuse+=lamp.color*BRDF_Lambert(skin.diffuseContribution)*
                          (.96*delta+through);
  }
  #undef RE_Direct
  #define RE_Direct skinLight
`

// Use a second cylindrical UV projection on the rear jaw and under the
// chin. Its bind coordinates remain attached to the skin during expressions.
function skinMaterial(photo, expression, cheeks, orbits, mouth, reference) {
  const atlas = photo.clone()
  atlas.flipY = false
  atlas.needsUpdate = true
  const material = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: 0.68 })
  if (reference) material.defines.ASCENSO = 1
  const marks = createComplexionMap()
  const bufferSize = { value: new THREE.Vector2() }
  material.onBeforeRender = (renderer) => renderer.getDrawingBufferSize(bufferSize.value)
  material.onBeforeCompile = (shader) => {
    if (reference) shader.uniforms.ascensoPhoto = { value: reference }
    shader.uniforms.complexionMap = { value: marks }
    shader.uniforms.expression = { value: expression }
    shader.uniforms.leftCheek = { value: cheeks[0] }
    shader.uniforms.rightCheek = { value: cheeks[1] }
    shader.uniforms.leftOrbit = { value: orbits[0] }
    shader.uniforms.rightOrbit = { value: orbits[1] }
    shader.uniforms.mouthMotion = { value: mouth }
    shader.uniforms.bufferSize = bufferSize
    shader.vertexShader =
      'varying vec3 bindPoint; varying float pixel; uniform vec2 bufferSize;\n' +
      shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nbindPoint = position;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
        pixel = 1.08 * gl_Position.w / (bufferSize.y * projectionMatrix[1][1] * length(modelViewMatrix[1].xyz));`,
        )
    shader.fragmentShader =
      (reference ? 'uniform sampler2D ascensoPhoto;\n' : '') +
      details +
      shader.fragmentShader
        .replace(
          '#include <lights_physical_pars_fragment>',
          '#include <lights_physical_pars_fragment>\n' + skinLighting,
        )
        .replace(
          '#include <map_fragment>',
          `
      #include <map_fragment>
      vec3 p=bindPoint-vec3(9.,0.,0.);
      float side=sign(p.x);
      float temple=1.-smoothstep(111.,187.,p.z);
      float ear=smoothstep(179.,209.,abs(p.x))*(1.-smoothstep(24.,52.,p.z))*
        smoothstep(61.,111.,p.y)*(1.-smoothstep(242.,279.,p.y));
      float angle=atan(abs(p.x),p.z);
      // Turn the UVs below the temple without pinning an entire vertical
      // strip to a single row of the portrait. Keep away from the ear.
      float u=143.+p.z*.24+sin(.032*p.y)*7.;
      float v=clamp(617.-p.y-11.*angle,380.,656.);
      v=mix(v,464.-.38*(p.y-203.)+.123*p.z,smoothstep(104.,218.,p.y));
      float ramus=1.-smoothstep(92.,174.,p.y);
      // Project a small area of stubble along the side of the jaw. Pull
      // out of the frontal UVs before they stretch around the jaw angle.
      u=mix(u,105.+.37*p.z+.07*p.y,ramus);
      v=mix(v,598.-p.y*.60+.11*p.z,ramus);
      vec3 cheek=texture2D(map,vec2(636.+side*u,v)/1254.,1.8).rgb;
      cheek=mix(cheek,min(cheek,vec3(.154,.082,.054)),ramus*.83);
      float beard=1.-smoothstep(-57.,-13.,p.y);
      vec3 chin=texture2D(map,vec2(636.+p.x*.7,595.+p.z*.51)/1254.).rgb;
      float nape=1.-smoothstep(-110.,77.,p.z);
      float weight=max(temple,smoothstep(.61,1.1,angle)*ramus)*(1.-smoothstep(249.,316.,p.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,cheek*(1.-.43*nape),weight);
      diffuseColor.rgb=mix(diffuseColor.rgb,chin,beard*(1.-smoothstep(149.,228.,p.z)));
      diffuseColor.rgb*=.20+.8*smoothstep(-111.,-12.,p.z);

      // Side projection onto the pinna. Use unlit pigment instead of
      // stretching a thin strip of the portrait over the recessed folds.
      // Blender's per-vertex occlusion is applied after this stage.
      float lobe=ear*(1.-smoothstep(112.,156.,p.y));
      float bowl=furrow(p.y-178.,25.)*furrow(p.z+9.,20.);
      vec2 auricle=vec2(636.+side*(112.+.62*p.z),467.-.54*(p.y-182.));
      vec3 tissue=texture2D(map,auricle/1254.,1.25).rgb;
      vec3 pinna=mix(vec3(.263,.12,.079),tissue*vec3(1.12,.92,.85),.19);
      pinna*=1.-.31*bowl+.07*lobe;
      diffuseColor.rgb=mix(diffuseColor.rgb,pinna,ear);

      // A neutral glabella needs softer contrast than the furrow in the
      // source material. Reintroduce the crease as the brows knit together.
      float faceFront=smoothstep(172.,212.,p.z);
      vec3 tension=mix(leftOrbit,rightOrbit,smoothstep(-24.,24.,p.x));
      float innerBrow=(1.-smoothstep(16.,41.,abs(p.x)))
                       *smoothstep(252.,282.,p.y)*(1.-smoothstep(307.,353.,p.y));
      vec3 forehead=texture2D(map,vec2(636.+p.x,560.-p.y)/1254.).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,forehead*.84,faceFront*innerBrow*.8*(1.-.68*tension.y));
      float wrinkles=faceFront*smoothstep(319.,353.,p.y)*(1.-smoothstep(369.,398.,p.y));
      vec3 soft=texture2D(map,vMapUv,2.1).rgb;
      diffuseColor.rgb+=wrinkles*(diffuseColor.rgb-soft)*(.71*tension.x-.31);
      ${browTint}

      // Separate facial hair from its low-frequency pigment. Bright stubble
      // in the atlas would otherwise turn into long streaks on the moving jaw.
      float jawX=abs(p.x-6.);
      float beardLine=max(1.-smoothstep(-47.,-8.,p.y),
        smoothstep(71.,117.,jawX-p.y*.51));
      float moustache=(1.-smoothstep(70.,96.,jawX))*
        smoothstep(51.,68.,p.y+.002*jawX*jawX)*
        (1.-smoothstep(94.,115.,p.y+.0035*jawX*jawX));
      float stubble=smoothstep(137.,194.,p.z)*max(beardLine,moustache)*
        (1.-smoothstep(144.,219.,p.y));
      vec3 pigment=mix(soft,diffuseColor.rgb,.26+.74*temple);
      pigment*=1.-.24*smoothstep(.11,.29,pigment.r);
      diffuseColor.rgb=mix(diffuseColor.rgb,pigment,stubble);
      // Oblique projection stretches pale stubble in the frontal atlas.
      // Retain its broad colour, letting the mesh supply individual hairs.
      float beardSide=smoothstep(.34,.78,angle)*smoothstep(39.,96.,p.z)*
        (1.-smoothstep(89.,192.,p.y))*smoothstep(-65.,0.,p.y);
      vec3 baseTone=mix(vec3(.149,.078,.054),vec3(.243,.122,.084),smoothstep(48.,164.,p.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,baseTone,.67*beardSide);

      ${reference ? ascensoPigment : ''}
      ${hairRoots}
      ${lidSkin}
      float lip=faceFront*(1.-smoothstep(54.,78.,abs(p.x-6.)))*
        (1.-smoothstep(7.,17.,abs(p.y-46.)));
      diffuseColor.rgb*=mix(vec3(1.),vec3(1.07,.97,.95),lip);

      vec4 muscle=mix(leftCheek,rightCheek,smoothstep(-12.,12.,p.x));
      vec3 detail=relief(p,muscle);
      detail.x+=lidRelief;
      ${browFolds}
      ${reference ? ascensoFolds : ''}
      float faceX=abs(p.x);
      float orbit=faceFront*furrow(lidX,55.)*furrow(p.y-247.,38.);
      float nose=faceFront*furrow(faceX,51.)*furrow(p.y-161.,72.);
      float wing=faceFront*furrow(faceX-40.,18.)*furrow(p.y-124.,19.);
      float skinMask=smoothstep(85.,186.,p.z)*smoothstep(16.,118.,p.y)*
        (1.-smoothstep(356.,431.,p.y));
      float malar=skinMask*furrow(faceX-108.,71.)*furrow(p.y-165.,69.);
      thinSkin=ear*(.19+.48*smoothstep(207.,243.,faceX))*(1.-.54*bowl)+
               .15*lobe+.34*wing+.26*lip+.17*lid;
      flesh=clamp(.87*skinMask+.72*lip+.87*ear,0.,.94);
      // The front atlas contains a hot spot from the original side light.
      // Reduce its fixed contrast so the highlights can follow the head.
      vec3 pores=diffuseColor.rgb-soft;
      float poreHeight=dot(pores,vec3(.30,.56,.14));
      float wetZone=clamp(.54*malar+.48*nose+.71*lip+.47*lid,0.,1.);
      float clearSkin=skinMask*(1.-orbit)*(1.-smoothstep(365.,410.,p.y));
      diffuseColor.rgb-=clearSkin*(.14*pores + .31*max(pores,vec3(0.)))*(1.-.76*beardSide);
      diffuseColor.rgb*=1.-.36*clearSkin*smoothstep(.18,.61,soft.r);
      diffuseColor.rgb*=vec3(1.)+vec3(.064,.022,.018)*malar+vec3(.10,.048,.034)*orbit;
      // Soften static creases as the skin stretches, retain pores on a
      // contracting cheek. A slight warm shift helps in the cool fill light.
      float stretchZone=faceFront*smoothstep(63.,96.,abs(p.x))*
        (1.-smoothstep(95.,165.,p.y))*smoothstep(-32.,47.,p.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,soft,.26*stretchZone*mouthMotion.z);
      diffuseColor.rgb*=vec3(1.)+vec3(.072,-.013,-.021)*detail.z;
      diffuseColor.rgb*=1.-detail.y;
      ${complexion}
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor=clamp(roughnessFactor+skinRoughness-.15*wetZone-.096*lip-.042*detail.z+
            .09*detail.y-.075*clearSkin*clamp(poreHeight*7.,-.4,.45),.39,.81);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      #include <normal_fragment_maps>
      dermisNormal=normal;
      vec3 sx=dFdx(bindPoint), sy=dFdy(bindPoint);
      float bend=length(dFdx(normal))/max(length(sx),.1)+
                 length(dFdy(normal))/max(length(sy),.1);
      curvature=smoothstep(.006,.077,bend);
      // Reconstruct the relief gradient on the moving surface, in view space.
      // Keep the height and the sampling distances in the same model units.
      vec3 tangentX=normalize(-dFdx(vViewPosition))*length(sx);
      vec3 tangentY=normalize(-dFdy(vViewPosition))*length(sy);
      vec3 across=cross(tangentY,normal), along=cross(normal,tangentX);
      float det=dot(tangentX,across);
      float grain=clearSkin*(1.-.91*beardSide)*clamp(poreHeight,-.15,.15)*1.35;
      vec3 grad=dFdx(detail.x+grain)*across+dFdy(detail.x+grain)*along;
      normal=normalize(max(abs(det),.04)*normal-sign(det)*grad);
      dermisNormal=normalize(mix(dermisNormal,normal,.36));
    `,
        )
  }
  return material
}
