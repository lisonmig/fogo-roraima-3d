/* ibgl/atmosphere.js — Package B: Atmospheric Realism
   - Option 01: Dynamic tropical rain, valley/canopy fog & humidity (with canopy rain occlusion)
   - Option 02: Realistic day and night lighting (NOAA solar ephemeris, twilight, moonlight, pupil adaptation)
   - Option 08: Weather-dependent wind gusts & canopy wind-shelter modeling
   Pure ES module (browser + Node testable). */

const DEG = Math.PI / 180;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ];
}

/**
 * NOAA simplified solar elevation & azimuth for Roraima local time (UTC-4).
 * World axes: North = -Z, East = +X, Up = +Y.
 */
export function solarPosition(localHour, lat = 2.5, lon = -60.5, dayOfYear = 80) {
  const utcHour = localHour + 4; // Roraima is UTC-4 year-round
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHour - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));

  const timeOffset = eqTime + 4 * lon - 60 * (-4);
  const trueSolarMin = (localHour * 60 + timeOffset + 1440) % 1440;
  const ha = ((trueSolarMin / 4) - 180) * DEG;
  const phi = lat * DEG;

  const sinEl = clamp(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha), -1, 1);
  const elevRad = Math.asin(sinEl);
  const cosEl = Math.max(1e-4, Math.cos(elevRad));
  const cosAz = clamp((Math.sin(decl) - Math.sin(phi) * sinEl) / (Math.cos(phi) * cosEl), -1, 1);
  let azDeg = Math.acos(cosAz) / DEG;
  if (ha > 0) azDeg = 360 - azDeg;

  const elevDeg = elevRad / DEG;
  const azRad = azDeg * DEG;
  const dir = [
    Math.sin(azRad) * Math.cos(elevRad),
    Math.sin(elevRad),
    -Math.cos(azRad) * Math.cos(elevRad)
  ];
  return { elevDeg, azDeg, dir };
}

const ZENITH_PAL = {
  night:  [0.018, 0.030, 0.072],
  twilight: [0.14, 0.17, 0.36],
  golden: [0.22, 0.40, 0.72],
  day:    [0.16, 0.44, 0.88]
};

const HORIZON_PAL = {
  night:  [0.038, 0.055, 0.095],
  twilight: [0.76, 0.42, 0.30],
  golden: [0.92, 0.68, 0.46],
  day:    [0.64, 0.79, 0.92]
};

