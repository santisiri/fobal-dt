// The fibre coordinates and the refracted ray come from coach-eyes. The
// limbus rotates with the globe, while the pink bounce stays under the lids.
const iris = /* glsl */ `
    float bounce = exp(-9.*max(lowerGap,0.))+.45*exp(-7.*max(upperGap,0.));
    white *= vec3(.95,.951,.97)+bounce*vec3(.115,-.081,-.107);
    float limbus = r-.021*(bands-.5)-.013*(fibers-.5)*(1.-smoothstep(.012,.038,aa));
    white *= 1.-.26*glint(limbus-.397,.052);
    vec3 iris = mix(vec3(.014,.005,.002),vec3(.097,.042,.016),clamp(pigment,0.,1.));
    // Amber around the pupil and a crescent of scattered light opposite
    // the key. Both recede gently into the darker outer fibres.
    float collar = glint(span-.28-.21*(bands-.5),.097);
    float crescent = max(0.,dot(radial,vec2(.45,-.89)));
    iris += vec3(.026,.013,.003)*collar*(.37+.81*fibers);
    iris *= (.87+.54*crescent)*(1.-.61*smoothstep(.268,.385,limbus));
    iris = mix(vec3(.0018,.0011,.0008),iris,smoothstep(pupil-.011-aa,pupil+.011+aa,r));
    float rim = (1.-smoothstep(.338-aa,.412+aa,limbus))*smoothstep(.85,.889,point.z)*smoothstep(0.,.005,d);
    vec3 eye = mix(white,iris,rim)*shadow*irradiance;
    float fold = nasal-.551-.27*(h.y+.047);
    float mound = glint(fold-.043,.054)*glint(lowerGap-.073,.087);
    vec3 tissue = mix(vec3(.132,.042,.033),vec3(.247,.096,.073),mound);
    eye = mix(eye,tissue*(.21+.79*shadow)*irradiance,max(duct,smoothstep(-.085,.072,fold)));
  `

// Reflections live in the room, not on the iris. Separate panes of unequal
// width leave a bright core even when the mirror only covers a few pixels.
const reflections = /* glsl */ `
    vec2 key = spec.xy-vec2(-.286,.247);
    key.y += .18*key.x;
    float windowLight = strip(key-vec2(.043,0.),vec2(.081,.049))
                      +.69*strip(key+vec2(.092,.001),vec2(.033,.042));
    float bloom = .29*glint(length(key*vec2(.63,1.)),.079)+.013*exp(-24.*dot(key,key));
    vec2 panel = spec.xy-vec2(.351,.193);
    float fill = .32*strip(panel,vec2(.031,.061))+.17*glint(length(panel),.081);
    // Project onto the tangent of each side light to avoid stretching
    // the reflection near the silhouette during a three-quarter turn.
    vec2 flank = vec2(.49*abs(spec.x)-.872*spec.z,spec.y-.109);
    flank.y -= .19*flank.x;
    float sidelight = (.82*strip(flank,vec2(.091,.047))+.31*glint(length(flank),.071))
                    *(1.-smoothstep(.8,.977,dot(V,normalize(viewAxis))));
    float visible = smoothstep(-.008,.078,upperGap)*(1.-smoothstep(.76,.98,blink));
    float shine = visible*smoothstep(.004,.07,lowerGap)*smoothstep(.03,.46,spec.z)
                *(.103+.897*corneal)*(1.+.22*wet);
    eye += shine*(vec3(1.,.955,.886)*(1.14*windowLight+bloom)
        +vec3(.49,.68,.89)*fill+vec3(.91,.955,1.)*sidelight
        +vec3(.006,.007,.009)*smoothstep(-.34,.42,spec.y));

    // Height above the lower lid in units of the 47-unit globe. The
    // meniscus rises near the duct and briefly thickens after a blink.
    float tear = glint(fold,.087);
    float edge = lowerGap-.027-.009*wet-.031*tear-.005*sin(16.*x+side);
    float meniscus = glint(edge,.013+.007*wet+.009*tear);
    float pool = glint(lowerGap-.076,.025)*tear;
    float broken = .053+.44*noise(vec2(18.*x,side))+.62*glint(spec.x+.25,.154);
    float openLid = visible*smoothstep(.015,.138,upperGap);
    eye += openLid*vec3(.225,.213,.198)*(1.+.73*wet)
         *(meniscus*broken*(1.-.82*corner)+.86*pool);
    eye += openLid*vec3(.019,.009,.006)*bounce*glint(lowerGap,.048);
  `

export function fitCoachEyes(eyes) {
  for (const { material } of eyes) {
    const shader = material.fragmentShader
    const start = shader.indexOf('vec3 iris = mix(')
    const view = shader.indexOf('vec3 V = normalize(viewRay);', start)
    const lamp = shader.indexOf('vec2 lamp = spec.xy', view)
    const output = shader.indexOf('gl_FragColor =', lamp)
    if (start < 0 || view < 0 || lamp < 0 || output < 0) continue
    material.fragmentShader =
      shader.slice(0, start) + iris + shader.slice(view, lamp) + reflections + shader.slice(output)
    material.needsUpdate = true
  }
}
