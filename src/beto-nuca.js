import { BufferAttribute, TextureLoader, Vector4, MathUtils } from 'three'

// Each visible vertex on the OpenXR skin has three fixed projections.
// Movement comes from the GNM neck and jaw, never from screen-space UVs.
const count = 17821
export function napeCoordinates(bytes) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== 12 * count) return null
  return {
    sides: new BufferAttribute(new Uint16Array(bytes, 0, count * 4), 4, true),
    throat: new BufferAttribute(new Uint16Array(bytes, 8 * count, count * 2), 2, true),
  }
}
export async function loadNape() {
  const url = import.meta.env.BASE_URL + 'art/beto-nuca/'
  const [buffer, atlas] = await Promise.all([
    fetch(url + 'anclajes.bin').then((res) => (res.ok ? res.arrayBuffer() : null)),
    new TextureLoader().loadAsync(url + 'piel.webp'),
  ])
  const coords = napeCoordinates(buffer)
  if (!coords || atlas.image.width !== 896 || atlas.image.height !== 2560) {
    atlas.dispose()
    throw Error('Registro de orejas y cuello incompleto')
  }
  atlas.name = 'Beto · Orejas y cuello de HappyWan'
  atlas.flipY = false
  atlas.anisotropy = 4
  return { coords, atlas }
}

// Broaden each auricle in local space. The attachment stays on the
// cheek, the free rim turns back, the soft lobe hangs below the ridge.
// GNM rebuilds position from rest before each application.
export function fitPinna(geometry) {
  const { gnmRest: rest, position } = geometry.attributes
  const { smoothstep } = MathUtils
  const cartilage = []
  for (let i = 0; i < rest.count; i++) {
    const x = rest.getX(i) - 9,
      y = rest.getY(i),
      z = rest.getZ(i)
    const mask =
      smoothstep(Math.abs(x), 199, 222) *
      smoothstep(y, 58, 99) *
      (1 - smoothstep(y, 214, 261)) *
      smoothstep(z, -106, -72) *
      (1 - smoothstep(z, 1, 42))
    if (mask < 0.001) continue
    const rim = smoothstep(Math.abs(x), 218, 254)
    const lobe = 1 - smoothstep(y, 95, 132)
    cartilage.push([
      i,
      mask * Math.sign(x) * (rim * 3.4 + lobe),
      -mask * (2.8 * lobe + 1.6 * rim),
      mask * (z + 31) * 0.19,
    ])
  }
  return () => {
    for (const [i, x, y, z] of cartilage) {
      position.setXYZ(i, position.getX(i) + x, position.getY(i) + y, position.getZ(i) + z)
    }
  }
}

export function bindNape(asset, geometry, canvas) {
  const enabled = !!asset && asset.coords.sides.count === geometry.attributes.position.count
  if (enabled) {
    geometry.setAttribute('nucaUv', asset.coords.sides)
    geometry.setAttribute('throatUv', asset.coords.throat)
  }
  canvas.dataset.nuca = enabled ? '1' : '0'
  const state = new Vector4(0, 0, 0, Number(enabled))
  return {
    enabled,
    fit: enabled ? fitPinna(geometry) : null,
    uniforms: { nucaPhoto: { value: enabled ? asset.atlas : null }, nucaState: { value: state } },
    update(yaw, pitch, jaw) {
      state.set(yaw, pitch, jaw, Number(enabled))
    },
  }
}
export const napeVertex = `
attribute vec4 nucaUv;
attribute vec2 throatUv;
varying vec4 twoProfiles;
varying vec2 underJaw;
`
export const napeFragment = `
uniform sampler2D nucaPhoto;
uniform vec4 nucaState;
varying vec4 twoProfiles;
varying vec2 underJaw;
vec3 napeSkin(vec3 old, vec3 q, vec3 n){
 if(nucaState.w<.5 || q.y>265. || q.z>228. || q.z< -116.)return old;
 float x=q.x-9.;
 float a=abs(x);
 float turn=abs(nucaState.x);
 // Sample the overlapping charts at the centre of the throat. As it
 // twists with the shoulders, its material stays on the same side.
 float first=smoothstep(-48.,48.,x);
 vec4 l=texture2D(nucaPhoto,vec2(twoProfiles.x,.375*twoProfiles.y));
 vec4 r=texture2D(nucaPhoto,vec2(twoProfiles.z,.375+.375*twoProfiles.w));
 vec4 chin=texture2D(nucaPhoto,vec2(underJaw.x,.75+.25*underJaw.y));
 float left=first*l.a,right=(1.-first)*r.a;
 float alpha=left+right;
 if(alpha+chin.a<.001)return old;
 vec3 photo=(l.rgb*left+r.rgb*right)/max(.001,alpha);
 float toward=(1.-2.*first)*nucaState.x;
 float nearSide=smoothstep(-10.,47.,toward);
 float ear=smoothstep(182.,216.,a)*smoothstep(38.,118.,q.y)*(1.-smoothstep(5.,55.,q.z));
 float rear=1.-smoothstep(63.,116.,-q.z);
 float neck=(1.-smoothstep(-72.,48.,q.y))*(1.-smoothstep(135.,201.,q.z));
 float cheek=smoothstep(72.,153.,a)*(1.-smoothstep(122.,205.,q.z));
 float side=max(ear,cheek)*smoothstep(-27.,15.,toward);
 float weight=max(side*(.55+.45*nearSide),neck*(.36+.62*smoothstep(6.,47.,turn)));
 weight*=rear*(1.-smoothstep(218.,262.,q.y));
 // The original includes albedo, occlusion in the concha and the
 // penumbra under the jaw. Only modulate it by soft changes of light.
 float key=dot(n,vec3(-.62,.41,.64));
 float fill=dot(n,vec3(.82,.17,.54));
 vec3 lit=photo*vec3(.938,.91,.884)*(.929+.085*key+.06*fill);
 // The thin helix catches the light from behind, unlike the concha.
 float rim=ear*smoothstep(221.,254.,a)*(1.-smoothstep(-70.,-18.,q.z));
 lit+=vec3(.056,.016,.009)*rim*(1.-.68*max(n.z,0.));
 float tuck=smoothstep(-3.,21.,nucaState.y);
 float shade=neck*(1.-smoothstep(90.,176.,a));
 float stretch=smoothstep(2.,20.,-nucaState.y);
 lit*=1.-shade*(.032+.10*tuck+.06*nucaState.z);
 vec3 sides=mix(old,lit,.98*alpha*weight);
 float center=chin.a*smoothstep(12.,94.,q.z)*(1.-smoothstep(191.,226.,q.z));
 center*=1.-smoothstep(-58.,3.,q.y);
 center*=1.-smoothstep(.08,.34,abs(underJaw.x-.514));
 // The jaw casts a wider shadow when Beto tucks his chin. Keep the
 // directional light but retain pores even inside that soft shadow.
 float under=(1.-smoothstep(.36,.68,underJaw.y));
 float occlusion=(.28-.20*stretch+.10*tuck+.055*nucaState.z)*under;
 vec3 throat=chin.rgb*vec3(.865,.821,.782)*(.97+.07*key+.043*fill)*(1.-occlusion);
 return mix(sides,throat,.96*center);
}
`
