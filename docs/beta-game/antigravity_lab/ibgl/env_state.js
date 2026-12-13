/* ibgl/env_state.js — Unified EnvironmentState bus + Provenance Registry (Measured vs Simulated)
   Shared deterministic state driving Package A (Physical), Package B (Atmospheric), and Package C (Ecological).
   Pure ES module (browser + Node testable). */

export const PROVENANCE = Object.freeze({
  MEASURED: 'MEASURED',
  MODELED: 'MODELED_GEO',
  SIMULATED: 'SIMULATED'
});

export const WEATHER_PRESETS = Object.freeze({
  dry_clear: {
    id: 'dry_clear',
    label: 'Clear Dry',
    rainMmH: 0.0,
    fogDensity: 0.08,
    humidity: 0.52,
    windSpeed: 3.2,
    windDirDeg: 65,
    cloudCover: 0.16,
    gustiness: 0.25
  },
  humid_mist: {
    id: 'humid_mist',
    label: 'Humid Valley Mist',
    rainMmH: 0.0,
    fogDensity: 0.58,
    humidity: 0.94,
    windSpeed: 1.8,
    windDirDeg: 80,
    cloudCover: 0.52,
    gustiness: 0.18
  },
  tropical_shower: {
    id: 'tropical_shower',
    label: 'Tropical Shower',
    rainMmH: 7.5,
    fogDensity: 0.36,
    humidity: 0.91,
    windSpeed: 6.4,
    windDirDeg: 55,
    cloudCover: 0.84,
    gustiness: 0.55
  },
  heavy_squall: {
    id: 'heavy_squall',
    label: 'Heavy Tropical Squall',
    rainMmH: 22.0,
    fogDensity: 0.68,
    humidity: 0.98,
    windSpeed: 14.5,
    windDirDeg: 42,
    cloudCover: 0.98,
    gustiness: 0.95
  },
  night_rain: {
    id: 'night_rain',
    label: 'Night Canopy Rain',
    rainMmH: 11.0,
    fogDensity: 0.50,
    humidity: 0.96,
    windSpeed: 5.5,
    windDirDeg: 70,
    cloudCover: 0.92,
    gustiness: 0.45,
    hourOverride: 22.5
  }
});

export const SEASON_PRESETS = Object.freeze({
  dry: {
    id: 'dry',
    label: 'Dry Season (Seca · Dec–Mar)',
    seasonIndex: 0.0,       // 0 = dry, 1 = peak wet
    waterTableOffsetM: -0.35,
    baseSoilMoisture: 0.22,
    foliageVigor: 0.62,
    savannaDryness: 0.85,
    litterDryness: 0.88
  },
  transition: {
    id: 'transition',
    label: 'Transitional (Apr / Sep–Nov)',
    seasonIndex: 0.5,
    waterTableOffsetM: 0.15,
    baseSoilMoisture: 0.52,
    foliageVigor: 0.84,
    savannaDryness: 0.42,
    litterDryness: 0.45
  },
  wet: {
    id: 'wet',
    label: 'Wet Season (Cheia · May–Aug)',
    seasonIndex: 1.0,
    waterTableOffsetM: 0.85,
    baseSoilMoisture: 0.86,
    foliageVigor: 1.0,
    savannaDryness: 0.12,
    litterDryness: 0.10
  }
});

