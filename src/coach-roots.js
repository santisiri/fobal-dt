// Arc length on the neutral scalp. The two contours meet in the receding
// corners, where the last, finer hairs let more of the skin show through.
export const hairRoots = /* glsl */ `
      float scalpArc=230.*angle;
      float hairShade;
      {
        float s=scalpArc, y=p.y;
        float top=426.+18.*smoothstep(2.,81.,s)-4.*smoothstep(104.,145.,s);
        float h=clamp(y-335.,-85.,117.);
        float flank=201.-.39*h-.00125*h*h+30.*(1.-smoothstep(226.,304.,y));
        float crest=y-top, templeEdge=s-flank;
        float join=max(25.-abs(crest-templeEdge),0.);
        float edge=max(crest,templeEdge)+.01*join*join;
        float direction=side*s-.86*y;
        float tuft=2.8*sin(.091*direction+side)+1.7*sin(.31*direction-.6*side)
                   +.87*sin(.65*direction+.032*y);
        float roots=smoothstep(-25.,5.,edge+tuft);
        float across=smoothstep(174.,200.,abs(p.x));
        float sideburn=across*smoothstep(92.,226.,y+tuft)*
          (1.-smoothstep(23.,78.,abs(p.z-83.+tuft)))*(1.-smoothstep(274.,312.,y));
        float recess=roots*smoothstep(211.,290.,y);
        hairShade=max(.78*sideburn,.89*recess)*(1.-ear);
      }
      // Pull temple skin from a clean patch of the forehead before reaching
      // the hair painted in the portrait. Keep a slope on both UV axes.
      float hairline=smoothstep(99.,158.,abs(p.x))*smoothstep(294.,366.,p.y)*
        smoothstep(90.,168.,p.z);
      vec2 browUv=vec2(636.+side*(124.+.38*(abs(p.x)-136.)-.18*(p.z-169.)),
                       627.-(368.+.52*(p.y-368.)));
      vec3 templeSkin=texture2D(map,browUv/1254.,1.35).rgb;
      templeSkin/=1.+3.5*max(0.,templeSkin.r-.17);
      diffuseColor.rgb=mix(diffuseColor.rgb,templeSkin*.91,hairline*.95);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.013,.01,.009),hairShade);
`
