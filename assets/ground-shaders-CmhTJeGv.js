var e=`
    float groundHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float groundNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
            mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), u.x),
            mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + vec2(1.0, 1.0)), u.x),
            u.y
        );
    }

    float groundFbm(vec2 p) {
        float value = 0.0;
        float amplitude = 0.5;
        for (int i = 0; i < 4; i++) {
            value += amplitude * groundNoise(p);
            p = p * 2.03 + vec2(17.31, 9.17);
            amplitude *= 0.5;
        }
        return value;
    }

    // Band-limit for procedural detail -- the shader-side analogue of a
    // mipmap. Pass the SAME coordinate a noise term samples with (its
    // frequency already multiplied in); fwidth then measures how many
    // noise cycles one pixel spans, and the fade rolls the term off as it
    // approaches the Nyquist limit. High-frequency grain sampled past
    // that limit cannot resolve -- it can only shimmer and moire.
    // Callers mix the term toward its mean (0.5) by this factor.
    // Thresholds sit ABOVE the textbook Nyquist point on purpose: at 0.35
    // cycles/pixel the fade was already eating the grain at gameplay zoom
    // and the grass went flat. Let it shimmer slightly at the margin and
    // only kill it when it truly cannot resolve.
    float groundDetailFade(vec2 sampleCoord) {
        float fw = max(fwidth(sampleCoord.x), fwidth(sampleCoord.y));
        return 1.0 - smoothstep(0.8, 1.6, fw);
    }
`,t=e+`
    // Smooth 3D value noise for rock volumes. Sampling world XYZ instead of
    // only XZ keeps the same mineral structure across tops and steep faces.
    float groundNoise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        vec3 u = f * f * (3.0 - 2.0 * f);
        vec2 zStride = vec2(37.0, 17.0);
        float n000 = groundHash(i.xy + (i.z + 0.0) * zStride);
        float n100 = groundHash(i.xy + vec2(1.0, 0.0) + (i.z + 0.0) * zStride);
        float n010 = groundHash(i.xy + vec2(0.0, 1.0) + (i.z + 0.0) * zStride);
        float n110 = groundHash(i.xy + vec2(1.0, 1.0) + (i.z + 0.0) * zStride);
        float n001 = groundHash(i.xy + (i.z + 1.0) * zStride);
        float n101 = groundHash(i.xy + vec2(1.0, 0.0) + (i.z + 1.0) * zStride);
        float n011 = groundHash(i.xy + vec2(0.0, 1.0) + (i.z + 1.0) * zStride);
        float n111 = groundHash(i.xy + vec2(1.0, 1.0) + (i.z + 1.0) * zStride);
        float z0 = mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y);
        float z1 = mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y);
        return mix(z0, z1, u.z);
    }

    float groundFbm3(vec3 p) {
        float value = 0.0;
        float amplitude = 0.5;
        for (int i = 0; i < 4; i++) {
            value += amplitude * groundNoise3(p);
            p = p * 2.03 + vec3(17.31, 9.17, 13.73);
            amplitude *= 0.5;
        }
        return value;
    }

    // Cellular (voronoi) noise: x = distance to the nearest feature point,
    // y = to the second nearest, z = the nearest cell's own hash. x makes
    // round things (pebbles), y - x is ~0 along cell borders (rock cracks),
    // z tints each cell as one object instead of a continuous gradient.
    vec3 groundVoronoi(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float f1 = 8.0;
        float f2 = 8.0;
        float id = 0.0;
        for (int x = -1; x <= 1; x++) {
            for (int yy = -1; yy <= 1; yy++) {
                vec2 g = vec2(float(x), float(yy));
                float h = groundHash(i + g);
                vec2 o = vec2(h, groundHash(i + g + vec2(31.7, 17.3)));
                vec2 r = g + o - f;
                float d = dot(r, r);
                if (d < f1) { f2 = f1; f1 = d; id = h; }
                else if (d < f2) { f2 = d; }
            }
        }
        return vec3(sqrt(f1), sqrt(f2), id);
    }

    vec3 groundTriplanarWeights(vec3 worldNormal) {
        vec3 weights = pow(abs(worldNormal), vec3(5.0));
        return weights / max(weights.x + weights.y + weights.z, 0.0001);
    }

    vec3 groundTriplanarVoronoi(vec3 p, vec3 worldNormal) {
        vec3 weights = groundTriplanarWeights(worldNormal);
        vec3 fromX = groundVoronoi(p.yz + vec2(11.7, 3.1));
        vec3 fromY = groundVoronoi(p.xz + vec2(5.3, 17.9));
        vec3 fromZ = groundVoronoi(p.xy + vec2(23.4, 7.6));
        return fromX * weights.x + fromY * weights.y + fromZ * weights.z;
    }

    float groundTriplanarFbm(vec3 p, vec3 worldNormal) {
        vec3 weights = groundTriplanarWeights(worldNormal);
        return groundFbm(p.yz + vec2(2.9, 13.7)) * weights.x
            + groundFbm(p.xz + vec2(19.1, 4.2)) * weights.y
            + groundFbm(p.xy + vec2(7.4, 21.3)) * weights.z;
    }

    // Shared lower-rock relief. x = per-block tint/height, y = fissure,
    // z = ridge, w = moss. Both the mountain foothill and the shoreline call
    // this exact function; the coast is no longer a second imitation of rock.
    vec4 groundFoothillRockFields(vec2 worldXZ, vec2 warp) {
        vec3 plate = groundVoronoi(worldXZ * 1.3 + warp * 1.2);
        float crackZone = smoothstep(
            0.62,
            0.86,
            groundFbm(worldXZ * 1.3 + warp * 1.6)
        );
        float crack = (1.0 - smoothstep(0.02, 0.14, plate.y - plate.x))
            * crackZone;
        float ridge = 1.0 - abs(2.0 * groundFbm(worldXZ * 5.0) - 1.0);
        float moss = smoothstep(
            0.40,
            0.75,
            groundFbm(worldXZ * 3.5 + warp * 1.8)
        );
        // The ID jumps across cell borders. Blend it to the same neutral
        // height on both sides before taking the bump derivatives, or each
        // block acquires a dotted, one-pixel highlight against its neighbour.
        float interior = smoothstep(0.0, 0.22, plate.y - plate.x);
        return vec4(mix(0.5, plate.z, interior), crack, ridge, moss);
    }

    float groundFoothillRockHeight(vec4 fields, float mossStrength) {
        return fields.x * 0.5 + fields.z * 0.40 - fields.y * 0.7
            + fields.w * mossStrength * 0.3;
    }

`,n=`
    // A surface packs diffuse RGB and local relief in the fourth channel.
    // The final normal pass lights the composite once, across material edges.
    vec4 coastline(vec2 gp, vec2 warp, vec3 coastWorldNormal) {
        float y = vGroundWorldPos.y;
        // Exact coastline material, now the LOW material itself rather
        // than a later overlay. It is triplanar so the same blocks carry
        // continuously over top faces and the vertical water edge.
        float coastMacro = groundFbm3(
            vGroundWorldPos * 0.42 + vec3(3.8, 7.1, 11.6)
        );
        vec3 coastWarp3 = vec3(
            groundNoise3(vGroundWorldPos * 0.71 + vec3(3.1, 11.7, 5.4)),
            groundNoise3(vGroundWorldPos * 0.71 + vec3(17.3, 2.8, 9.6)),
            groundNoise3(vGroundWorldPos * 0.71 + vec3(7.9, 19.4, 1.2))
        ) - 0.5;
        vec3 coastCell = groundTriplanarVoronoi(
            vGroundWorldPos * 1.12 + coastWarp3 * 0.92,
            coastWorldNormal
        );
        float coastMedium = groundTriplanarFbm(
            vGroundWorldPos * 3.65 + coastWarp3 * 1.8,
            coastWorldNormal
        );
        float coastGrain = groundNoise3(
            vGroundWorldPos * 11.0 + vec3(12.4, 4.7, 18.1)
        );
        float blockCrown = 1.0 - smoothstep(0.10, 0.79, coastCell.x);
        float cavityLine = 1.0 - smoothstep(
            0.035,
            0.145,
            coastCell.y - coastCell.x
        );
        float cavityBreak = smoothstep(
            0.43,
            0.62,
            coastMedium * 0.62 + coastGrain * 0.38
        );
        float cavity = cavityLine * cavityBreak;
        float facet = smoothstep(
            0.48,
            0.74,
            blockCrown * 0.50 + coastMedium * 0.30 + coastMacro * 0.20
        );
        float coastHeight = coastMacro * 0.30 + blockCrown * 0.48
            + coastMedium * 0.14 + facet * 0.15 + coastGrain * 0.025
            - cavity * 0.54;
        // Weathered facets pick up more light than the damp seams.
        float facetExposure = smoothstep(0.20, 0.85, blockCrown + coastMedium * 0.28);
        vec3 coastStone = mix(
            vec3(0.18, 0.17, 0.155),
            vec3(0.43, 0.40, 0.35),
            clamp(
                coastCell.z * 0.16 + coastMacro * 0.43
                    + coastMedium * 0.41,
                0.0,
                1.0
            )
        );
        coastStone = mix(
            coastStone,
            vec3(0.60, 0.56, 0.49),
            facet * facetExposure * 0.30
        );
        coastStone *= mix(0.72, 1.10, facetExposure);
        coastStone *= 0.94 + coastGrain * 0.11;
        coastStone = mix(
            coastStone,
            coastStone * vec3(0.48, 0.46, 0.43),
            cavity * 0.68
        );
        vec3 dampCoastStone = pow(
            max(coastStone, vec3(0.0)),
            vec3(1.18)
        ) * vec3(0.70, 0.73, 0.75);
        coastStone = mix(coastStone, dampCoastStone, 0.72);

        // Colour only: retain the established luminance, neutralise the
        // upper rock toward gray, then add a restrained beige warmth only
        // near water level. This deliberately does not brighten the rock.
        float waterWarmth = 1.0 - smoothstep(0.16, 0.72, y);
        float coastLuminance = dot(
            coastStone,
            vec3(0.299, 0.587, 0.114)
        );
        vec3 neutralGray = vec3(coastLuminance);
        // Fixed mid-light beige target: visibly brighter than the gray
        // upper rock, but capped far below white.
        vec3 waterBeige = vec3(0.32, 0.295, 0.25);
        coastStone = mix(coastStone, neutralGray, 0.44);
        coastStone = mix(coastStone, waterBeige, waterWarmth * 0.68);

        // A restrained layer of pale, weathered scuffs. This is diffuse
        // colour only -- no specular sparkle -- and reuses the existing
        // broken rock fields so it follows the surface rather than
        // reading as dots painted on top.
        float paleScuff = smoothstep(
            0.43,
            0.60,
            coastMedium * 0.58 + coastMacro * 0.24
                + blockCrown * 0.18
        );
        float scuffBreakup = smoothstep(0.34, 0.62, coastGrain);
        paleScuff *= mix(0.45, 1.0, scuffBreakup)
            * (1.0 - cavity * 0.90);
        // Keep the pale weathering low on the coast face: almost none on
        // the upper gray rock, reaching full strength toward the water.
        float lowerCoastScuff = smoothstep(0.24, 0.82, waterWarmth);
        paleScuff *= lowerCoastScuff;
        vec3 scuffLift = mix(
            vec3(0.13, 0.13, 0.12),
            vec3(0.15, 0.125, 0.085),
            waterWarmth
        );
        coastStone += scuffLift * paleScuff;
        // A modest contrast lift makes the existing cavities and pale
        // weathering read more clearly without shifting the established
        // gray-to-beige coastline palette.
        coastStone = max(
            (coastStone - vec3(0.23)) * 1.26 + vec3(0.23),
            vec3(0.025)
        );
        coastStone *= mix(vec3(0.69, 0.78, 0.87), vec3(1.02), smoothstep(0.03, 0.34, y));
        coastStone = min(coastStone, vec3(0.58, 0.54, 0.47));
        vec4 coastRoughnessFields = groundFoothillRockFields(gp, warp);
        coastHeight += groundFoothillRockHeight(
            coastRoughnessFields,
            1.0
        );

        return vec4(coastStone, coastHeight * 0.52);
    }

    vec4 proceduralMeadow(vec2 gp, vec2 warp, vec3 worldNormal, float dryness, vec3 fade) {
        // --- Grass: mottled meadow -- dark mossy hollows to worn
        // yellow-green, plus a fine blade-scale shimmer. Mixing between
        // two TINTS of the palette green (not scaling one) is what
        // gives the hue drift real turf has.
        float meadow = groundFbm(gp * 2.6 + warp * 3.0);
        float blades = mix(0.5, groundNoise(gp * 36.0), fade.x);
        // Fine, band-limited ground variation keeps the tile surface
        // from reading like soft painted felt. Sparse Voronoi centres
        // become tiny embedded pebbles; their low amplitude and warm
        // gray keep this as rough meadow soil, never exposed rock.
        float grassFine = mix(
            0.5,
            groundNoise(gp * 16.0 + vec2(19.3, 7.1)),
            fade.y
        );
        vec3 grassPebbleCell = groundVoronoi(
            gp * 4.4 + warp * 0.85 + vec2(11.4, 23.7)
        );
        float grassPebbles = (1.0 - smoothstep(
            0.15,
            0.38,
            grassPebbleCell.x
        )) * smoothstep(0.52, 0.82, grassPebbleCell.z);
        float grassPebbleBreakup = mix(
            0.5,
            groundNoise(gp * 11.0 + vec2(4.8, 29.1)),
            fade.z
        );
        grassPebbles *= smoothstep(0.42, 0.62, grassPebbleBreakup);
        float grassBarePatch = smoothstep(
            0.60,
            0.73,
            groundFbm(gp * 3.7 + warp * 2.2 + vec2(28.1, 6.4))
        );
        grassBarePatch *= 0.45 + 0.55 * groundNoise(
            gp * 8.5 + vec2(2.3, 17.8)
        );
        // A few wider worn/gravel patches survive the strategy
        // camera's downsampling. Their noisy edges and mixed interior
        // prevent them reading as decals or exposed coastline rock.
        float grassGravelPatch = smoothstep(
            0.62,
            0.75,
            groundFbm(gp * 2.1 + warp * 2.8 + vec2(37.2, 15.4))
                + (grassPebbleBreakup - 0.5) * 0.18
        );
        // Broad changes in drainage run across tile boundaries. The same
        // moisture field keeps the grass and undergrowth in one landscape.
        vec3 spring = uGrassColor * vec3(0.71, 1.13, 1.10);
        vec3 straw = uGrassColor * vec3(1.47, 1.25, 0.94);
        vec3 grassC = mix(spring, straw, dryness);
        grassC *= 0.72 + meadow * 0.62;
        grassC *= 0.88 + 0.10 * blades + 0.16 * grassFine;
        // Amplify the rounded TERRAIN slope's relation to the sun,
        // independent of GrassSystem's individual blade shader.
        // Flat ground is neutral; faces leaning toward the sun
        // brighten, while faces leaning away deepen in shade.
        float grassSunDelta = dot(worldNormal, uSunDirection) - uSunDirection.y;
        grassC *= clamp(1.0 + grassSunDelta * 0.42, 0.68, 1.22);
        grassC = calibrateMaterialColor(
            grassC,
            uGrassCalibration,
            uGrassCalibrationBalance
        );
        vec3 grassPebbleColor = mix(
            vec3(0.22, 0.225, 0.205),
            vec3(0.40, 0.385, 0.34),
            grassPebbleCell.z
        );
        vec3 wornGrassSoil = mix(
            vec3(0.255, 0.235, 0.155),
            uGrassColor * vec3(0.72, 0.62, 0.38),
            meadow
        );
        vec3 meadowGravel = mix(
            vec3(0.29, 0.285, 0.255),
            vec3(0.39, 0.37, 0.32),
            grassFine
        );
        grassC = mix(grassC, wornGrassSoil, grassBarePatch * 0.42);
        grassC = mix(grassC, meadowGravel, grassGravelPatch * 0.46);
        grassC = mix(grassC, grassPebbleColor, grassPebbles * 0.82);
        // Increase luminance separation across the complete grass
        // tile surface while preserving its established hue balance.
        float grassLuminance = dot(
            grassC,
            vec3(0.299, 0.587, 0.114)
        );
        float contrastedGrassLuminance = max(
            (grassLuminance - 0.25) * 1.08 + 0.25,
            0.02
        );
        grassC *= contrastedGrassLuminance
            / max(grassLuminance, 0.02);
        float grassH = meadow * 0.18 + blades * 0.014
            + (grassFine - 0.5) * 0.055
            + grassBarePatch * 0.075 + grassGravelPatch * 0.10
            + grassPebbles * 0.095;
        return vec4(grassC, grassH);
    }

    vec4 meadowSurface(vec2 gp, vec2 warp, vec3 worldNormal, float dryness, vec3 fade) {
        if (uUseMeadow < 0.5) return proceduralMeadow(gp, warp, worldNormal, dryness, fade);
        vec4 field = meadowField;
        float dry = field.g, turf = field.b;
        float fleck = groundNoise(gp * 55.0 + warp * 1.8);
        float big = groundNoise(gp * 2.2 + 8.6);
        float mid = groundFbm(gp * 8.1 + warp * 2.8);
        vec2 uv=gp*vec2(1.,-1.);
        vec2 leaf=uv*.57+.025*warp;
        mat2 turn=mat2(.8,.6,-.6,.8);
        vec2 litter=turn*uv*.56;
        vec2 straw=uv*.83;
        vec2 gravel=uv*.44;
        vec3 herb=texture2D(uHerb,leaf).rgb, soil=texture2D(uLitter,litter).rgb;
        vec3 hay=texture2D(uHay,straw).rgb;
        vec3 nLeaf=texture2D(uHerbN,leaf).rgb, nHay=texture2D(uHayN,straw).rgb;
        vec3 nSoil=texture2D(uLitterN,litter).rgb;
        vec2 soilSlope=(nSoil.xy*2.-1.)*turn*1.12;
        float irregular=.55*(mid-.48)+.26*(herb.g-.44)+.22*(fleck-.5);
        float verge = field.r + irregular * .42;
        float spread = smoothstep(.1,.8, turf+irregular);
        float parched=smoothstep(.35,.91,dry+.48*(mid-.5)+.72*(hay.r-.63));
        float bare=1.-smoothstep(.0,.32,turf + irregular * .76);
        vec3 green=pow(herb/vec3(.538,.44,.30),vec3(1.32))*mix(vec3(.138,.176,.085),vec3(.214,.224,.108),dry);
        vec3 dried=pow(hay/vec3(.635,.518,.415),vec3(1.24))*vec3(.277,.242,.136);
        vec3 turfColour=mix(green,dried,parched*.82);
        turfColour *= (.8+.34*mid+.07*fleck)*mix(.89,1.12,spread);
        vec3 turfRelief=mix(nLeaf,nHay,parched*.82);
        vec2 turfN=(turfRelief.xy*2.-1.)*1.14;
        vec3 dirt=soil*vec3(.61,.624,.537)*(.74+.56*big);
        vec3 base=mix(turfColour,dirt,bare*.87);
        // Same clumps at every scale. Close roots only supply soft contact.
        // As geometry thins, sunlit blade tips carry the meadow into the distance.
        vec2 grassDetail=texture2D(uMeadowCover,boardUV).rg;
        float grassRange=distance(cameraPosition,vGroundWorldPos);
        float grassMix=1.-uShowTufts*(1.-smoothstep(5.5,13.8,grassRange));
        vec3 tips=mix(vec3(.175,.251,.075),vec3(.348,.306,.139),dry);
        base=mix(base,max(base,tips*(.84+.54*grassDetail.r)),grassMix*grassDetail.r*.82);
        base*=1.-.35*uShowTufts*grassDetail.g*(1.-smoothstep(4.7,7.5,grassRange));
        base = calibrateMaterialColor(base, uGrassCalibration / uPhotoParameters, uGrassCalibrationBalance / uPhotoBalance);
        vec2 norm=mix(turfN,soilSlope,bare*.87);
        float rough=mix(turfRelief.z,nSoil.z,bare*.87);
        float cut=1.-smoothstep(.192,.455,verge);
        float bank=.024*min(1.,turf+spread);
        float soilH=mid*.062+(fleck-.5)*.006+soil.r*.014;
        vec2 dx=dFdx(gravel),dy=dFdy(gravel);
        if(cut==0.) {
          fineSlope=norm*.98;
          scanRough=clamp(rough+.19,.83,1.);
          return vec4(base,soilH+bank+(herb.g-.44)*.018);
        }
        vec3 bed=textureGrad(uBed,gravel,dx,dy).rgb;
        vec3 nBed=textureGrad(uBedN,gravel,dx,dy).rgb;
        float wear=1.-smoothstep(.144,.29,verge);
        float delta=field.a*.5+.024*(mid-.52)+.013*(soil.r-.31);
        float tracks=1.-smoothstep(.009,.077,delta);
        float rut=1.-smoothstep(.014,.047,delta+.009*(fleck-.5));
        float crown=(1.-smoothstep(.008,.1,field.r)) * smoothstep(.23,.66,mid+.34*(big-.5)) * (1.-tracks);
        // A continuous world-space tread pattern crossing every tile boundary.
        float roll=gp.x*.82+gp.y;
        float face=fract((roll+.31*delta)*18.5+.19*fleck+.28*mid);
        float tread=(1.-smoothstep(.06,.27,abs(face-.5)))*rut*smoothstep(.24,.62,mid+.35*(big-.5));
        vec3 dust=bed*vec3(.673,.758,.797)*(.72+.47*mid+.14*fleck);
        vec3 track=mix(dirt,dust,wear);
        track*=1.0-tracks*.25-rut*.14-tread*.205;
        track=mix(track,turfColour*.93,crown*.81);

        float poolLevel=.28*mid+.41*big+.08*fleck+.05*(1.-bed.r)+.18*groundNoise(gp*6.4+3.1)-2.34*delta+.11*(soil.r-.32);
        localWet=cut*smoothstep(.47,.85,rut)*smoothstep(.576,.614,poolLevel)*(.40+.31*groundNoise(gp*11.));
        track*=1.-.24*rut*smoothstep(.37,.54,poolLevel);

        vec2 trackN=mix(soilSlope,nBed.xy*2.-1.,wear);
        trackN=mix(trackN,turfN,crown*.81);
        fineSlope=mix(norm*.98,trackN*1.27*(1.-.53*tracks),cut);
        scanRough=clamp(mix(rough,mix(nSoil.z,nBed.z,wear),cut)+.19-tracks*cut*.03,.83,1.);


        float grassH=soilH+mix(bank+(herb.g-.44)*.018, -.047*tracks-.016*rut+.019*crown-.009*tread,cut);
        return vec4(mix(base,track,cut),grassH);
    }

    vec4 lowland(vec2 gp, vec2 warp, vec3 worldNormal, float dryness, vec3 fade, float wLow) {
        // Inland grass can be below the normal grass band on authored maps.
        // Let water proximity, not low elevation alone, expose coastal rock.
        float shorePresence = step(0.5, dot(vShoreA + vShoreB, vec3(1.0)));
        float orphanCoast = uIsCoastTile * (1.0 - shorePresence);
        if (shorePresence == 0.0 && orphanCoast == 0.0) {
            gGrassSurface = wLow;
            return meadowSurface(gp, warp, worldNormal, dryness, fade);
        }

        // Build an overlapping material transition rather than one
        // grass/stone contour. Broad patches establish the terrain front;
        // independent breakup fields will place soil, stone remnants and
        // grass tufts at different positions inside that front.
        float materialPatches = groundFbm(
            gp * 2.15 + warp * 4.2 + vec2(13.7, 4.9)
        );
        float materialBreakup = groundFbm(
            gp * 8.4 + warp * 1.7 + vec2(3.1, 19.6)
        );
        float shoreDistance = waterEdgeDistance(vTileLocal / uHexRadius, vShoreA, vShoreB);
        float front = smoothstep(0.19, 1.13, shoreDistance) * 1.17;

        // A legacy SAND/coastline tile can sit one row inland, behind
        // another coastline tile. It then has no water-facing edge, so
        // shoreDistance carries no useful direction. The old fallback
        // painted the entire low tile as rock and exposed its exact hex
        // silhouette. Keep a broken dirty/rocky patch in its interior,
        // but force full turf around every boundary so it dissolves into
        // all neighbouring land materials instead of becoming one gray
        // hex stamped into the meadow.
        float orphanInterior = smoothstep(
            0.08,
            0.72,
            hexEdgeDistance(vTileLocal / uHexRadius)
        );
        float orphanProgress = mix(1.15, 0.54, orphanInterior)
            + (materialPatches - 0.5) * 0.18;
        front = mix(front, orphanProgress, orphanCoast);
        float grassCoverageField = front
            + (materialPatches - 0.5) * 0.20
            + (materialBreakup - 0.5) * 0.08;
        float soilPatches = groundFbm(
            gp * 5.1 + warp * 2.8 + vec2(22.4, 7.6)
        );
        float grassTufts = groundFbm(
            gp * 7.3 + warp * 1.9 + vec2(5.8, 27.1)
        );
        float soilField = grassCoverageField
            + (soilPatches - 0.5) * 0.22;
        float turfField = grassCoverageField
            + (grassTufts - 0.5) * 0.20
            + (materialPatches - 0.5) * 0.08;
        // Deliberately overlapping, wide masks: scattered soil begins
        // close to the wet stone, while continuous turf only closes over
        // it near the inland edge. There is no shared threshold capable
        // of drawing a dark outline between the two materials.
        float soilMask = smoothstep(0.14, 0.72, soilField);
        float grassMask = smoothstep(0.60, 0.96, turfField);
        soilMask = max(soilMask, roadCoverage);
        grassMask = max(grassMask, roadCoverage);
        gShoreStone = (1.0 - soilMask) * wLow;
        gGrassSurface = grassMask * wLow;

        // Soil already contains sparse grass flecks before the continuous
        // turf starts. Build the grass colour throughout that transition;
        // otherwise those first flecks sample the zero-initialised
        // grassC and become the dark contour we are trying to avoid.
        vec4 grass = vec4(0.0);
        if (soilMask > 0.0 || grassMask > 0.0) {
            grass = meadowSurface(gp, warp, worldNormal, dryness, fade);
        }
        if (grassMask >= 1.0) return grass;
        vec4 coast = coastline(gp, warp, worldNormal);
        vec3 coastStone = coast.rgb;
        float coastHeight = coast.a;
        vec3 grassC = grass.rgb;

        // Earth fills the broken interval between stone and full turf.
        // It deliberately varies from warm mineral dirt to mossy soil,
        // while fine rock remnants keep it from becoming a brown ribbon.
        float earthMottle = groundFbm(
            gp * 3.8 + warp * 3.1 + vec2(31.7, 12.9)
        );
        vec3 mineralEarth = mix(
            coastStone * vec3(1.08, 0.92, 0.74),
            vec3(0.31, 0.265, 0.17),
            0.68
        );
        vec3 mossEarth = mix(
            vec3(0.22, 0.215, 0.105),
            uGrassColor * vec3(0.92, 0.78, 0.46),
            0.48
        );
        vec3 earthC = mix(mineralEarth, mossEarth, earthMottle);
        earthC *= 0.90 + soilPatches * 0.20;
        float stoneRemnants = smoothstep(
            0.73,
            0.88,
            groundNoise(gp * 13.0 + warp * 2.2)
        );
        earthC = mix(earthC, coastStone, stoneRemnants * 0.42);

        // Sparse turf starts inside the soil before the full grass
        // material closes over it, so there is no single last row of
        // dirt separating all grass from all stone.
        float grassFlecks = smoothstep(
            0.54,
            0.72,
            grassTufts * 0.58 + soilField * 0.42
        );
        grassFlecks *= soilMask * (1.0 - grassMask);
        earthC = mix(earthC, grassC, grassFlecks * 0.58);

        vec3 stoneAndSoil = mix(coastStone, earthC, soilMask);
        vec3 lowC = mix(stoneAndSoil, grassC, grassMask);
        float soilH = mix(coastHeight * 0.62, soilPatches * 0.22, soilMask);
        float lowH = mix(mix(coastHeight, soilH, soilMask), grass.a, grassMask);
        return vec4(lowC, lowH);
    }

    // --- Forest floor: the same recipe pitched darker and mossier.
    vec4 forestFloor(vec2 gp, vec2 warp, float dryness) {
        float moss = groundFbm(gp * 3.2 + warp * 2.2);
        vec3 humus = uForestColor * vec3(0.78, 0.89, 0.88);
        vec3 fern = uGrassColor * mix(vec3(0.52, 0.98, 1.12), vec3(0.98, 0.93, 0.61), dryness);
        vec3 forestC = mix(humus, fern, smoothstep(0.12, 0.82, moss));
        forestC *= 0.92 + 0.16 * groundNoise(gp * 18.0);
        return vec4(forestC, moss * 0.18);
    }

    vec4 mountain(vec2 gp, vec2 warp, vec3 worldNormal, float rockAltitude, vec3 rockBase, float wob) {
        float y = vGroundWorldPos.y;
        // Original lower-mountain material.
        vec4 rockFields = groundFoothillRockFields(gp, warp);
        float plateTint = rockFields.x;
        float crack = rockFields.y;
        float ridge = rockFields.z;
        float mossPatch = rockFields.w;
        // Tilt the bedding planes through the whole rock volume. Warped
        // ridges survive at board scale, while a narrow dark seam breaks
        // into individual fissures on exposed faces.
        float bed = dot(vGroundWorldPos, vec3(0.36, 2.36, -0.54));
        bed += warp.x * 0.76 + warp.y * 0.38 + wob * 0.32;
        float layers = groundNoise(vec2(bed, dot(gp, vec2(0.49, 0.32))));
        float ledge = smoothstep(0.32, 0.72, layers + 0.13 * ridge);
        float seam = (1.0 - smoothstep(0.08, 0.29, layers)) * (0.50 + 0.50 * plateTint);
        float slope = 1.0 - smoothstep(0.52, 0.96, worldNormal.y);
        vec3 schist = rockBase * vec3(0.66, 0.78, 0.94);
        vec3 granite = rockBase * vec3(1.14, 1.065, 0.98);
        vec3 rockC = mix(schist, granite, ledge);
        rockC *= (0.79 + 0.35 * plateTint) * (0.85 + 0.23 * ridge);
        rockC *= (1.0 - 0.34 * seam) * (1.0 - 0.42 * crack);
        float stain = smoothstep(0.50, 0.80, groundFbm(gp * 2.0 + warp * 2.5));
        rockC = mix(rockC, uGrassColor * vec3(0.50, 0.65, 0.65),
            mossPatch * 0.76 * (1.0 - rockAltitude) * (1.0 - slope));
        rockC = mix(rockC, vec3(0.29, 0.25, 0.21) * (0.85 + 0.30 * plateTint),
                    stain * 0.35 * (1.0 - rockAltitude));
        float rockH = groundFoothillRockHeight(rockFields, 1.0 - rockAltitude) * 0.50;
        rockH += ledge * 0.24 - seam * 0.21;

        // Upper mountain only. Keep the established stone itself and
        // change it gently: warmer mineral balance, softer relief and a
        // little 3D mottling. There is deliberately no replacement top
        // material and no seam mask capable of drawing contour lines.
        float upperRock = smoothstep(3.15, 4.15, y + wob * 0.18);
        if (upperRock > 0.0) {
            vec3 mineralP = vGroundWorldPos * 0.78;
            float mineralBroad = groundFbm3(mineralP * 0.72 + vec3(3.7, 11.2, 6.4));
            float mineralMid = groundFbm3(mineralP * 2.15 + vec3(17.4, 5.1, 23.6));
            float mineralFine = groundNoise3(mineralP * 8.2 + vec3(31.0, 47.0, 59.0));
            vec3 upperC = rockC;
            vec3 warmRock = upperC * vec3(1.07, 0.97, 0.86);
            float warmAmount = 0.34 + mineralBroad * 0.22;
            upperC = mix(upperC, warmRock, warmAmount);
            upperC *= 0.93 + mineralMid * 0.12;
            upperC *= 0.985 + mineralFine * 0.030;

            // Dirt collects broadly in shallow upper faces and creases. Two
            // offset scales keep it stained and broken rather than painting
            // another continuous brown cap over the mountain.
            float upperFacing = smoothstep(0.30, 0.78, worldNormal.y);
            float dirtLarge = groundFbm(gp * 0.64 + warp * 0.92 + vec2(27.6, 8.4));
            float dirtBreakup = groundFbm(gp * 2.7 + warp * 1.8 + vec2(6.1, 31.7));
            float upperDirt = smoothstep(0.54, 0.70,
                dirtLarge + (dirtBreakup - 0.5) * 0.18);
            upperDirt *= mix(0.48, 1.0, upperFacing);
            vec3 dryEarth = mix(
                vec3(0.28, 0.22, 0.16),
                uForestColor * vec3(0.48, 0.39, 0.24),
                dirtBreakup
            );
            upperC = mix(upperC, dryEarth, upperDirt * 0.52);

            // Dark damp staining follows another field so it overlaps dirt
            // imperfectly, giving accumulated grime instead of one flat mask.
            float dampField = groundFbm3(mineralP * 0.86 + vec3(41.0, 7.3, 19.6));
            float dampStain = smoothstep(0.59, 0.76, dampField)
                * smoothstep(0.36, 0.72, upperDirt + upperFacing * 0.35);
            vec3 dampEarth = uForestColor * vec3(0.31, 0.32, 0.20);
            upperC = mix(upperC, dampEarth, dampStain * 0.48);

            // Moss is more present now, but remains dark olive and heavily
            // broken by a second field so it cannot read as lime-green rivers.
            float upperMossField = groundFbm(gp * 0.48 + warp * 0.65 + vec2(4.8, 11.2));
            float upperMossEdge = groundFbm(gp * 2.3 + warp * 1.4 + vec2(17.1, 3.6));
            float upperMoss = smoothstep(0.66, 0.78,
                upperMossField + (upperMossEdge - 0.5) * 0.13);
            upperMoss *= smoothstep(0.36, 0.58, upperMossEdge) * upperFacing;
            upperMoss *= mix(0.55, 1.0, dampStain);
            vec3 upperMossColor = mix(
                uForestColor * vec3(0.56, 0.68, 0.34),
                uGrassColor * vec3(0.36, 0.39, 0.20),
                upperMossEdge * 0.42
            );
            upperC = mix(upperC, upperMossColor, upperMoss * 0.68);

            // Retain the old rock shape but soften it toward the summit;
            // the 3D field adds shallow, continuous surface weathering.
            float upperH = rockH * 0.78
                + mineralBroad * 0.12 + mineralMid * 0.055
                + mineralFine * 0.012 + upperDirt * 0.035
                + upperMoss * 0.075 - dampStain * 0.025;
            rockC = mix(rockC, upperC, upperRock);
            rockH = mix(rockH, upperH, upperRock);
        }
        return vec4(rockC, rockH);
    }

    vec4 naturalGround(vec2 gp, vec3 fade) {
        float y = vGroundWorldPos.y;
        vec3 worldNormal = inverseTransformDirection(normalize(vTileNormal), viewMatrix);
        // Shared border wobble so the band lines meander organically
        // instead of tracing flat contour lines.
        vec4 fields = texture2D(uFields, boardUV);
        float wob = uUseMeadow > 0.5 ? fields.b - 0.5 : groundFbm(gp * 2.2) - 0.5;

        // Band masks up the height ladder. These MUST track
        // TerrainSystem's baseHeight/heightVariation table: the shader
        // decides the look from world height alone, so lifting the terrain
        // without moving these repaints grass as forest and forest as rock.
        // Current table: lowland 0.70-0.85, grass 0.90-1.20, forest 1.10-1.70,
        // mountain 1.60-6.10.
        float slope = 1.0 - smoothstep(0.62, 0.98, worldNormal.y);
        float toForest = smoothstep(1.06, 1.40, y + wob * 0.22);
        float toRock = smoothstep(1.52, 2.18, y + wob * 0.45 + slope * 0.45);
        // What each band is actually WORTH once the bands above it have had
        // their say -- the mix chain at the bottom is
        //   low*(1-toForest)(1-toRock) + forest*toForest(1-toRock)
        //   + rock*toRock
        // and a band whose weight is zero cannot change a single pixel.
        //
        // Every band used to be computed for every fragment and then
        // multiplied away, which is where this shader's time went: a lowland
        // pixel paid for the rock band's voronoi (nine cells, eighteen
        // hashes), its crack zones, its ridges and its lichen; a mountain
        // top paid for lowland detail it is two kilometres above.
        //
        // The gates are exact, not approximate: smoothstep returns exactly
        // 0 and exactly 1 outside its edges, so this skips only terms that
        // were already contributing nothing. Nothing about the picture
        // changes. And the branches are coherent in practice -- a warp of
        // neighbouring fragments is almost always inside one band, and
        // where it straddles a boundary both sides run and it costs what it
        // always did.
        // Roads continue on forested slopes, beaches and bridge approaches.
        toForest *= 1.0 - roadCoverage;
        toRock *= 1.0 - roadCoverage;
        float wRock   = toRock;
        float wForest = toForest * (1.0 - toRock);
        float wLow    = (1.0 - toForest) * (1.0 - toRock);

        // Cheap enough to keep in the open, and the texture-toggle path
        // below needs it whether or not the rock band is live.
        float rockLum = dot(uRockColor, vec3(0.299, 0.587, 0.114));

        float rockAltitude = smoothstep(1.65, 4.65, y);
        vec3 summitRock = vec3(rockLum * 1.10) * vec3(1.0, 1.02, 1.04);
        vec3 foothillRock = vec3(rockLum * 0.86) * vec3(0.92, 0.90, 0.85);
        vec3 rockBase = mix(foothillRock, summitRock, rockAltitude);

        // Texture toggle preserves the material ladder while dropping its
        // procedural detail. Low terrain remains coastline stone.
        if (uShowTextures < 0.5) {
            float inland = smoothstep(0.30, 0.90, waterEdgeDistance(
                vTileLocal / uHexRadius, vShoreA, vShoreB));
            vec3 flatBand = mix(vec3(0.31, 0.29, 0.255), uGrassColor, inland);
            flatBand = mix(flatBand, uForestColor, toForest);
            return vec4(mix(flatBand, rockBase, toRock), 0.0);
        }

        // Shared domain warp: every band's patchwork is bent through the
        // same low-frequency field, so patches meander organically instead
        // of showing value-noise's axis-aligned blobbiness.
        vec2 warp = fields.rg - 0.5;
        float dryness = fields.a;
        if (uUseMeadow < 0.5) {
            warp = vec2(groundFbm(gp * 1.1), groundFbm(gp * 1.1 + vec2(5.2, 1.3))) - 0.5;
            dryness = smoothstep(0.22, 0.75, groundFbm(gp * 0.28 + warp * 0.40) + wob * 0.24);
        }
        vec4 band = vec4(0.0);
        if (wLow > 0.0) band += wLow * lowland(gp, warp, worldNormal, dryness, fade, wLow);
        if (wForest > 0.0) band += wForest * forestFloor(gp, warp, dryness);
        if (wRock > 0.0) {
            band += wRock * mountain(gp, warp, worldNormal, rockAltitude, rockBase, wob);
            gRockSheen = wRock * mix(0.10, 0.30, rockAltitude);
        }

        if (uRain.y > 0.0) {
            // Reuse the meadow's drainage and the warped relief across hex
            // edges. Saturation spreads beyond the pool into the soil,
            // while steep slopes and the shore shed standing water.
            float basin = -0.85 * wob - 0.37 * warp.x + 0.10 * (0.5 - dryness)
                + 0.18 * (groundNoise(gp * 12.0) - 0.5) * fade.z;
            float level = basin - 0.18 * (1.0 - uRain.y);
            float soaked = smoothstep(-0.15, 0.22, level);
            float flatSoil = smoothstep(0.92, 0.994, worldNormal.y) * (1.0 - gShoreStone);
            wetFilm = uRain.y * (0.56 + 0.44 * soaked) * (1.0 - gShoreStone);
            puddle = uRain.y * smoothstep(0.16, 0.30, level) * flatSoil;
            band.rgb *= mix(vec3(1.0), vec3(0.50, 0.62, 0.60), wetFilm);
            float mud = smoothstep(0.04, 0.21, level) * flatSoil * uRain.y;
            band.rgb = mix(band.rgb, vec3(0.105, 0.062, 0.032), mud * 0.60 * (1.0 - wRock));
        }

        // Relief for the bump pass (normal_fragment below): each band's
        // height field reuses the values its color was already computed
        // from, so light and shadow fall exactly where the color says they
        // should -- cracks recessed, pebbles and facets raised. Rock gets
        // by far the strongest relief and continues unchanged to the summit.
        return band;
    }

    // The diorama edge cuts down through the soil. Project along its
    // tangent and height so the top texture never stretches into stripes.
    vec4 cutFace(vec2 normalXZ) {
        float y = vGroundWorldPos.y;
        vec2 wall = vec2(dot(vGroundWorldPos.xz, vec2(-normalXZ.y, normalXZ.x)), y);
        float grit = groundNoise(wall * 16.0);
        if (uIsConcrete > 0.5) {
            // Stagger the joints of the quay blocks. Damp masonry at the
            // waterline gradually fades into the dry concrete above.
            vec2 block = vec2(wall.x * 2.3 + floor(y * 4.0 + 0.5) * 0.5, y * 4.0);
            vec2 edge = abs(fract(block + vec2(0.5, 0.5)) - 0.5);
            float joint = 1.0 - smoothstep(0.01, 0.075, min(edge.x, edge.y));
            float weather = groundNoise(wall * vec2(12.0, 2.0));
            float stain = smoothstep(0.04, 0.42, y + 0.14 * weather);
            vec3 masonry = uConcreteColor * mix(vec3(0.45, 0.56, 0.58), vec3(0.85), stain);
            masonry *= 0.78 + weather * 0.22 + grit * 0.16 - joint * 0.28;
            return vec4(mix(uConcreteColor, masonry, uShowTextures), 0.0);
        }
        float bed = y * 6.0 + groundNoise(vGroundWorldPos.xz * 1.4) * 0.84;
        float strata = groundNoise(vec2(wall.x * 0.72, bed));
        vec3 slate = mix(vec3(0.115, 0.116, 0.122), vec3(0.26, 0.20, 0.14), strata);
        slate *= 0.74 + 0.35 * smoothstep(0.0, 0.52, y) + 0.18 * grit;
        return vec4(mix(uRockColor * 0.56, slate, uShowTextures), 0.0);
    }

    vec4 foundation(vec2 gp, float poreFade) {
        if (uShowTextures < 0.5) return vec4(uConcreteColor, 0.0);
        float concreteMottle = groundFbm(gp * 2.6);
        float pores = mix(0.5, groundNoise(gp * 38.0), poreFade);
        float aggregate = smoothstep(0.86, 0.98, pores);
        float hairline = 1.0 - smoothstep(
            0.0,
            0.035,
            abs(groundNoise(gp * 1.45 + vec2(3.7, 8.1)) - 0.5)
        );
        vec3 concrete = uConcreteColor * (0.84 + 0.24 * concreteMottle);
        concrete = mix(concrete, uConcreteColor * 0.56, hairline * 0.30);
        concrete = mix(concrete, vec3(0.64, 0.63, 0.59), aggregate * 0.22);
        if (uRain.y > 0.0) {
            wetFilm = uRain.y;
            puddle = uRain.y * (1.0 - smoothstep(0.22, 0.29, concreteMottle));
            concrete *= 1.0 - wetFilm * 0.47;
        }
        return vec4(concrete, concreteMottle * 0.12 + aggregate * 0.05 - hairline * 0.10);
    }
`,r=`
    uniform sampler2D uLichen;
    uniform vec4 uTreeSubject;
    uniform vec4 uTreeSightline;
    varying vec3 vDecorWorldPos;
    varying vec3 vDecorLocalPos;
    varying vec2 vDecorUv;
    varying float vDecorBoundary;
    varying float vDecorAuthored;
    varying float vDecorSpruceBark;
    varying float vDecorCanopyTexture;
    varying float vDecorCanopyAlphaThreshold;
    varying float vDecorCanopyEdgeFade;
    varying vec3 vDecorCanopyTint;
    varying float vDecorCanopyShape;
    varying float vDecorCanopyColorProfile;

    uniform float uDecorLeafScale;
    uniform sampler2D uDecorSpruceCanopyTexture;
    uniform sampler2D uDecorMapleCanopyTexture;
    uniform sampler2D uDecorMaple2CanopyTexture;
    uniform sampler2D uDecorRowanCanopyTexture;
    uniform float uDecorCanopyTextureAlphaThreshold;
    uniform float uDecorCanopyTextureEdgeFade;
    uniform float uDecorLeafGloss;
    uniform float uDecorInnerCrownOpacity;
    uniform float uDecorOuterCrownOpacity;
    uniform vec4 uDecorCanopyColorAdjust;
    uniform vec4 uForestCalibration;
    uniform vec3 uForestCalibrationBalance;

    float decorHash(vec2 p) {
        return fract(sin(dot(p, vec2(157.1, 269.5))) * 43758.5453123);
    }

    float decorNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
            mix(decorHash(i), decorHash(i + vec2(1.0, 0.0)), u.x),
            mix(decorHash(i + vec2(0.0, 1.0)), decorHash(i + vec2(1.0, 1.0)), u.x),
            u.y
        );
    }

    // Multi-octave, same construction as the terrain's groundFbm -- the
    // grass and forest-floor bands owe their natural mottling to fbm
    // mixed between two palette tints, and the foliage gets the identical
    // recipe rather than a poor single-octave cousin of it.
    float decorFbm(vec2 p) {
        float value = 0.0;
        float amplitude = 0.5;
        for (int i = 0; i < 3; i++) {
            value += amplitude * decorNoise(p);
            p = p * 2.03 + vec2(13.7, 7.9);
            amplitude *= 0.5;
        }
        return value;
    }

    // Same band-limit the terrain's groundDetailFade applies: roll a
    // high-frequency term off to its mean once a pixel spans close to a
    // full noise cycle, instead of letting it shimmer.
    float decorDetailFade(vec2 sampleCoord) {
        float fw = max(fwidth(sampleCoord.x), fwidth(sampleCoord.y));
        return 1.0 - smoothstep(0.8, 1.6, fw);
    }

    vec3 decorCanopyTextureAt(vec2 uv) {
        // Keep the board's original coordinates exactly. The workbench
        // scales both spherical and triplanar projections about the center.
        if (uDecorLeafScale != 1.0) uv = (uv - 0.5) / uDecorLeafScale + 0.5;
        return vDecorCanopyTexture < 1.5
            ? texture2D(uDecorSpruceCanopyTexture, uv).rgb
            : vDecorCanopyTexture < 2.5
                ? texture2D(uDecorMapleCanopyTexture, uv).rgb
                : vDecorCanopyTexture < 3.5
                    ? texture2D(uDecorRowanCanopyTexture, uv).rgb
                    : texture2D(uDecorMaple2CanopyTexture, uv).rgb;
    }

    vec3 decorAdjustCanopyColor(vec3 color) {
        vec4 colorAdjust = vDecorCanopyColorProfile > 2.5
            ? vec4(1.0, 1.0, 1.10, 0.139626340)
            : vDecorCanopyColorProfile > 1.5
            ? vec4(1.88, 1.05, 0.48, -1.082104136)
            : vDecorCanopyColorProfile > 0.5
                ? vec4(2.0, 1.15, 0.37, -0.663225115)
                : uDecorCanopyColorAdjust;
        float hue = colorAdjust.w;
        float cs = cos(hue);
        float sn = sin(hue);
        mat3 hueRotation = mat3(
            0.299 + 0.701 * cs + 0.168 * sn, 0.587 - 0.587 * cs + 0.330 * sn, 0.114 - 0.114 * cs - 0.497 * sn,
            0.299 - 0.299 * cs - 0.328 * sn, 0.587 + 0.413 * cs + 0.035 * sn, 0.114 - 0.114 * cs + 0.292 * sn,
            0.299 - 0.300 * cs + 1.250 * sn, 0.587 - 0.588 * cs - 1.050 * sn, 0.114 + 0.886 * cs - 0.203 * sn
        );
        color = clamp(hueRotation * color, 0.0, 1.0);
        float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
        color = mix(vec3(luminance), color, colorAdjust.z);
        color = (color - 0.5) * colorAdjust.y + 0.5;
        return clamp(color * colorAdjust.x, 0.0, 1.0);
    }

    vec4 decorPaintedCanopy() {
        // Polyhedron UVs collapse and overlap across an icosahedron-derived
        // cone. Project from the cluster-local 3D position instead, wrapping
        // the full photograph once around every crown.
        vec3 direction = normalize(vDecorLocalPos + vec3(0.0001));
        vec2 sphericalUv = vec2(
            atan(direction.z, direction.x) / 6.28318530718 + 0.5,
            asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265359 + 0.5
        );
        vec3 paint;
        if (abs(vDecorCanopyShape - 3.0) < 0.25) {
            // Triplanar "cloth": horizontal faces read the photograph from
            // above (XZ). As the dome turns vertical, the local face normal
            // smoothly transfers weight to ZY or XY side projection. This
            // retains the draped-over-top direction without smearing a thin
            // strip of the texture down the hanging rim.
            vec3 faceNormal = normalize(cross(dFdx(vDecorLocalPos), dFdy(vDecorLocalPos)));
            vec3 weights = pow(abs(faceNormal), vec3(4.0));
            weights /= max(weights.x + weights.y + weights.z, 0.0001);
            vec3 projectedX = decorCanopyTextureAt(direction.zy * 0.5 + 0.5);
            vec3 projectedY = decorCanopyTextureAt(direction.xz * 0.5 + 0.5);
            vec3 projectedZ = decorCanopyTextureAt(direction.xy * 0.5 + 0.5);
            paint = projectedX * weights.x + projectedY * weights.y + projectedZ * weights.z;
        } else {
            paint = decorCanopyTextureAt(sphericalUv);
        }
        // Coverage is derived from the unmodified source photograph. Color
        // grading below must never change which pixels survive the alpha
        // cutoff; Brightness/Contrast/Saturation/Hue are appearance only.
        float linearLuminance = dot(paint, vec3(0.2126, 0.7152, 0.0722));
        // The texture sampler has already decoded sRGB to linear light.
        // Convert back to perceptual brightness before comparing against a
        // UI percentage, otherwise dark greens are treated as almost black.
        float sourceLuminance = pow(max(linearLuminance, 0.00001), 1.0 / 2.2);
        float alphaThreshold = vDecorAuthored > 0.5
            ? vDecorCanopyAlphaThreshold
            : uDecorCanopyTextureAlphaThreshold;
        float edgeFade = vDecorAuthored > 0.5
            ? vDecorCanopyEdgeFade
            : uDecorCanopyTextureEdgeFade;
        float alphaStart = alphaThreshold * 0.15;
        float paintedAlpha = smoothstep(alphaStart, alphaThreshold, sourceLuminance);
        // The cone geometry tags every actual open-rim vertex (and its tip)
        // with zero. Interpolation gives us a narrow guaranteed fade into the
        // face; smoothstep's small upper cutoff keeps almost the whole face at
        // alpha 1 instead of washing out the complete crown.
        float rimCutoff = mix(0.24, 0.72, edgeFade);
        float meshBoundaryFade = smoothstep(0.0, rimCutoff, vDecorBoundary);
        float boundaryFade = meshBoundaryFade;
        // The source is a very dark forest photograph. Lift its midtones
        // while retaining the authored branch and needle contrast.
        paint = decorAdjustCanopyColor(paint);
        vec3 liftedPaint = min(vec3(1.0), pow(max(paint, vec3(0.002)), vec3(0.68)) * 1.28);
        return vec4(liftedPaint * vDecorCanopyTint, paintedAlpha * boundaryFade);
    }

    // Cellular noise, the terrain groundVoronoi's construction on the
    // decoration hash: x = distance to the nearest feature point, y = to
    // the second nearest (y - x ~ 0 along cell borders -- the cracks),
    // z = the nearest cell's own hash, tinting each plate as one object.
    vec3 decorVoronoi(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float f1 = 8.0;
        float f2 = 8.0;
        float id = 0.0;
        for (int x = -1; x <= 1; x++) {
            for (int yy = -1; yy <= 1; yy++) {
                vec2 g = vec2(float(x), float(yy));
                float h = decorHash(i + g);
                vec2 o = vec2(h, decorHash(i + g + vec2(31.7, 17.3)));
                vec2 r = g + o - f;
                float d = dot(r, r);
                if (d < f1) { f2 = f1; f1 = d; id = h; }
                else if (d < f2) { f2 = d; }
            }
        }
        return vec3(sqrt(f1), sqrt(f2), id);
    }

    // One projection of the stone surface -- the terrain rock band's
    // construction (plates, gated crack seams, ridges) on a 2D slice of
    // the rock's local frame. Returns (plate tint, crack mask, ridge).
    // High crack-zone threshold on purpose, same as the mountainside:
    // deep seams are fine, MANY seams are not -- most faces stay whole.
    vec3 decorRockSlice(vec2 p) {
        vec3 plate = decorVoronoi(p);
        float zone = smoothstep(0.55, 0.80, decorFbm(p * 0.35 + 3.7));
        // Narrow, because at stone scale one voronoi cell IS the stone --
        // a border strip 0.16 cells wide would be a seam fat as a finger.
        float crack = (1.0 - smoothstep(0.015, 0.07, plate.y - plate.x)) * zone;
        float ridge = 1.0 - abs(2.0 * decorFbm(p * 0.9) - 1.0);
        return vec3(plate.z, crack, ridge);
    }
`,i=`
    {
        vec2 dp = vDecorWorldPos.xz * 7.0 + vec2(vDecorWorldPos.y * 3.1, vDecorWorldPos.y * 2.3);
        dBumpH = 0.0;

        // Base: two octaves of world-space noise for organic decorations.
        // Rocks get the terrain rock band's recipe below and deliberately
        // skip this layer, whose spots made them look like seeds.
        if (vDecorKind >= -0.5) {
            float coarse = decorNoise(dp);
            float fine = mix(0.5, decorNoise(dp * 3.7 + 11.0), decorDetailFade(dp * 3.7));
            diffuseColor.rgb *= 0.84 + 0.20 * coarse + 0.08 * fine;
        }

        if (vDecorKind < -0.5) {
            // ROCK: the terrain mountainside's recipe -- plates, seams,
            // moss, dirt -- but at a STONE's scale, not a mountain's. A
            // gameplay stone is a flake OF a mountain: one or two broad
            // mineral faces and at most a single seam, not a whole massif
            // of plates shrunk onto a fist of rock. The low frequency here
            // is what makes that true -- roughly one voronoi cell spans
            // the stone. Evaluated triplanar in the stone's LOCAL frame,
            // so the pattern stays glued to the rock under its per-tile
            // yaw and no world-space pattern is shared between stones.
            vec3 rockP = vDecorLocalPos * 2.2;
            vec3 localDir = normalize(vDecorLocalPos + vec3(0.0008));
            vec3 blend = pow(abs(localDir), vec3(4.0));
            blend /= max(blend.x + blend.y + blend.z, 0.0001);
            vec3 slice = decorRockSlice(rockP.yz + vec2(0.17, 7.41)) * blend.x
                + decorRockSlice(rockP.xz + vec2(3.53, 0.11)) * blend.y
                + decorRockSlice(rockP.xy + vec2(9.29, 0.73)) * blend.z;
            float plateTint = slice.x;
            float crack = slice.y;
            float ridge = slice.z;

            // Fine mineral grain, band-limited so it fades to its mean at
            // distance instead of shimmering away to noise.
            vec2 grainP = vDecorLocalPos.xz * 34.0 + vDecorLocalPos.y * 23.0;
            float grain = mix(0.5, decorNoise(grainP), decorDetailFade(grainP));

            // Continuous triplanar lichen, with recessed fissures and a damp foot.
            vec3 pStone = vDecorLocalPos * 0.78 + vec3(0.13, 0.36, 0.54);
            vec3 crust = texture2D(uLichen, pStone.yz).rgb * blend.x
                       + texture2D(uLichen, pStone.xz).rgb * blend.y
                       + texture2D(uLichen, pStone.xy).rgb * blend.z;
            float grit = dot(crust, vec3(0.30, 0.55, 0.15));
            float moss = smoothstep(0.055, 0.165, crust.g - crust.b + (grain - 0.5) * 0.06);
            float wet = smoothstep(-0.25, 0.44, localDir.y + 0.24 * (grain - 0.5));
            float weather = (0.72 + plateTint * 0.32 + grain * 0.17) * (1.0 - 0.54 * crack);
            vec3 slate = mix(vec3(0.95, 0.97, 1.0), vec3(1.02, 0.97, 0.89), plateTint);
            vec3 tint = mix(slate, vec3(0.92, 1.02, 0.44), moss * 0.94);
            diffuseColor.rgb = tint * (0.019 + 0.64 * grit * grit) * weather * mix(0.48, 1.0, wet);
            dBumpH = ridge * 0.035 - crack * 0.062 + grit * 0.067 + moss * 0.011;
        } else if (vDecorKind < 0.5) {
            if (vDecorSpruceBark > 0.5) {
                // Packed per vertex: integer part selects spruce/pine/birch, the
                // fraction is normalized height through the complete tree.
                // Unlike cylinder UVs this never restarts at branch joints.
                float barkProfile = floor(vDecorSpruceBark + 0.001);
                float treeHeight = fract(vDecorSpruceBark);
                vec3 barkP = vDecorWorldPos * 6.5;
                float broad = (
                    decorFbm(barkP.xy + vec2(1.7, 5.1))
                    + decorFbm(barkP.yz + vec2(8.3, 2.4))
                    + decorFbm(barkP.zx + vec2(4.6, 9.2))
                ) / 3.0;
                vec3 detailP = vDecorWorldPos * 22.0 + vec3(2.3, 6.7, 10.1);
                float detail = (
                    decorFbm(detailP.xy)
                    + decorFbm(detailP.yz)
                    + decorFbm(detailP.zx)
                ) / 3.0;
                float scab = smoothstep(0.58, 0.74, detail)
                    * smoothstep(0.40, 0.62, broad);

                // These are linear-light values. Keep them deliberately well
                // above black: the forest key light and canopy shadow still
                // darken the final material substantially at gameplay scale.
                vec3 spruceRoot = vec3(0.15, 0.16, 0.17);
                vec3 spruceTop = vec3(0.38, 0.235, 0.145);
                vec3 pineRoot = vec3(0.15, 0.16, 0.17);
                vec3 pineTop = vec3(0.38, 0.235, 0.145);
                if (barkProfile > 2.5) {
                    // BIRCH: a rough charcoal-grey foot gives way to warm,
                    // weathered ivory. Dark lenticels are irregular patches,
                    // never pure black stripes or a paper-white base.
                    float ivoryAmount = smoothstep(0.10, 0.42, treeHeight);
                    vec3 rootBark = vec3(0.13, 0.145, 0.15);
                    vec3 ivoryBark = vec3(0.68, 0.64, 0.54);
                    vec3 birch = mix(rootBark, ivoryBark, ivoryAmount);
                    birch *= 0.88 + broad * 0.22 + detail * 0.08;

                    float trunkAngle = atan(vDecorWorldPos.z, vDecorWorldPos.x + 0.0008);
                    float barkY = vDecorWorldPos.y;

                    // Cylinder U runs around the branch. Build thin horizontal
                    // bands in world Y, then tear each band apart across U.
                    // Edge noise changes both sides independently, so these
                    // are ragged bark scars rather than stamped ellipses.
                    float barkU = fract(vDecorUv.x);
                    float coarseTear = decorFbm(vec2(barkU * 3.1, barkY * 1.35) + vec2(8.4, 21.7));
                    float fineTear = decorNoise(vec2(barkU * 11.0, barkY * 4.2) + vec2(37.2, 5.9));
                    float rowCoord = barkY * 7.2 + (coarseTear - 0.5) * 0.82 + (fineTear - 0.5) * 0.22;
                    float row = floor(rowCoord);
                    float rowDistance = abs(fract(rowCoord) - 0.5);
                    float raggedHalfHeight = 0.045 + coarseTear * 0.060 + fineTear * 0.022;
                    float crossScar = 1.0 - smoothstep(
                        raggedHalfHeight,
                        raggedHalfHeight + 0.050,
                        rowDistance
                    );

                    // Coarse breakup gives long sideways fragments, while
                    // fine breakup bites holes from their edges. The low
                    // threshold keeps a visible scar on most rows.
                    float rowHash = decorNoise(vec2(row * 0.73, 61.4));
                    float lengthField = decorFbm(vec2(barkU * 1.65 + rowHash * 2.0, row * 0.31) + 14.6);
                    float biteField = decorNoise(vec2(barkU * 8.5, row * 1.7) + 43.1);
                    float tornPlate = crossScar
                        * smoothstep(0.40, 0.57, lengthField)
                        * smoothstep(0.31, 0.51, biteField);

                    float peeledRim = crossScar
                        * smoothstep(0.31, 0.46, lengthField)
                        * (1.0 - smoothstep(0.47, 0.61, lengthField));
                    float lenticels = tornPlate * smoothstep(0.08, 0.22, treeHeight);
                    float rootCrust = (1.0 - smoothstep(0.08, 0.34, treeHeight))
                        * smoothstep(0.48, 0.68, detail);
                    vec3 marking = vec3(0.035, 0.040, 0.038);
                    birch = mix(birch, marking, lenticels);
                    birch = mix(birch, ivoryBark * 1.08, peeledRim * 0.34 * ivoryAmount);
                    birch = mix(birch, rootBark * 0.72, rootCrust * 0.72);
                    diffuseColor.rgb = birch;
                    dBumpH = broad * 0.08 + detail * 0.10
                        + lenticels * 0.20 - peeledRim * 0.10 + rootCrust * 0.18;
                } else {
                    vec3 rootColor = barkProfile > 1.5 ? pineRoot : spruceRoot;
                    vec3 topColor = barkProfile > 1.5 ? pineTop : spruceTop;
                    float gradient = smoothstep(0.02, 0.92, treeHeight);
                    vec3 bark = mix(rootColor, topColor, gradient);
                    bark *= 0.90 + broad * 0.30 + detail * 0.12;
                    bark = mix(bark, bark * vec3(0.68, 0.70, 0.68), scab * 0.34);
                    diffuseColor.rgb = bark;
                    dBumpH = broad * 0.09 + detail * 0.11 + scab * 0.09;
                }
            } else {
            // BARK and dead wood. Three equally weighted projections make
            // an isotropic 3D-looking field: no axis is privileged, so the
            // cylinder cannot turn the pattern into vertical stripes.
            // World anchoring also prevents each short branch cylinder from
            // restarting the same pattern at every joint.
            vec3 barkP = vDecorWorldPos * 7.0;
            float broad = (
                decorFbm(barkP.xy + vec2(1.7, 5.1))
                + decorFbm(barkP.yz + vec2(8.3, 2.4))
                + decorFbm(barkP.zx + vec2(4.6, 9.2))
            ) / 3.0;
            vec3 midP = vDecorWorldPos * 18.0 + vec3(2.3, 6.7, 10.1);
            float midGrain = (
                decorFbm(midP.xy)
                + decorFbm(midP.yz)
                + decorFbm(midP.zx)
            ) / 3.0;
            vec3 fineP = vDecorWorldPos * 47.0 + vec3(3.1, 7.4, 11.2);
            float fineGrain = (
                decorNoise(fineP.xy)
                + decorNoise(fineP.yz)
                + decorNoise(fineP.zx)
            ) / 3.0;
            float darkPatch = smoothstep(0.57, 0.72, midGrain)
                * smoothstep(0.36, 0.58, 1.0 - broad);
            float palePatch = smoothstep(0.60, 0.74, broad)
                * smoothstep(0.32, 0.56, 1.0 - midGrain);
            float roughScab = smoothstep(0.63, 0.78, fineGrain)
                * smoothstep(0.46, 0.64, midGrain);

            // Layered but restrained colour variation: warm exposed wood,
            // cool weathered areas, and small dark crusts.
            diffuseColor.rgb *= 0.87 + broad * 0.20 + midGrain * 0.08;
            diffuseColor.rgb = mix(
                diffuseColor.rgb,
                diffuseColor.rgb * vec3(0.60, 0.63, 0.61),
                darkPatch * 0.38
            );
            diffuseColor.rgb = mix(
                diffuseColor.rgb,
                diffuseColor.rgb * vec3(1.18, 1.10, 0.95),
                palePatch * 0.28
            );
            vec2 grainUV = vDecorUv * vec2(37.0, 5.0);
            float split = decorFbm(grainUV + vec2(broad * 3.2, midGrain));
            diffuseColor.rgb *= (0.45 + split * 0.9) * (1.0 - roughScab * 0.46);
            dBumpH = broad * 0.10 + midGrain * 0.16
                + fineGrain * 0.055 + roughScab * 0.12 - darkPatch * 0.08;
            }
        } else if (vDecorKind < 1.5) {
            // CONIFER foliage: layered branch fringes that HANG DOWNWARD.
            // In the cone's local frame, iso-lines of (y + droop * radius)
            // slope down and outward -- banding on that coordinate reads
            // as tiers of drooping branches, with a darker underside at
            // each band's lower edge.
            float radial = length(vDecorLocalPos.xz);
            // Epsilon guard: atan(0, 0) at the cone tip is undefined (NaN
            // on many GPUs) and would paint the whole surface black.
            float angle = atan(vDecorLocalPos.z, vDecorLocalPos.x + 0.0008);
            float branchCoord = vDecorLocalPos.y * 9.0 + radial * 16.0 + decorNoise(vec2(angle * 1.4, 3.7)) * 1.6;
            float band = fract(branchCoord);
            float fringe = 0.80 + 0.20 * smoothstep(0.05, 0.45, band);
            // Angular clumping: branches, not a smooth skirt.
            float clump = 0.90 + 0.10 * decorNoise(vec2(angle * 3.0, vDecorLocalPos.y * 5.0));
            // The grass band's recipe on a cone: domain-warped fbm mixing
            // between a shadowed blue-green and a sunlit yellow-green tint
            // of this tree's own base color. The warp wraps around the
            // crown (angle) and down it (y), so the patches lie ON the
            // foliage instead of projecting through it.
            vec2 np = vec2(angle * 1.6, vDecorLocalPos.y * 3.4);
            vec2 nwarp = vec2(decorFbm(np * 0.9), decorFbm(np * 0.9 + vec2(4.2, 1.7))) - 0.5;
            float needleField = decorFbm(np * 2.2 + nwarp * 2.4);
            diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.52, 0.62, 0.55),
                                   diffuseColor.rgb * vec3(1.42, 1.34, 0.88), needleField);
            // Conifers run DARK -- spruce and pine hold deep green even
            // in full sun.
            diffuseColor.rgb *= fringe * clump * 0.80;
            // Each branch tier is a gentle ridge; kept mild so the light
            // reads texture without embossing the whole tree.
            dBumpH = (1.0 - abs(2.0 * band - 1.0)) * 0.22 + needleField * 0.30;
        } else if (vDecorKind < 2.5) {
            if (uDecorInnerCrownOpacity < 0.001) discard;
            vec4 paintedCanopy = decorPaintedCanopy();
            diffuseColor.rgb = paintedCanopy.rgb;
            // Binary alpha cutout. Surviving foliage writes normal depth, so
            // another tree behind it is visible through the photographic
            // gaps instead of being rejected by an invisible translucent
            // face in the same merged mesh.
            if (paintedCanopy.a * uDecorInnerCrownOpacity < 0.50) discard;
            dBumpH = dot(paintedCanopy.rgb, vec3(0.2126, 0.7152, 0.0722)) * 0.24;
        } else {
            if (uDecorOuterCrownOpacity < 0.001) discard;
            vec4 paintedCanopy = decorPaintedCanopy();
            diffuseColor.rgb = paintedCanopy.rgb;
            if (paintedCanopy.a * uDecorOuterCrownOpacity < 0.50) discard;
            dBumpH = dot(paintedCanopy.rgb, vec3(0.2126, 0.7152, 0.0722)) * 0.24;
        }

        if (vDecorKind > 0.5) {
            diffuseColor.rgb = calibrateMaterialColor(
                diffuseColor.rgb,
                uForestCalibration,
                uForestCalibrationBalance
            );

            // Forest calibration deliberately desaturates and blue-balances
            // the whole stand. Correct broadleaf foliage AFTER that shared
            // pass, otherwise the calibration washes the warm shift away.
            // Preserve luminance so hue correction cannot undo the separately
            // approved canopy brightness.
            float broadleafMask = step(1.5, vDecorKind)
                * step(1.5, vDecorCanopyTexture);
            float broadleafLuminance = dot(
                diffuseColor.rgb,
                vec3(0.2126, 0.7152, 0.0722)
            );
            vec3 warmBroadleaf = diffuseColor.rgb * vec3(1.03, 1.04, 0.88);
            warmBroadleaf *= broadleafLuminance / max(
                dot(warmBroadleaf, vec3(0.2126, 0.7152, 0.0722)),
                0.001
            );
            warmBroadleaf = mix(
                vec3(broadleafLuminance),
                warmBroadleaf,
                1.06
            );
            diffuseColor.rgb = mix(
                diffuseColor.rgb,
                clamp(warmBroadleaf, 0.0, 1.0),
                broadleafMask
            );
        }

    }
`;export{e as a,t as i,r as n,n as r,i as t};