// Runs inside the skin material, before its diffuse and specular lobes split.
// Distances are measured on the open eye in the bind mesh. The lid margins,
// eyelashes and the skin above the crease then travel on the same triangles.
export const lidSkin = /* glsl */ `
      float lidX=abs(p.x)-91.;
      float blink=p.x<0.?expression.x:expression.y;
      float lid, lidRelief;
      {
        // The two arches of the DT's eyelids peak at different positions.
        // From the nasal corner to the temple, soften into the orbital skin.
        float x=lidX-.37*side;
        float nasal=max(0.,-x-4.);
        float b=lidX-.68*side;
        float top=p.y-259.1+.0078*(x-6.)*(x-6.)+.0000033*nasal*nasal*nasal*nasal;
        float bottom=234.075+b*(-.02056+b*(.004247+b*(.00002125+.000001307*b)))-p.y;
        float width=faceFront*smoothstep(-36.,-21.,x)*(1.-smoothstep(28.,43.,x));
        float span=width*smoothstep(-31.,-17.,x)*(1.-smoothstep(29.,39.,x));
        lid=width*smoothstep(-3.5,.3,top)*(1.-smoothstep(8.,24.,top));
        float lower=width*smoothstep(-2.6,-.1,bottom)*(1.-smoothstep(2.,13.,bottom));

        // Sample neighbouring skin clear of the iris in the frontal atlas.
        // The fold unfolds as the lid closes, exposing a wider, warmer patch.
        #ifdef PORTRAIT_DETAIL
          vec3 tissue=mix(reverseTone,diffuseColor.rgb,.24);
          vec3 under=mix(reverseTone,diffuseColor.rgb,.46);
        #else
          vec2 uvLid=vec2(636.+p.x,420.-1.26*top);
          vec3 tissue=texture2D(map,uvLid/1254.).rgb;
          vec3 under=texture2D(map,vec2(636.+p.x,401.+bottom)/1254.).rgb;
        #endif
        float cover=1.-.47*smoothstep(5.,18.,top);
        tissue*=vec3(1.,.92,.88)*(.51+.29*blink)*cover;
        diffuseColor.rgb=mix(diffuseColor.rgb,tissue,lid*(.78+.18*blink));
        diffuseColor.rgb=mix(diffuseColor.rgb,under*vec3(.83,.79,.82),lower*.79);

        // A rounded roll just above the lashes, and a shallower groove
        // under the brow. The accumulated skin flattens during a blink.
        float arch=top-9.1-.042*x+.0019*x*x+.46*side;
        float crease=span*(1.-.78*blink)*furrow(arch-.9*tension.x,1.7+.68*blink);
        float roll=span*furrow(top-4.4,3.55);
        float upperEdge=width*furrow(top-.35,1.42);
        float waterline=span*furrow(bottom-.66,2.15);
        float lowerRoll=span*furrow(bottom-3.5,3.55);
        float lowerFold=span*furrow(bottom-8.25+.07*x,2.35);
        lidRelief=.65*roll-(.62+.24*tension.x)*crease-.23*upperEdge+
                  (.34+.56*tension.z)*lowerRoll-(.14+.39*tension.z)*lowerFold+.09*waterline;

        // Occlusion at the lash roots and the slightly pink inner margin.
        // Leave the actual tear reflection to the globe behind the lid.
        diffuseColor.rgb*=1.-.32*upperEdge-.24*crease-(.055+.12*tension.z)*lowerFold+.06*roll;
        diffuseColor.rgb*=vec3(1.)+vec3(.04,-.03,-.02)*waterline;
        // The temporal corner turns inward, shaded by the upper lid. Limit
        // the tint to that return surface, clear of the cheek and brow.
        float recess=faceFront*smoothstep(25.,36.,x)*(1.-smoothstep(40.,48.,x))
          *furrow(p.y-246.5,9.5)*(1.-smoothstep(211.,219.,p.z));
        diffuseColor.rgb=mix(diffuseColor.rgb,under*vec3(.23,.26,.31),.80*recess);
      }
`

// Furrows shorten and soften towards the hairline. In the frown the
// glabella gathers vertically while the bridge shortens across the nose.
export const browFolds = /* glsl */ `
      {
        float x=abs(p.x), y=p.y;
        float lift=faceFront*tension.x*(1.-smoothstep(95.,153.,x));
        float curve=y+.0012*x*x+1.42*sin(.061*p.x)+.5*sin(.17*p.x);
        float middle=furrow(curve-342.,1.34);
        float low=furrow(curve-324.-1.8*side,1.65)*smoothstep(5.,58.,x);
        float high=furrow(curve-363.+1.7*sin(.082*p.x),1.41)*(1.-smoothstep(58.,124.,x));
        float folds=lift*(.64*middle+.49*low+.38*high);
        float knit=faceFront*tension.y;
        float line=x-(12.+.134*(y-280.)+.002*(y-280.)*(y-280.)+1.25*side);
        float pinch=furrow(line,2.65)*furrow(y-293.-3.3*side,23.);
        float mound=furrow(line-6.5,5.2)*furrow(y-290.,19.);
        float bridge=furrow(y-265.-.011*x*x,1.92)*furrow(x,17.);
        detail.x+=knit*(.83*mound-.97*pinch-.61*bridge)-folds;
        detail.y+=.16*folds+knit*(.18*pinch+.12*bridge);
      }
`
