import { useEffect, useRef } from 'react'
import * as THREE from 'three'

export type HarborPhase = 'dawn' | 'day' | 'dusk' | 'night'

export const PHASE_TARGETS: Record<HarborPhase, number> = {
  dawn: 0.05,
  day: 0.29,
  dusk: 0.55,
  night: 0.82,
}

export function phaseFromTime(t: number): HarborPhase {
  const n = ((t % 1) + 1) % 1
  if (n < 0.16) return 'dawn'
  if (n < 0.44) return 'day'
  if (n < 0.68) return 'dusk'
  return 'night'
}

export function formatHarborClock(t: number): string {
  const n = ((t % 1) + 1) % 1
  const totalMinutes = Math.round(((n * 24 + 5.5) % 24) * 60)
  const hh = Math.floor(totalMinutes / 60) % 24
  const mm = Math.floor((totalMinutes % 60) / 5) * 5
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Pass 1: Procedural Living Maritime Harbor World (rendered to FBO)
// Smoothly transitions across Dawn -> Day -> Dusk -> Night while shifting
// daytime cargo ships, cranes & soaring gulls into night-shift lit barges,
// sweeping lighthouse beam, harbor beacon buoys, and drifting lantern embers.
// ---------------------------------------------------------------------------
const SCENE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const SCENE_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform vec2 uResolution;
  uniform float uCycle;
  uniform float uElapsed;
  uniform vec2 uMouse;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.82, 0.57, -0.57, 0.82);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.02 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  // Smooth periodic keyframe mixer across 0..1 cycle
  vec3 cycleMix(float t, vec3 cDawn, vec3 cDay, vec3 cDusk, vec3 cNight) {
    float wDawn  = exp(-pow(min(abs(t - 0.05), 1.0 - abs(t - 0.05)) / 0.14, 2.0));
    float wDay   = exp(-pow((t - 0.29) / 0.18, 2.0));
    float wDusk  = exp(-pow((t - 0.55) / 0.14, 2.0));
    float wNight = exp(-pow(min(abs(t - 0.82), 1.0 - abs(t - 0.82)) / 0.18, 2.0));
    float sum = wDawn + wDay + wDusk + wNight + 0.0001;
    return (cDawn * wDawn + cDay * wDay + cDusk * wDusk + cNight * wNight) / sum;
  }

  float cycleWeight(float t, float center, float width) {
    float d = min(abs(t - center), 1.0 - abs(t - center));
    return exp(-pow(d / width, 2.0));
  }

  // Render a stylized maritime vessel (cargo freighter / night barge / tug)
  vec4 drawShip(
    vec2 uv, vec2 pos, float dir, float scale, int containers,
    float nightAmt, float duskAmt, vec3 hullCol, vec3 glowCol, float phase
  ) {
    vec2 p = (uv - pos) / scale;
    p.x *= dir;
    float bob = sin(uElapsed * 1.9 + phase) * 0.0035;
    p.y -= bob / scale;

    vec4 outCol = vec4(0.0);

    // Hull silhouette
    float hullMask = 0.0;
    if (p.y < 0.007 && p.y > -0.009) {
      float taper = mix(0.044, 0.056, smoothstep(-0.009, 0.006, p.y));
      if (p.x > -0.048 && p.x < taper) {
        hullMask = 1.0;
      }
    }
    if (hullMask > 0.5) {
      vec3 hc = hullCol;
      // Warm waterline band
      if (p.y > -0.003 && p.y < 0.001) {
        hc = mix(hc, vec3(0.84, 0.45, 0.12), 0.72 - nightAmt * 0.25);
      }
      outCol = vec4(hc, 1.0);
    }

    // Stacked cargo containers (deployment stacks)
    for (int i = 0; i < 5; i++) {
      if (i >= containers) break;
      float row = i >= 3 ? 1.0 : 0.0;
      float col = i >= 3 ? float(i - 3) : float(i);
      vec2 cp = vec2(-0.032 + col * 0.017, 0.012 + row * 0.010);
      float d = sdBox(p - cp, vec2(0.0072, 0.0042));
      if (d < 0.0) {
        vec3 boxCol = (i == 0) ? vec3(0.82, 0.45, 0.14)
                    : (i == 1) ? vec3(0.68, 0.34, 0.18)
                    : (i == 2) ? vec3(0.32, 0.50, 0.38)
                    : (i == 3) ? vec3(0.76, 0.48, 0.22)
                               : vec3(0.45, 0.41, 0.37);
        boxCol = mix(boxCol, hullCol * 1.15, nightAmt * 0.62);
        outCol = vec4(boxCol, 1.0);
      }
    }

    // Wheelhouse / bridge tower
    float bridge = sdBox(p - vec2(0.025, 0.019), vec2(0.010, 0.013));
    if (bridge < 0.0) {
      vec3 bCol = mix(hullCol * 1.35, vec3(0.92, 0.87, 0.78), (1.0 - nightAmt) * 0.45);
      outCol = vec4(bCol, 1.0);

      // Glowing amber cabin windows at dusk & night
      float lamp = clamp(nightAmt * 1.1 + duskAmt * 0.7, 0.0, 1.0);
      if (lamp > 0.1) {
        float w1 = sdBox(p - vec2(0.022, 0.024), vec2(0.0022, 0.0024));
        float w2 = sdBox(p - vec2(0.029, 0.024), vec2(0.0022, 0.0024));
        if (w1 < 0.0 || w2 < 0.0) {
          outCol = vec4(mix(outCol.rgb, vec3(1.0, 0.86, 0.48), lamp), 1.0);
        }
      }
    }

    // Masthead lantern + bow searchlight glow at night
    float lamp = clamp(nightAmt * 1.15 + duskAmt * 0.65, 0.0, 1.0);
    if (lamp > 0.08) {
      float mastDist = length(p - vec2(0.025, 0.039));
      float mastGlow = exp(-mastDist * 140.0) * lamp;
      outCol.rgb += vec3(1.0, 0.78, 0.34) * mastGlow * 1.4;
      outCol.a = max(outCol.a, clamp(mastGlow * 1.5, 0.0, 1.0));

      // Bow headlight cone
      vec2 bp = p - vec2(0.048, 0.004);
      if (bp.x > 0.0 && bp.x < 0.085) {
        float cone = exp(-abs(bp.y) / (0.004 + bp.x * 0.28)) * (1.0 - bp.x / 0.085) * lamp * 0.52;
        outCol.rgb = mix(outCol.rgb, glowCol, cone);
        outCol.a = max(outCol.a, cone);
      }
    }

    return outCol;
  }

  void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 uv = vUv;
    vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

    float t = fract(uCycle);
    float nightAmt = clamp(cycleWeight(t, 0.82, 0.21), 0.0, 1.0);
    float duskAmt  = clamp(cycleWeight(t, 0.55, 0.14) + cycleWeight(t, 0.05, 0.12) * 0.8, 0.0, 1.0);
    float dayAmt   = clamp(cycleWeight(t, 0.29, 0.20), 0.0, 1.0);

    // Rich painterly color palettes (Warm Charcoal, Linen Daylight, Peach Dawn, Copper Dusk)
    vec3 skyTop = cycleMix(t,
      vec3(0.68, 0.60, 0.64), // Dawn zenith
      vec3(0.84, 0.88, 0.83), // Day warm sage-linen zenith
      vec3(0.28, 0.20, 0.24), // Dusk plum-charcoal zenith
      vec3(0.09, 0.08, 0.11)  // Night warm smoked charcoal
    );
    vec3 skyMid = cycleMix(t,
      vec3(0.92, 0.67, 0.60),
      vec3(0.94, 0.92, 0.85),
      vec3(0.70, 0.37, 0.26),
      vec3(0.16, 0.13, 0.17)
    );
    vec3 skyHor = cycleMix(t,
      vec3(0.99, 0.84, 0.65),
      vec3(0.99, 0.96, 0.89),
      vec3(0.96, 0.64, 0.33),
      vec3(0.25, 0.18, 0.17)
    );

    vec3 cloudCol = cycleMix(t,
      vec3(0.99, 0.86, 0.74),
      vec3(1.00, 0.99, 0.96),
      vec3(0.94, 0.58, 0.38),
      vec3(0.23, 0.19, 0.21)
    );

    vec3 hillFarCol = cycleMix(t,
      vec3(0.62, 0.52, 0.48),
      vec3(0.56, 0.64, 0.49),
      vec3(0.41, 0.26, 0.23),
      vec3(0.15, 0.12, 0.13)
    );
    vec3 hillMidCol = cycleMix(t,
      vec3(0.44, 0.39, 0.33),
      vec3(0.41, 0.51, 0.32),
      vec3(0.29, 0.20, 0.17),
      vec3(0.11, 0.09, 0.09)
    );
    vec3 hillNearCol = cycleMix(t,
      vec3(0.28, 0.25, 0.21),
      vec3(0.26, 0.35, 0.21),
      vec3(0.19, 0.14, 0.12),
      vec3(0.08, 0.07, 0.06)
    );

    vec3 seaTopCol = cycleMix(t,
      vec3(0.80, 0.63, 0.52),
      vec3(0.50, 0.60, 0.52),
      vec3(0.64, 0.38, 0.26),
      vec3(0.14, 0.12, 0.13)
    );
    vec3 seaDeepCol = cycleMix(t,
      vec3(0.32, 0.32, 0.29),
      vec3(0.27, 0.38, 0.32),
      vec3(0.20, 0.16, 0.15),
      vec3(0.07, 0.06, 0.06)
    );

    vec3 glowCol = cycleMix(t,
      vec3(1.00, 0.78, 0.44),
      vec3(1.00, 0.90, 0.56),
      vec3(0.99, 0.62, 0.24),
      vec3(0.98, 0.80, 0.44)
    );

    float horizon = 0.42;

    // 1. Sky gradient + gentle mouse parallax
    vec2 mp = (uMouse - 0.5) * 0.025;
    float skyY = clamp((uv.y - horizon) / (1.0 - horizon), 0.0, 1.0);
    vec3 col = mix(skyHor, mix(skyMid, skyTop, smoothstep(0.22, 0.92, skyY)), smoothstep(0.0, 0.55, skyY));

    // 2. Stars during dusk & night
    if (nightAmt > 0.06 && uv.y > horizon + 0.02) {
      vec2 starGrid = floor(vec2(uv.x * aspect, uv.y) * 52.0);
      float r = hash12(starGrid);
      if (r > 0.968) {
        vec2 cellUv = fract(vec2(uv.x * aspect, uv.y) * 52.0) - 0.5;
        float starDist = length(cellUv);
        float tw = 0.55 + 0.45 * sin(uElapsed * 2.2 + r * 40.0);
        float star = smoothstep(0.22, 0.0, starDist) * tw * nightAmt * smoothstep(horizon, horizon + 0.25, uv.y);
        col += vec3(1.0, 0.94, 0.82) * star * 1.15;
      }
    }

    // 3. Sun & Moon celestial arc (smooth independent fade-in/out with zero jump)
    float sunSpan = clamp((t + 0.03) / 0.65, 0.0, 1.0);
    vec2 sunPos = vec2(
      mix(0.86, 0.24, sunSpan) + mp.x * 0.5,
      horizon - 0.02 + sin(sunSpan * 3.14159) * 0.44 + mp.y * 0.4
    );
    float sunVis = smoothstep(0.0, 0.08, t + 0.02) * smoothstep(0.64, 0.50, t);
    vec3 sunCore = mix(vec3(0.98, 0.54, 0.16), vec3(1.0, 0.84, 0.26), dayAmt);

    float moonSpan = clamp((t - 0.54) / 0.46, 0.0, 1.0);
    vec2 moonPos = vec2(
      mix(0.78, 0.42, moonSpan) + mp.x * 0.5,
      horizon - 0.01 + sin(moonSpan * 3.14159) * 0.40 + mp.y * 0.4
    );
    float moonVis = smoothstep(0.54, 0.66, t) * smoothstep(1.02, 0.90, t);
    vec3 moonCore = vec3(0.99, 0.96, 0.88);

    float celBlend = clamp(moonVis / max(sunVis + moonVis, 0.0001), 0.0, 1.0);
    vec2 celPos = mix(sunPos, moonPos, celBlend);
    float celVis = max(sunVis, moonVis);
    float dCel = length(vec2((uv.x - celPos.x) * aspect, uv.y - celPos.y));

    if (sunVis > 0.01) {
      float dSun = length(vec2((uv.x - sunPos.x) * aspect, uv.y - sunPos.y));
      float radialRay = 0.88 + 0.12 * fbm(vec2(atan(uv.y - sunPos.y, uv.x - sunPos.x + 1e-5) * 4.0, dSun * 8.0 - uElapsed * 0.12));
      col += glowCol * exp(-dSun * 4.0) * 0.58 * sunVis * radialRay;
      col += sunCore * exp(-dSun * 14.0) * 0.68 * sunVis;
      col = mix(col, sunCore, smoothstep(0.048, 0.038, dSun) * sunVis);
    }

    if (moonVis > 0.01) {
      float dMoon = length(vec2((uv.x - moonPos.x) * aspect, uv.y - moonPos.y));
      col += vec3(0.96, 0.84, 0.58) * exp(-dMoon * 4.8) * 0.44 * moonVis;
      col += moonCore * exp(-dMoon * 16.0) * 0.52 * moonVis;
      col = mix(col, moonCore, smoothstep(0.036, 0.029, dMoon) * moonVis);
    }

    // 4. Painterly Cloud Bands
    if (uv.y > horizon - 0.02) {
      vec2 cuv = vec2(uv.x * aspect * 1.45 + uElapsed * 0.008 + mp.x * 0.6, uv.y * 3.6);
      float cl = fbm(cuv);
      float cl2 = fbm(cuv * 1.8 - vec2(uElapsed * 0.004, 1.2));
      float cloudMask = smoothstep(0.46, 0.78, cl * 0.68 + cl2 * 0.32) * smoothstep(horizon, horizon + 0.22, uv.y);
      vec3 litCloud = mix(cloudCol, glowCol, exp(-dCel * 3.2) * 0.45 * celVis);
      col = mix(col, litCloud, cloudMask * (0.62 - nightAmt * 0.28));
    }

    // 5. Rolling Coastal Headlands (right & center-right focal silhouette)
    float ridge1 = horizon + 0.01 + 0.16 * exp(-pow((uv.x - 0.88) / 0.24, 2.0))
                 + 0.05 * exp(-pow((uv.x - 0.56) / 0.18, 2.0))
                 + 0.014 * fbm(vec2(uv.x * 6.0, 1.3));
    if (uv.y < ridge1 && uv.y > horizon - 0.02) {
      float haze = smoothstep(ridge1, horizon, uv.y);
      col = mix(hillFarCol, skyHor, haze * 0.34);
    }

    float ridge2 = horizon - 0.005 + 0.115 * exp(-pow((uv.x - 0.80) / 0.20, 2.0))
                 + 0.04 * exp(-pow((uv.x - 0.96) / 0.12, 2.0))
                 + 0.011 * fbm(vec2(uv.x * 9.0, 4.7));
    if (uv.y < ridge2 && uv.y > horizon - 0.02) {
      col = mix(col, hillMidCol, 0.95);
    }

    // 6. Headland Lighthouse & Rotating Volumetric Amber Beam at Night/Dusk
    vec2 lhBase = vec2(0.825, horizon + 0.095);
    float lhBody = sdBox(vec2((uv.x - lhBase.x) * aspect, uv.y - (lhBase.y + 0.032)), vec2(0.007, 0.032));
    if (lhBody < 0.0) {
      col = hillNearCol * 0.85;
    }
    vec2 lanternPos = vec2(lhBase.x, lhBase.y + 0.068);
    float beaconStrength = clamp(nightAmt * 1.1 + duskAmt * 0.65, 0.0, 1.0);
    if (beaconStrength > 0.05) {
      vec2 lp = vec2((uv.x - lanternPos.x) * aspect, uv.y - lanternPos.y);
      float ang = -2.75 + sin(uElapsed * 0.55) * 0.34;
      vec2 dir = vec2(cos(ang), sin(ang));
      float along = dot(lp, dir);
      float perp = abs(lp.x * -dir.y + lp.y * dir.x);
      if (along > 0.0) {
        float cone = exp(-perp / (0.006 + along * 0.14)) * exp(-along * 1.9) * beaconStrength * 0.65;
        col += vec3(1.0, 0.80, 0.38) * cone;
      }
      float lDist = length(lp);
      col += vec3(1.0, 0.88, 0.56) * exp(-lDist * 95.0) * beaconStrength * 1.3;
    }

    // 7. Shimmering Maritime Sea + Solar/Lunar Water Path
    if (uv.y <= horizon) {
      float depth = clamp((horizon - uv.y) / horizon, 0.0, 1.0);
      vec3 seaCol = mix(seaTopCol, seaDeepCol, pow(depth, 0.68));

      // Animated wave ripples
      float wave = sin(uv.y * 190.0 - uElapsed * 2.2 + fbm(vec2(uv.x * 16.0, uv.y * 30.0)) * 5.0);
      float waveSpark = smoothstep(0.55, 1.0, wave) * (1.0 - depth * 0.5);
      seaCol += mix(seaTopCol, glowCol, 0.45) * waveSpark * 0.12;

      // Shimmering reflection column beneath sun/moon
      float reflW = 0.025 + depth * 0.11;
      float jitter = (noise(vec2(uv.y * 45.0 - uElapsed * 1.8, uv.x * 12.0)) - 0.5) * (0.015 + depth * 0.05);
      float reflMask = exp(-pow((uv.x - celPos.x + jitter) / reflW, 2.0));
      float rippleCut = smoothstep(-0.2, 0.75, sin(uv.y * 230.0 + uElapsed * 3.1 + noise(uv * 30.0) * 4.0));
      seaCol += glowCol * reflMask * rippleCut * (0.58 * celVis) * (1.0 - depth * 0.45);

      col = seaCol;
    }

    // 8. Daytime Soaring Harbor Gulls (fade cleanly by dusk)
    if (dayAmt > 0.08 && uv.y > horizon && uv.y < 0.82) {
      for (int g = 0; g < 6; g++) {
        float gf = float(g);
        float gx = fract(0.35 + gf * 0.11 + uElapsed * (0.014 + mod(gf, 3.0) * 0.004));
        float gy = horizon + 0.12 + mod(gf * 0.07, 0.22) + sin(uElapsed * 1.6 + gf * 1.3) * 0.014;
        vec2 gp = vec2((uv.x - gx) * aspect, uv.y - gy);
        float flap = sin(uElapsed * 5.5 + gf * 1.4) * 0.0045;
        float wingL = sdSegment(gp, vec2(-0.011, flap), vec2(0.0, 0.002));
        float wingR = sdSegment(gp, vec2(0.0, 0.002), vec2(0.011, flap));
        float gullDist = min(wingL, wingR);
        if (gullDist < 0.0014) {
          col = mix(col, hillNearCol, dayAmt * 0.78);
        }
      }
    }

    // 9. Animated Maritime Fleet ("Mobs" shifting between Day & Night shifts)
    // Ship 1: Main container freighter (always active, lights up at night)
    float s1x = fract(0.62 + uElapsed * 0.012) * 1.18 - 0.09;
    vec4 sh1 = drawShip(uv, vec2(s1x, 0.34), 1.0, 1.15, 5, nightAmt, duskAmt, hillNearCol, glowCol, 0.4);
    col = mix(col, sh1.rgb, sh1.a);

    // Ship 2: Daytime outward freighter (fades out at night)
    if (1.0 - nightAmt > 0.05) {
      float s2x = 1.09 - fract(0.38 + uElapsed * 0.010) * 1.18;
      vec4 sh2 = drawShip(uv, vec2(s2x, 0.25), -1.0, 1.35, 4, nightAmt, duskAmt, hillNearCol, glowCol, 1.9);
      col = mix(col, sh2.rgb, sh2.a * (1.0 - nightAmt * 0.92));
    }

    // Ship 3: Night-shift illuminated barge (emerges at dusk/night)
    if (nightAmt + duskAmt > 0.08) {
      float s3x = fract(0.28 + uElapsed * 0.0105) * 1.18 - 0.09;
      vec4 sh3 = drawShip(uv, vec2(s3x, 0.24), 1.0, 1.38, 5, nightAmt, duskAmt, hillNearCol, glowCol, 3.2);
      col = mix(col, sh3.rgb, sh3.a * clamp(nightAmt * 1.1 + duskAmt * 0.55, 0.0, 1.0));
    }

    // 10. Foreground Breakwater / Coastal Meadow Ridge & Harbor Gantries (bottom right)
    float fgRidge = 0.06 + 0.07 * exp(-pow((uv.x - 0.85) / 0.28, 2.0))
                  + 0.025 * exp(-pow((uv.x - 0.52) / 0.22, 2.0))
                  + 0.015 * fbm(vec2(uv.x * 12.0, 7.1));
    if (uv.y < fgRidge) {
      vec3 fgCol = hillNearCol * (0.85 + 0.3 * fbm(uv * 28.0));
      // Warm floral / reed highlights in foreground grass/quay
      float fleck = noise(vec2(uv.x * 75.0, uv.y * 42.0));
      if (fleck > 0.72) {
        fgCol = mix(fgCol, glowCol * 0.85, (1.0 - nightAmt * 0.65) * 0.35);
      }
      col = fgCol;
    }

    // Gantry cranes silhouettes on right breakwater
    for (int c = 0; c < 2; c++) {
      float cx = c == 0 ? 0.73 : 0.88;
      float cy = c == 0 ? 0.11 : 0.125;
      float swing = sin(uElapsed * 0.6 + float(c) * 2.1) * 0.012;
      vec2 cp = vec2((uv.x - cx) * aspect, uv.y - cy);
      float mast = min(
        sdSegment(cp, vec2(-0.016, 0.0), vec2(-0.005, 0.105)),
        sdSegment(cp, vec2(0.016, 0.0), vec2(0.005, 0.105))
      );
      float boom = sdSegment(cp, vec2(-0.025, 0.095), vec2(0.068 + swing, 0.118));
      float cable = sdSegment(cp, vec2(0.042 + swing * 0.7, 0.111), vec2(0.042 + swing * 0.7, 0.055 + sin(uElapsed + float(c)) * 0.012));
      float craneDist = min(min(mast, boom), cable);
      if (craneDist < 0.0028) {
        col = hillNearCol * 0.78;
      }
      if (beaconStrength > 0.12) {
        float lampDist = length(cp - vec2(0.068 + swing, 0.118));
        col += vec3(1.0, 0.78, 0.34) * exp(-lampDist * 110.0) * beaconStrength;
      }
    }

    // 11. Night-Shift Warm Embers / Fireflies drifting over foreground & sea
    if (nightAmt + duskAmt * 0.5 > 0.08) {
      float emStrength = clamp(nightAmt * 1.05 + duskAmt * 0.45, 0.0, 1.0);
      for (int e = 0; e < 14; e++) {
        float ef = float(e);
        float ex = fract(0.08 + ef * 0.071 + sin(uElapsed * 0.25 + ef) * 0.03);
        float ey = fract(0.05 + mod(ef * 0.13, 0.36) + uElapsed * (0.012 + mod(ef, 3.0) * 0.004));
        if (ey > 0.48) ey -= 0.43;
        float ed = length(vec2((uv.x - ex) * aspect, uv.y - ey));
        float pulse = 0.45 + 0.55 * sin(uElapsed * 2.6 + ef * 1.9);
        col += vec3(1.0, 0.82, 0.42) * exp(-ed * 145.0) * pulse * emStrength * 1.25;
      }
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`

// ---------------------------------------------------------------------------
// Pass 2: Painterly Impressionist Oil-Brushstroke Post-Processor
// Quantizes UV into overlapping curved impasto dabs that swirl softly around
// the sun/moon and flow horizontally across the sea & foreground—capturing
// the warm, tactile painted aesthetic without flat vector geometry.
// ---------------------------------------------------------------------------
const PAINTERLY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uResolution;
  uniform float uCycle;
  uniform float uElapsed;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 px = vUv * uResolution;

    // Brush size adapts gently: broader strokes in sky, finer crispness near horizon/ships
    float horizonBand = exp(-pow((vUv.y - 0.32) / 0.13, 2.0));
    float brushScale = mix(10.5, 5.8, horizonBand);

    // Local flow orientation: tangential swirls around sun/moon, horizontal waves on water, vertical reeds in foreground
    float t = fract(uCycle);
    float sunSpan = clamp((t + 0.03) / 0.65, 0.0, 1.0);
    vec2 sunPos = vec2(mix(0.86, 0.24, sunSpan), 0.40 + sin(sunSpan * 3.14159) * 0.44);
    float sunVis = smoothstep(0.0, 0.08, t + 0.02) * smoothstep(0.64, 0.50, t);

    float moonSpan = clamp((t - 0.54) / 0.46, 0.0, 1.0);
    vec2 moonPos = vec2(mix(0.78, 0.42, moonSpan), 0.41 + sin(moonSpan * 3.14159) * 0.40);
    float moonVis = smoothstep(0.54, 0.66, t) * smoothstep(1.02, 0.90, t);

    vec2 celPos = mix(sunPos, moonPos, clamp(moonVis / max(sunVis + moonVis, 0.0001), 0.0, 1.0));

    vec2 toSun = vec2((vUv.x - celPos.x) * aspect, vUv.y - celPos.y);
    float radialAngle = atan(toSun.y, toSun.x + 1e-5) + 1.570796;
    float waveAngle = 0.06 * sin(vUv.x * 14.0 + uElapsed * 0.4);
    float reedAngle = 1.48 + 0.14 * sin(vUv.x * 22.0 + uElapsed * 0.9);

    float skyWeight = smoothstep(0.40, 0.52, vUv.y);
    float fgWeight = smoothstep(0.14, 0.04, vUv.y);
    float flowAngle = mix(waveAngle, radialAngle, skyWeight * clamp(1.0 - length(toSun) * 0.7, 0.25, 0.95));
    flowAngle = mix(flowAngle, reedAngle, fgWeight);

    float cs = cos(flowAngle);
    float sn = sin(flowAngle);
    mat2 rot = mat2(cs, -sn, sn, cs);
    mat2 invRot = mat2(cs, sn, -sn, cs);

    // Anisotropic brushstroke grid (elongated oval impasto dabs 2.3 : 1)
    vec2 dabDims = vec2(brushScale * 2.3, brushScale * 0.95);
    vec2 gridCoord = (rot * px) / dabDims;
    vec2 cell = floor(gridCoord);

    vec3 accumCol = vec3(0.0);
    float accumWeight = 0.0;

    // Sample 3x3 neighboring brush dabs with crisp impasto edge relief
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = cell + vec2(float(i), float(j));
        vec2 rnd = hash22(nb);
        vec2 center = nb + 0.16 + 0.68 * rnd;

        vec2 dabPx = invRot * (center * dabDims);
        vec2 dabUv = clamp(dabPx / uResolution, vec2(0.001), vec2(0.999));

        vec3 sampleCol = texture2D(tScene, dabUv).rgb;

        // Subtle oil pigment temperature shift + soft brush ridge highlight
        vec2 delta = gridCoord - center;
        float pigmentVar = (rnd.x - 0.5) * 0.085;
        float ridge = clamp(delta.y * 0.06, -0.025, 0.025);
        sampleCol += vec3(pigmentVar * 1.15 + ridge, pigmentVar * 0.88 + ridge * 0.85, pigmentVar * 0.42 + ridge * 0.6);

        float dist = dot(delta, delta);
        float w = exp(-dist * 8.4) * (0.6 + 0.85 * rnd.y);

        accumCol += sampleCol * w;
        accumWeight += w;
      }
    }

    vec3 painted = accumCol / max(accumWeight, 0.0001);

    // Blend subtle crispness near horizon vessels/lighthouse so silhouettes stay legible
    vec3 crisp = texture2D(tScene, vUv).rgb;
    painted = mix(painted, crisp, horizonBand * 0.24);

    // Fine warm canvas grain
    float grain = (hash12(px + fract(uElapsed * 0.1)) - 0.5) * 0.022;
    painted = clamp(painted + grain, 0.0, 1.0);

    gl_FragColor = vec4(painted, 1.0);
  }
`

type Props = {
  cycleTime: number
  targetTime: number | null
  autoCycle: boolean
  onTimeUpdate: (next: number) => void
  onTargetReached: () => void
}

export default function LivingHarborCanvas({
  cycleTime,
  targetTime,
  autoCycle,
  onTimeUpdate,
  onTargetReached,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const timeRef = useRef(cycleTime)
  const targetRef = useRef(targetTime)
  const autoRef = useRef(autoCycle)
  const onTimeUpdateRef = useRef(onTimeUpdate)
  const onTargetReachedRef = useRef(onTargetReached)

  useEffect(() => {
    if (!autoCycle && targetTime === null && Math.abs(cycleTime - timeRef.current) > 0.001) {
      timeRef.current = cycleTime
    }
  }, [cycleTime, autoCycle, targetTime])

  useEffect(() => {
    targetRef.current = targetTime
  }, [targetTime])

  useEffect(() => {
    autoRef.current = autoCycle
  }, [autoCycle])

  useEffect(() => {
    onTimeUpdateRef.current = onTimeUpdate
  }, [onTimeUpdate])

  useEffect(() => {
    onTargetReachedRef.current = onTargetReached
  }, [onTargetReached])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    let renderer: THREE.WebGLRenderer | null = null
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'high-performance',
        alpha: false,
      })
    } catch {
      renderer = null
    }

    if (!renderer) {
      return
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.75)
    const width = Math.max(container.clientWidth, 1)
    const height = Math.max(container.clientHeight, 1)

    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    const onContextLost = (e: Event) => e.preventDefault()
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false)
    container.appendChild(renderer.domElement)

    // Render Target for Pass 1 scene
    const rtWidth = Math.max(Math.round(width * dpr * 0.72), 320)
    const rtHeight = Math.max(Math.round(height * dpr * 0.72), 180)
    const rtScene = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    })

    const quadGeo = new THREE.PlaneGeometry(2, 2)
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

    const mouseVec = new THREE.Vector2(0.5, 0.5)
    const targetMouse = new THREE.Vector2(0.5, 0.5)
    const resVec = new THREE.Vector2(width * dpr, height * dpr)

    const scenePassMat = new THREE.ShaderMaterial({
      vertexShader: SCENE_VERTEX_SHADER,
      fragmentShader: SCENE_FRAGMENT_SHADER,
      uniforms: {
        uResolution: { value: resVec },
        uCycle: { value: timeRef.current },
        uElapsed: { value: 0 },
        uMouse: { value: mouseVec },
      },
      depthWrite: false,
      depthTest: false,
    })
    const scenePass = new THREE.Scene()
    scenePass.add(new THREE.Mesh(quadGeo, scenePassMat))

    const painterlyMat = new THREE.ShaderMaterial({
      vertexShader: SCENE_VERTEX_SHADER,
      fragmentShader: PAINTERLY_FRAGMENT_SHADER,
      uniforms: {
        tScene: { value: rtScene.texture },
        uResolution: { value: resVec },
        uCycle: { value: timeRef.current },
        uElapsed: { value: 0 },
      },
      depthWrite: false,
      depthTest: false,
    })
    const screenPass = new THREE.Scene()
    screenPass.add(new THREE.Mesh(quadGeo, painterlyMat))

    const onPointerMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      targetMouse.set(
        Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)),
        Math.max(0, Math.min(1, 1 - (ev.clientY - rect.top) / rect.height)),
      )
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })

    const resize = () => {
      if (!renderer) return
      const w = Math.max(container.clientWidth, 1)
      const h = Math.max(container.clientHeight, 1)
      const nextDpr = Math.min(window.devicePixelRatio || 1, 1.75)
      renderer.setPixelRatio(nextDpr)
      renderer.setSize(w, h, false)
      resVec.set(w * nextDpr, h * nextDpr)
      rtScene.setSize(
        Math.max(Math.round(w * nextDpr * 0.72), 320),
        Math.max(Math.round(h * nextDpr * 0.72), 180),
      )
    }

    const ro = new ResizeObserver(resize)
    ro.observe(container)

    let rafId = 0
    let lastTs = performance.now()
    let elapsed = 0
    let lastEmitTs = 0

    const tick = (now: number) => {
      if (!renderer) return
      const dt = Math.min((now - lastTs) / 1000, 0.05)
      lastTs = now
      if (!prefersReducedMotion) {
        elapsed += dt
        mouseVec.lerp(targetMouse, Math.min(1, dt * 4))
      }

      if (targetRef.current !== null) {
        let diff = targetRef.current - timeRef.current
        if (diff > 0.5) diff -= 1
        if (diff < -0.5) diff += 1
        if (Math.abs(diff) < 0.002 || prefersReducedMotion) {
          timeRef.current = ((targetRef.current % 1) + 1) % 1
          targetRef.current = null
          onTargetReachedRef.current()
          onTimeUpdateRef.current(timeRef.current)
        } else {
          timeRef.current = (((timeRef.current + diff * Math.min(1, dt * 4.2)) % 1) + 1) % 1
          if (now - lastEmitTs > 50) {
            lastEmitTs = now
            onTimeUpdateRef.current(timeRef.current)
          }
        }
      } else if (autoRef.current && !prefersReducedMotion) {
        timeRef.current = (timeRef.current + dt / 38) % 1
        if (now - lastEmitTs > 90) {
          lastEmitTs = now
          onTimeUpdateRef.current(timeRef.current)
        }
      }

      scenePassMat.uniforms.uCycle.value = timeRef.current
      scenePassMat.uniforms.uElapsed.value = elapsed
      painterlyMat.uniforms.uCycle.value = timeRef.current
      painterlyMat.uniforms.uElapsed.value = elapsed

      renderer.setRenderTarget(rtScene)
      renderer.render(scenePass, orthoCam)
      renderer.setRenderTarget(null)
      renderer.render(screenPass, orthoCam)

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', onPointerMove)
      ro.disconnect()
      quadGeo.dispose()
      scenePassMat.dispose()
      painterlyMat.dispose()
      rtScene.dispose()
      renderer?.domElement.removeEventListener('webglcontextlost', onContextLost)
      renderer?.dispose()
      if (renderer?.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full select-none bg-gradient-to-b from-[#EDE6D6] via-[#E5D7C1] to-[#6B765E] dark:from-[#171316] dark:via-[#241B1E] dark:to-[#12100E]"
    />
  )
}