export function createAtmosphereSystem(lat = 2.5, lon = -60.5) {
  let exposure = 1.0;

  function evaluate(dt, envState, observerSurface, observerAgl = 1.7) {
    const sun = solarPosition(envState.localHour, lat, lon, envState.seasonIndex < 0.4 ? 45 : 175);
    const elev = sun.elevDeg;

    const tNightTw = smoothstep(-10, -1, elev);
    const tTwGold = smoothstep(-1, 8, elev);
    const tGoldDay = smoothstep(8, 22, elev);

    let zenith = mix3(mix3(mix3(ZENITH_PAL.night, ZENITH_PAL.twilight, tNightTw), ZENITH_PAL.golden, tTwGold), ZENITH_PAL.day, tGoldDay);
    let horizon = mix3(mix3(mix3(HORIZON_PAL.night, HORIZON_PAL.twilight, tNightTw), HORIZON_PAL.golden, tTwGold), HORIZON_PAL.day, tGoldDay);

    const rainNorm = clamp(envState.rainMmH / 16, 0, 1);
    const overcast = clamp(Math.max(envState.cloudCover, rainNorm * 0.9), 0, 1);
    const daylight = smoothstep(-7, 6, elev);

    const stormGrayDay = mix3([0.58, 0.63, 0.67], [0.28, 0.32, 0.36], rainNorm);
    const stormGray = mix3([0.03, 0.04, 0.06], stormGrayDay, daylight);
    const grayMix = overcast > 0.55 ? clamp((overcast - 0.55) / 0.45 * 0.82 + rainNorm * 0.16, 0, 0.94) : overcast * 0.25;

    zenith = mix3(zenith, stormGray, grayMix);
    horizon = mix3(horizon, stormGray, grayMix * 0.92);

    // Light vector: sun during day, moonlight (opposite azimuth, elevated) at night
    const isNight = elev < -2.5;
    let lightDir;
    if (!isNight) {
      const clampedElev = Math.max(elev, 3.0) * DEG;
      const az = sun.azDeg * DEG;
      lightDir = [Math.sin(az) * Math.cos(clampedElev), Math.sin(clampedElev), -Math.cos(az) * Math.cos(clampedElev)];
    } else {
      const moonElev = clamp(-elev * 0.75 + 22, 22, 62) * DEG;
      const moonAz = ((sun.azDeg + 165) % 360) * DEG;
      lightDir = [Math.sin(moonAz) * Math.cos(moonElev), Math.sin(moonElev), -Math.cos(moonAz) * Math.cos(moonElev)];
    }

    const sunWarmth = mix3([1.0, 0.56, 0.34], [1.0, 0.97, 0.91], smoothstep(1, 18, elev));
    const moonTint = [0.42, 0.54, 0.78];
    const lightColor = mix3(moonTint, sunWarmth, smoothstep(-4, 4, elev));

    // Ambient & direct light intensity
    const directStrength = (isNight ? 0.16 : (0.28 + 0.85 * smoothstep(-2, 16, elev))) * (1 - overcast * 0.62 - rainNorm * 0.22);
    const ambientStrength = isNight
      ? (0.14 + 0.06 * (1 - overcast))
      : (0.34 + 0.24 * daylight) * (1 - rainNorm * 0.26);

    // Canopy shelter & rain occlusion (Option 01 & 08)
    const canopyCover = observerAgl < 18 ? clamp(observerSurface?.canopyCover || 0, 0, 1) : 0;
    const canopyRainOcclusion = clamp(canopyCover * 0.78, 0, 0.78);
    const localRainVisible = envState.rainMmH * (1 - canopyRainOcclusion * 0.55);
    const windShelter = clamp(1 - canopyCover * 0.68, 0.25, 1.0);

    // Humidity-layered valley mist & fog distance (keep foreground 0-30m crisp, fade mid/far layers smoothly)
    const humidityHaze = clamp((envState.humidity - 0.55) / 0.45, 0, 1);
    const totalFog = clamp(envState.fogDensity * 0.65 + humidityHaze * 0.22 + rainNorm * 0.32 + canopyCover * 0.10, 0.04, 0.92);
    const fogHalfDist = clamp(1850 * Math.pow(1 - totalFog * 0.72, 1.85), 155, 2100);
    const mistLayerHeight = 16 + envState.humidity * 18 + envState.fogDensity * 18;

    // Eye / pupil exposure adaptation (Option 02)
    // Under closed canopy or at night, pupil widens so understory remains readable without washing out open savanna
    const targetExp = isNight
      ? (envState.headlampOn ? 1.18 : 1.48)
      : (1.0 + canopyCover * 0.34 + rainNorm * 0.14);
    const adaptRate = targetExp > exposure ? 1.15 : 2.1; // darker -> brighter adapts slightly slower than bright flash
    exposure += (targetExp - exposure) * clamp((dt || 0.016) * adaptRate, 0, 1);

    const windRad = (envState.windDirDeg || 60) * DEG;
    const windVec = [Math.sin(windRad) * envState.effectiveWind, -Math.cos(windRad) * envState.effectiveWind];

    const phaseName = elev < -6 ? 'Night'
      : elev < 2 ? (envState.localHour < 12 ? 'Dawn Twilight' : 'Dusk Twilight')
      : elev < 14 ? (envState.localHour < 12 ? 'Early Morning' : 'Golden Hour')
      : 'Daylight';

    return {
      sunElevDeg: elev,
      sunAzDeg: sun.azDeg,
      isNight,
      daylight,
      phaseName,
      lightDir,
      lightColor,
      directStrength,
      ambientStrength,
      zenith,
      horizon,
      fogColor: mix3(horizon, mix3([0.04, 0.06, 0.09], [0.58, 0.65, 0.66], daylight), humidityHaze * 0.45 + rainNorm * 0.35),
      fogHalfDist,
      totalFog,
      mistLayerHeight,
      humidityHaze,
      rainNorm,
      canopyCover,
      canopyRainOcclusion,
      localRainVisible,
      windShelter,
      windVec,
      windSpeed: envState.effectiveWind,
      exposure,
      starVisibility: smoothstep(-1, -9, elev) * (1 - overcast * 0.85),
      wetSheen: clamp(envState.rainAccumulation * 0.85 + rainNorm * 0.45, 0, 1)
    };
  }

  return { evaluate };
}
