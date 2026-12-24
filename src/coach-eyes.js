import * as THREE from 'three'

// Keep three distinct frames. The iris turns with the globe, the shadow
// follows the lids, and the reflections belong to the room.
const vertex = `
  uniform mat3 eyeToHead;
  varying vec3 globe, socket, viewRay, eyeRay, viewNormal, viewAxis;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    globe = normal;
    socket = eyeToHead * normal;
    viewRay = -mv.xyz;
    eyeRay = viewRay * normalMatrix;
    viewNormal = normalize(normalMatrix * normal);
    viewAxis = normalize(normalMatrix[2]);
    gl_Position = projectionMatrix * mv;
  }`

const fragment = `
  uniform float side, exposure;
  uniform vec3 lids;
  uniform vec2 optics;
  varying vec3 globe, socket, viewRay, eyeRay, viewNormal, viewAxis;

  float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031, .11369, .13787));
    q += dot(q, q.yzx + 19.19);
    return fract((q.x + q.y) * q.z);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(cell), hash(cell+vec2(1,0)), f.x),
               mix(hash(cell+vec2(0,1)), hash(cell+1.), f.x), f.y);
  }

  // Narrow fluorescent tubes should stay stable even at a fraction of a pixel.
  float strip(vec2 p, vec2 halfSize) {
    vec2 aa = max(vec2(.003), .68*fwidth(p));
    vec2 coverage = smoothstep(-aa,aa,p+halfSize) - smoothstep(-aa,aa,p-halfSize);
    return coverage.x * coverage.y;
  }

  // A thin wet edge can be narrower than one pixel in the mirror. Preserve
  // its integrated intensity as the head moves towards or away from the glass.
  float glint(float d, float width) {
    float pixel = .53*fwidth(d);
    float inv = inversesqrt(width*width+pixel*pixel);
    return width*inv*exp(-d*d*inv*inv);
  }

  void main() {
    vec3 n = normalize(globe);
    vec3 h = normalize(socket);
    vec3 toCamera = normalize(eyeRay);
    float x = h.x*side;
    float blink = lids.x, squint = lids.y, wide = lids.z;
    float pupil = .158*optics.x, wet = optics.y;
    // The upper lid travels farther than the lower lid. Coordinates here are
    // fractions of the 47-unit globe radius measured along the socket rim.
    float seam = -.12766 + min(.17,.2397*x*x);
    float inner = max(0.,-x-4./47.);
    float top = .277-.367*(x-.12)*(x-.12)-.34262*inner*inner*inner*inner;
    float bottom = -.254+x*(-.02056+x*(.20+x*(.0465+.136*x)));
    float travel = 1.-smoothstep(19./47.,39./47.,abs(x-4./47.));
    top += (seam-top)*(1.025*blink+.25*squint) + .17*wide*travel;
    bottom += (seam-bottom)*(1.025*blink+.76*squint) - .085*wide*travel;
    float upperGap = top-h.y, lowerGap = h.y-bottom;
    float shadow = (.095+.905*smoothstep(-.021,.351,upperGap))
                 * (.32+.68*smoothstep(-.02,.143,lowerGap));
    float corner = smoothstep(.244,.776,abs(x-.048));
    float nasal = -x-.97*(h.y+.055)*(h.y+.055);
    float duct = smoothstep(.495,.675,nasal);

    // Keep the capillaries on the rotating sclera, with the soft red
    // reflection from the eyelids fixed at the outer edges of the socket.
    vec3 worldN = normalize(viewNormal)*mat3(viewMatrix);
    float warm = max(0.,dot(worldN,vec3(-.511,.655,.556)));
    float cool = max(0.,dot(worldN,vec3(.777,.228,.585)));
    vec3 irradiance = vec3(.67,.70,.735) + vec3(.40,.33,.27)*warm + vec3(.20,.24,.29)*cool;
    float tint = noise(n.xy*vec2(6.,19.)+side*8.);
    float vessel = n.y+.09*(tint-.5)+.053*sin(6.*n.x+side*2.)+.023*side;
    float vein = glint(vessel,.009) + .67*glint(vessel-.31*(abs(n.x)-.56),.006);
    vec3 white = mix(vec3(.226,.199,.178),vec3(.114,.051,.039),corner);
    white *= vec3(1.,.938+.104*tint,.91+.14*tint);
    white *= 1.-vec3(.03,.26,.24)*vein*smoothstep(.37,.69,abs(n.x));
    white *= .71+.29*max(0.,dot(n,toCamera));

    // The mesh ends at the lid contact sphere. Intersect the same camera
    // ray with a tighter corneal cap in eye space, leaving depth at the
    // contact surface so a lid can still slide smoothly over the apex.
    // Both refraction and the reflected lamps use this intersection.
    const float offset = .406, radius = .652;
    vec3 center = vec3(0.,0.,offset);
    vec3 rel = n-center;
    float b = dot(rel,toCamera);
    float d = b*b-dot(rel,rel)+radius*radius;
    float rise = max(0.,sqrt(max(0.,d))-b);
    vec3 point = n + toCamera*rise;
    float corneal = smoothstep(.906,.93,point.z)*smoothstep(.0,.015,d);
    vec3 cornea = normalize(point-center);
    vec3 ray = refract(-toCamera,cornea,.748);
    float depth = max(0.,point.z-.887) / max(.23,-ray.z);
    vec2 uv = point.xy+ray.xy*depth;
    float r = length(uv);
    float aa = clamp(.55*fwidth(r),.005,.051);
    vec2 radial = uv/max(r,.001);
    // As the pupil dilates the radial fibres compress against the limbus.
    // Keep their angular phase anchored and fade fine structure at distance.
    float span = clamp((r-pupil)/(.38-pupil),0.,1.);
    float bands = noise(radial*4.3+side*7.+span*.47);
    vec2 flow = radial+.059*vec2(-radial.y,radial.x)*(bands-.5)*span;
    float fibers = noise(flow*14.2+bands+span*.73);
    float fine = noise(flow*38.+fibers*1.34+side+span*2.1);
    float pigment = mix(.48,bands,.73) + (fibers-.5)*.65*(1.-smoothstep(.022,.056,aa))
                  + (fine-.5)*.71*(1.-smoothstep(.007,.023,aa));
    vec3 iris = mix(vec3(.012,.005,.003),vec3(.083,.032,.014),clamp(pigment,0.,1.));
    float collarette = span-.26-.19*(bands-.5);
    iris += vec3(.023,.011,.003)*exp(-107.*collarette*collarette)*(.48+fibers);
    iris *= (1.-.89*smoothstep(.278,.371,r))*(1.-.32*radial.y);
    iris = mix(vec3(.0021,.0012,.001),iris,smoothstep(pupil-.009-aa,pupil+.009+aa,r));
    float rim = (1.-smoothstep(.352-aa,.393+aa,r))*smoothstep(.88,.917,point.z)*smoothstep(.0,.003,d);
    vec3 eye = mix(white,iris,rim)*shadow*irradiance;
    // Warm crescent at the nasal corner. Its border is fixed to the
    // socket and remains visible when the iris moves behind it.
    vec3 tissue = mix(vec3(.145,.044,.036),vec3(.222,.079,.061),glint(nasal-.61,.051));
    eye = mix(eye,tissue*(.15+.85*shadow)*irradiance,duct);

    // Look up the mirrored room direction in world space. The tear film
    // continues past the iris, becoming more diffuse over the sclera.
    vec3 V = normalize(viewRay);
    vec3 scleraN = normalize(viewNormal);
    vec3 capN = normalize(scleraN+rise*V-offset*viewAxis);
    vec3 highlightN = normalize(mix(scleraN,capN,corneal));
    vec3 spec = reflect(-V,highlightN)*mat3(viewMatrix);
    vec2 lamp = spec.xy-vec2(-.19,.229);
    lamp.y += .127*lamp.x;
    float key = .63*strip(lamp,vec2(.095,.043))+.37*glint(length(lamp*vec2(.63,1.)),.079);
    vec2 panel=spec.xy-vec2(.224,.155);
    float fill = .52*strip(panel,vec2(.029,.054))+.36*glint(length(panel),.061);
    // A narrow return from each side of the dressing room stays visible
    // in three-quarter views after the overhead light leaves the cornea.
    vec2 flank=vec2(abs(spec.x)-.772,spec.y-.209);
    float sideLight = .71*strip(flank,vec2(.049,.054)) +
                      .29*glint(length(flank*vec2(1.,.82)),.072);
    // Peripheral reflections are broken up at the limbus.
    sideLight *= 1.-.967*smoothstep(.171,.297,r);
    sideLight *= 1.-.94*smoothstep(.902,.994,dot(V,normalize(viewAxis)));
    vec3 sideColor = mix(vec3(.55,.436,.314),vec3(.348,.426,.539),step(0.,spec.x));
    float exposed = smoothstep(.0,.118,upperGap)*smoothstep(.0,.067,lowerGap);
    float halo = .036*exp(-26.*dot(lamp,lamp));
    float film = .009*smoothstep(-.29,.41,spec.y);
    eye += exposed*(.085+.915*corneal)*smoothstep(.05,.47,spec.z)*(1.+.28*wet)
          * (vec3(.85,.783,.654)*(key+halo)+vec3(.247,.363,.506)*fill
             +sideColor*sideLight+vec3(.81,.89,1.)*film);

    // The meniscus belongs to the moving lid, not the rotating eyeball.
    // Uneven highlights catch the room lamps and swell briefly after a blink.
    float edge = lowerGap - .022 - .005*wet - .004*sin(17.*x+side);
    float line = glint(edge,.009+.006*wet);
    float pool = glint(lowerGap-.064,.022)*glint(nasal-.555,.063);
    float broken = .05+.48*exp(-53.*(spec.x+.13)*(spec.x+.13))
                     +.52*noise(vec2(x*19.,side));
    float visible = smoothstep(.024,.18,upperGap)*(1.-smoothstep(.71,.97,blink));
    eye += visible*vec3(.183,.171,.158)*(1.+.74*wet)*
           (line*broken*(1.-.82*corner)+.72*pool);
    gl_FragColor = vec4(eye * exposure,1.);
    #include <colorspace_fragment>
  }`

export function createEye(sign, exposure = 1, geometry = new THREE.SphereGeometry(47, 48, 32)) {
  const eye = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: {
        side: { value: sign },
        exposure: { value: exposure },
        eyeToHead: { value: new THREE.Matrix3() },
        lids: { value: new THREE.Vector3() },
        optics: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: vertex,
      fragmentShader: fragment,
    }),
  )
  // Leave enough clearance under the lower lid even with the eyes wide.
  eye.position.set(9 + 91 * sign, 246, 180.5)
  return eye
}

export function updateEye(eye, { yaw, pitch, blink, squint, wide, pupil = 1, wetness = 0 }) {
  eye.rotation.set(pitch, yaw, 0, 'YXZ')
  eye.updateMatrix()
  const { eyeToHead, lids, optics } = eye.material.uniforms
  eyeToHead.value.setFromMatrix4(eye.matrix)
  lids.value.set(blink, squint, wide)
  optics.value.set(THREE.MathUtils.clamp(pupil, 0.85, 1.15), THREE.MathUtils.clamp(wetness, 0, 1))
}
