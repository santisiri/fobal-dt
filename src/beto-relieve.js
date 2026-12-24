import { DataTexture, RGFormat, LinearFilter, LinearMipmapLinearFilter } from 'three'

export function reliefField(buffer) {
  const n = 1254
  if (buffer?.byteLength !== n * n * 2) return null
  const tex = new DataTexture(new Uint8Array(buffer), n, n, RGFormat)
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

export function foldField(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength !== 16 + 768 * 512 * 2) return null
  const header = new DataView(input)
  const data = new Uint8Array(input, 16)
  const hash = data.reduce((x, n) => Math.imul(x ^ n, 16777619) >>> 0, 2166136261)
  if (![0x31444c46, 768, 512, hash].every((n, i) => header.getUint32(4 * i, true) === n)) return null
  const tex = new DataTexture(data, 768, 512, RGFormat)
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

// Coordinates are evaluated on the *neutral* tangent of each projected
// lobe. Upper and lower lid margins unfold to different rows in the
// macro. The high frequencies then stay attached to the moving skin.
export const detailSite = /* glsl */ `
  microSite=vec4(0.);
  if (macroSkin && z>124. && h>-35. && h<414.) {
    float sy=site.y;
    float eyeLevel=smoothstep(161.,237.,sy);
    float chinLevel=1.-smoothstep(62.,134.,sy);
    float centreX=mix(13.,9.,eyeLevel)+2.*chinLevel;
    float sx=site.x-centreX;
    float px=mix(648.,628.,chinLevel)+sx*mix(4.07,3.98,eyeLevel);
    float py=352.+(243.-sy)*3.52;
    py+=20.*smoothstep(118.,214.,243.-sy);
    float dist=abs(sx)-92.;
    float socket=bell(dist,53.)*bell(sy-241.,52.);
    float top=sy-253.5+.0118*(dist-1.)*(dist-1.);
    float bottom=230.52+.0054*dist*dist-sy;
    float uvx=clamp(dist/38.,-1.,1.);
    float fromLid=mix(410.-31.*uvx*uvx+bottom*3.85, 310.+66.*uvx*uvx-top*3.83, smoothstep(-2.,2.,top-bottom));
    float lidRegion=(1.-smoothstep(26.,43.,abs(dist)))*(1.-smoothstep(6.,30.,max(top,bottom)));
    py=mix(py,fromLid,lidRegion);
    float fade=smoothstep(4.,66.,min(min(px,py),min(1253.-px,1253.-py)));
    fade*=smoothstep(127.,211.,site.z);
    fade*=1.-lidRegion*(1.-smoothstep(1.,6.,max(top,bottom)));
    float alar=bell(sy-123.,13.)*bell(abs(sx)-24.,23.);
    fade*=1.-.97*alar;
    float redLip=(1.-smoothstep(58.,84.,abs(sx)))*(1.-smoothstep(16.,31.,abs(sy-47.)));
    fade*=1.-redLip;
    // Don't stamp the whiskers from the macro onto the skin a second time.
    fade*=1.-.69*bell(sy-85.+.0025*sx*sx,27.)*bell(sx,95.);
    fade*=1.-.51*bell(sy-4.,18.)*bell(sx,78.);
    microSite=vec4(vec2(px,py)/1254.,fade,socket);
    // Soft colour return of the broad studio key. The chin and beard
    // get a separate penumbra from the hair roots.
    float facingKey=front*smoothstep(-11.,94.,h)*smoothstep(-.06,.92,key);
    rgb+=vec3(.052,.017,-.003)*facingKey;
    rgb*=1.-.12*roots;
    float browPlane=bell(eye,54.)*bell(h-291.,16.)*front;
    rgb*=1.-.14*browPlane;
    glisten+=.035*lobe*(.5+.6*nose)*front;
  }
  if (closeup && a>126. && z<175. && z> -110. && h>0. && h<294.) {
    // The profile panels are registered from tragus to helix. Negative W
    // selects the side chart. Never sample the opaque hair or the backdrop.
    float lateral=abs(site.x-9.);
    float across=.47*(lateral-214.)-.89*site.z;
    float vertical=405.-.886*(site.y-152.)-.12*across;
    float pin=smoothstep(182.,222.,lateral)*(1.-smoothstep(3.,31.,site.z));
    float px=385.+across*(1.01+.18*pin);
    float py=vertical+.035*(site.y-157.)*pin;
    float bound=smoothstep(187.,235.,px)*(1.-smoothstep(474.,500.,px))*
      smoothstep(313.,351.,py)*(1.-smoothstep(498.,547.,py));
    float top=1.-smoothstep(178.,211.,site.y);
    float fade=bound*mix(1.,top,smoothstep(343.,381.,px))*smoothstep(131.,188.,lateral)*(1.-smoothstep(91.,151.,site.z));
    fade*=1.-smoothstep(465.,490.,py)*smoothstep(337.,385.,px);
    float rootShade=bell(site.z-57.,38.)*bell(site.y-202.,41.);
    float cartilage=bell(site.z+42.,51.)*bell(site.y-202.,44.);
    rgb*=1.-fade*(.22*rootShade+.14*cartilage);
    rgb+=fade*vec3(.063,.027,.014)*pin*(.25+.75*max(0.,key));
    if(fade>0.) microSite=vec4((vec2(px,py)-vec2(151.,63.)+vec2(side<0.?384.:0.,0.))/vec2(768.,512.),fade,-1.-pin);
  }
`
export const detailPixel = /* glsl */ `
  if(closeup && microSite.w<0.) {
    if(hasFolds) {
      vec2 bands=texture2D(foldMap,microSite.xy,-.24).rg-vec2(128./255.);
      float pin=-1.-microSite.w;
      float clarity=microSite.z;
      float detail=clamp(.25*bands.x+(.14+.34*pin)*bands.y,-.19,.14)*clarity;
      variation+=vec3(.90,1.03,1.13)*detail/max(.3,chart.z);
      variation+=clarity*(.08*fine.x+.054*fine.y+.085*fine.w);
      reflectance+=max(0.,detail)*vec3(.12,.097,.083);
    }
  } else if (macroSkin && hasMicro) {
    vec2 responseFine=texture2D(microField,microSite.xy,-.24).rg-vec2(128./255.);
    float fade=microSite.z;
    float fineLuma=.60*responseFine.x+(.52-.17*microSite.w)*responseFine.y;
    float high=clamp(fineLuma,-.30,.26)*fade;
    variation*=1.15;
    variation+=vec3(.96,1.06,1.14)*high/max(.45,chart.z);
    reflectance*=1.+clamp(3.4*high,-.65,.83);
    reflectance+=vec3(.041,.035,.03)*max(high,0.)*(1.+.6*microSite.w);
  }
`