export const TIME_PRESETS = Object.freeze({
  dawn: { id: 'dawn', label: 'Dawn (06:05)', hour: 6.08 },
  morning: { id: 'morning', label: 'Morning (09:00)', hour: 9.0 },
  midday: { id: 'midday', label: 'Midday (12:30)', hour: 12.5 },
  golden: { id: 'golden', label: 'Golden Hour (17:40)', hour: 17.67 },
  dusk: { id: 'dusk', label: 'Dusk (18:25)', hour: 18.42 },
  night: { id: 'night', label: 'Moonlit Night (22:30)', hour: 22.5 }
});

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function createEnvironmentState(initial = {}) {
  const wPreset = WEATHER_PRESETS[initial.weather || 'humid_mist'] || WEATHER_PRESETS.humid_mist;
  const sPreset = SEASON_PRESETS[initial.season || 'transition'] || SEASON_PRESETS.transition;

  const state = {
    // Package B — Atmospheric (SIMULATED)
    weatherPreset: wPreset.id,
    rainMmH: initial.rainMmH ?? wPreset.rainMmH,
    fogDensity: initial.fogDensity ?? wPreset.fogDensity,
    humidity: initial.humidity ?? wPreset.humidity,
    windSpeed: initial.windSpeed ?? wPreset.windSpeed,
    windDirDeg: initial.windDirDeg ?? wPreset.windDirDeg,
    cloudCover: initial.cloudCover ?? wPreset.cloudCover,
    gustiness: initial.gustiness ?? wPreset.gustiness,
    localHour: initial.localHour ?? 8.5, // UTC-4 Roraima local time
    timeScale: initial.timeScale ?? 0,   // 0 = paused clock, >0 = simulated hours per real minute
    headlampOn: Boolean(initial.headlampOn),

    // Package C — Ecological / Seasonal (SIMULATED)
    seasonPreset: sPreset.id,
    seasonIndex: initial.seasonIndex ?? sPreset.seasonIndex, // 0 dry .. 1 wet
    waterTableOffsetM: initial.waterTableOffsetM ?? sPreset.waterTableOffsetM,
    baseSoilMoisture: initial.baseSoilMoisture ?? sPreset.baseSoilMoisture,
    foliageVigor: initial.foliageVigor ?? sPreset.foliageVigor,
    savannaDryness: initial.savannaDryness ?? sPreset.savannaDryness,
    litterDryness: initial.litterDryness ?? sPreset.litterDryness,

    // Package A — Physical options (SIMULATED)
    foliagePushEnabled: initial.foliagePushEnabled ?? true,
    mudPhysicsEnabled: initial.mudPhysicsEnabled ?? true,
    reducedMotion: initial.reducedMotion ?? false,
    scoutFlightMode: initial.scoutFlightMode ?? false,

    // Runtime accumulators
    simTimeS: 0,
    rainAccumulation: 0, // 0..1 wetness built up by rain
    gustPhase: 0,
    effectiveWind: wPreset.windSpeed,

    // Provenance registry — keeps Measured geographic data clearly separate from Simulated field conditions
    provenance: [
      { key: 'terrain_dem', label: 'Elevation & Relief (Copernicus DEM GLO-30)', status: PROVENANCE.MEASURED },
      { key: 'land_cover', label: 'Land Cover & Satellite Color (Sentinel-2 L2A)', status: PROVENANCE.MEASURED },
      { key: 'canopy_chm', label: 'Canopy Height (Meta/WRI CHM, ±2.8 m MAE)', status: PROVENANCE.MODELED },
      { key: 'drainage_net', label: 'Drainage Channels (D8 / OSM Hydrology)', status: PROVENANCE.MODELED },
      { key: 'weather_atmo', label: 'Rain, Humidity, Fog, Wind & Day/Night Clock', status: PROVENANCE.SIMULATED },
      { key: 'surface_phys', label: 'Mud, Flood Depth, Foliage Push & Movement Physics', status: PROVENANCE.SIMULATED },
      { key: 'biome_trees', label: 'Close-Range Jungle & Savanna Trees (Driven by 10 m CHM & Sentinel-2 Classes)', status: PROVENANCE.SIMULATED },
      { key: 'acoustics_3d', label: 'Procedural Sound Propagation & Occlusion', status: PROVENANCE.SIMULATED },
      { key: 'ecology_fauna', label: 'Seasonal Vegetation Shift & Wildlife Reactions', status: PROVENANCE.SIMULATED }
    ]
  };

  function applyWeatherPreset(id) {
    const p = WEATHER_PRESETS[id];
    if (!p) return false;
    state.weatherPreset = p.id;
    state.rainMmH = p.rainMmH;
    state.fogDensity = p.fogDensity;
    state.humidity = p.humidity;
    state.windSpeed = p.windSpeed;
    state.windDirDeg = p.windDirDeg;
    state.cloudCover = p.cloudCover;
    state.gustiness = p.gustiness;
    if (typeof p.hourOverride === 'number') {
      state.localHour = p.hourOverride;
      state.headlampOn = true;
    } else if (state.localHour >= 19.5 || state.localHour < 5.5) {
      state.localHour = 9.5;
      state.headlampOn = false;
    }
    return true;
  }

  function applySeasonPreset(id) {
    const p = SEASON_PRESETS[id];
    if (!p) return false;
    state.seasonPreset = p.id;
    state.seasonIndex = p.seasonIndex;
    state.waterTableOffsetM = p.waterTableOffsetM;
    state.baseSoilMoisture = p.baseSoilMoisture;
    state.foliageVigor = p.foliageVigor;
    state.savannaDryness = p.savannaDryness;
    state.litterDryness = p.litterDryness;
    return true;
  }

  function setSeasonIndex(val) {
    const s = clamp(Number(val) || 0, 0, 1);
    state.seasonIndex = s;
    state.seasonPreset = s < 0.33 ? 'dry' : s > 0.67 ? 'wet' : 'transition';
    state.waterTableOffsetM = -0.35 + s * 1.20;
    state.baseSoilMoisture = 0.22 + s * 0.64;
    state.foliageVigor = 0.62 + s * 0.38;
    state.savannaDryness = 0.85 - s * 0.73;
    state.litterDryness = 0.88 - s * 0.78;
  }

  function step(dt) {
    const d = clamp(dt || 0, 0, 0.25);
    state.simTimeS += d;
    if (state.timeScale > 0) {
      state.localHour = (state.localHour + (d / 60) * state.timeScale) % 24;
    }
    // Rain wets ground quickly and dries slowly based on humidity
    const targetWet = clamp(state.rainMmH / 10, 0, 1);
    const rate = targetWet > state.rainAccumulation ? 0.18 : 0.03 * (1.15 - state.humidity * 0.7);
    state.rainAccumulation += (targetWet - state.rainAccumulation) * clamp(d * rate, 0, 1);

    // Coherent gust envelope
    state.gustPhase += d * (0.45 + state.windSpeed * 0.06);
    const gustWave = 0.5 + 0.32 * Math.sin(state.gustPhase) + 0.18 * Math.sin(state.gustPhase * 2.31 + 1.4);
    state.effectiveWind = state.windSpeed * (0.7 + 0.65 * state.gustiness * gustWave);
  }

  function activeSimulatedSummary() {
    const tags = [];
    if (state.rainMmH > 0.2) tags.push(`Rain ${state.rainMmH.toFixed(1)} mm/h`);
    if (state.fogDensity > 0.2) tags.push(`Mist ${Math.round(state.fogDensity * 100)}%`);
    tags.push(`Wind ${state.windSpeed.toFixed(1)} m/s`);
    const hh = Math.floor(state.localHour);
    const mm = Math.floor((state.localHour - hh) * 60);
    tags.push(`Clock ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
    tags.push(state.seasonIndex < 0.33 ? 'Dry Season' : state.seasonIndex > 0.67 ? 'Wet Season' : 'Transition Season');
    if (state.headlampOn) tags.push('Headlamp ON');
    return tags;
  }

  return {
    state,
    applyWeatherPreset,
    applySeasonPreset,
    setSeasonIndex,
    step,
    activeSimulatedSummary
  };
}
