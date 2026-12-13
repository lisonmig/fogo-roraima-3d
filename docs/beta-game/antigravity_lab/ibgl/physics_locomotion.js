/* ibgl/physics_locomotion.js — Package A: Physical Realism
   - Option 03: Mud, flooded ground & slope-dependent traction/resistance
   - Option 04: Physical interaction with leaves & branches (capsule push field + brush drag + rustle trigger)
   - Option 05: Realistic walking, running, stamina & damped camera stride movement (with comfort toggle)
   Pure ES module (zero DOM dependency, Node testable). */

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

const EYE_HEIGHT = 1.68;
const WALK_SPEED = 2.2;
const RUN_SPEED = 5.1;
const SCOUT_SPEED = 36.0;
const SCOUT_FAST = 95.0;

export function createLocomotionController(field, startX = 0, startZ = 0) {
  const halfBound = (field.half || 2000) - 35;
  const g0 = field.groundHeight(startX, startZ);

  const state = {
    x: clamp(startX, -halfBound, halfBound),
    y: g0 + EYE_HEIGHT,
    z: clamp(startZ, -halfBound, halfBound),
    yaw: 0.45,
    pitch: -0.06,
    roll: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    speed: 0,
    groundY: g0,
    agl: EYE_HEIGHT,
    gait: 'idle',          // idle | walk | run | wade | mud_slog | scout
    stamina: 1.0,          // 0..1
    stridePhase: 0,        // radians
    stepTriggered: false,
    stepFoot: 0,           // 0 left, 1 right
    bobY: 0,
    bobX: 0,
    brushContact: 0,       // 0..1 physical contact with understory leaves & branches
    branchDrag: 0,         // 0..0.45 speed reduction from dense foliage
    mudResistance: 0,      // 0..0.55 speed reduction from mud/water
    slopeFactor: 1.0,
    movementNoise: 0,      // 0..1 acoustic disturbance emitted by observer (fed to Package C wildlife)
    pushRadius: 1.45,      // m radius around observer capsule pushing foliage outward
    surface: field.surfaceCondition(startX, startZ, { seasonIndex: 0.5, rainMmH: 0, rainAccumulation: 0, baseSoilMoisture: 0.5, waterTableOffsetM: 0.15, litterDryness: 0.45 })
  };

  let lastHalfCycle = 0;

  function teleport(x, z, agl = EYE_HEIGHT, yaw = state.yaw, pitch = state.pitch) {
    state.x = clamp(x, -halfBound, halfBound);
    state.z = clamp(z, -halfBound, halfBound);
    state.groundY = field.groundHeight(state.x, state.z);
    state.y = state.groundY + Math.max(EYE_HEIGHT, agl);
    state.agl = state.y - state.groundY;
    state.yaw = yaw;
    state.pitch = clamp(pitch, -1.42, 1.32);
    state.vx = 0;
    state.vz = 0;
    state.vy = 0;
    state.speed = 0;
    state.bobY = 0;
    state.bobX = 0;
    state.roll = 0;
  }

  /**
   * Advances Package A physics & camera dynamics.
   * @param {number} dt seconds
   * @param {{forward:number, right:number, up:number, run:boolean, turnYaw?:number, turnPitch?:number}} input
   * @param {object} envState EnvironmentState.state
   * @param {function=} foliageDensityFn optional (x,z) => 0..1 local understory contact density
   */
  function step(dt, input, envState, foliageDensityFn = null) {
    const d = clamp(dt || 0, 0, 0.1);
    state.stepTriggered = false;

    if (input.turnYaw) state.yaw += input.turnYaw;
    if (input.turnPitch) state.pitch = clamp(state.pitch + input.turnPitch, -1.42, 1.32);

    const fwdIn = clamp(input.forward || 0, -1, 1);
    const rightIn = clamp(input.right || 0, -1, 1);
    const upIn = clamp(input.up || 0, -1, 1);
    const inLen = Math.hypot(fwdIn, rightIn);
    const nf = inLen > 1 ? fwdIn / inLen : fwdIn;
    const nr = inLen > 1 ? rightIn / inLen : rightIn;

    const surf = field.surfaceCondition(state.x, state.z, envState);
    state.surface = surf;
    const norm = field.slopeAndNormal(state.x, state.z);

    // Compute world horizontal wish direction (forward = -sin(yaw), -cos(yaw))
    const sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
    const wishX = -sy * nf + cy * nr;
    const wishZ = -cy * nf - sy * nr;

    const isScout = Boolean(envState.scoutFlightMode);

    if (isScout) {
      // Aerial scout overview mode (still grounded safely above terrain)
      const targetSpd = (input.run ? SCOUT_FAST : SCOUT_SPEED) * clamp(inLen, 0, 1);
      const accel = 1 - Math.exp(-d * 6.5);
      state.vx += (wishX * targetSpd - state.vx) * accel;
      state.vz += (wishZ * targetSpd - state.vz) * accel;
      const vSpd = input.run ? 45 : 20;
      state.vy += (upIn * vSpd - state.vy) * accel;

      state.x = clamp(state.x + state.vx * d, -halfBound, halfBound);
      state.z = clamp(state.z + state.vz * d, -halfBound, halfBound);
      state.groundY = field.groundHeight(state.x, state.z);
      state.y = clamp(state.y + state.vy * d, state.groundY + EYE_HEIGHT, state.groundY + 650);
      state.agl = state.y - state.groundY;
      state.speed = Math.hypot(state.vx, state.vz);
      state.gait = 'scout';
      state.brushContact = 0;
      state.branchDrag = 0;
      state.mudResistance = 0;
      state.bobY *= Math.exp(-d * 10);
      state.bobX *= Math.exp(-d * 10);
      state.roll *= Math.exp(-d * 10);
      state.movementNoise = clamp(state.agl < 25 ? 0.35 : 0.05, 0, 1);
      return state;
    }

    // ---- Grounded Field Locomotion (Package A) ----
    // 1. Directional slope penalty (uphill slows more than gentle downhill)
    const dirGrade = inLen > 0.05 ? (wishX * norm.gx + wishZ * norm.gz) / Math.max(0.1, inLen) : 0;
    const slopeFactor = dirGrade > 0
      ? clamp(1.0 - dirGrade * 1.15, 0.42, 1.0)
      : clamp(1.0 + Math.min(0.12, -dirGrade * 0.25), 0.85, 1.12);
    state.slopeFactor = slopeFactor;

    // 2. Mud & flooded ground resistance (Option 03)
    let mudRes = 0;
    if (envState.mudPhysicsEnabled !== false) {
      const mudDrag = clamp(surf.mudDepth * 1.85, 0, 0.44);
      const waterDrag = clamp(surf.waterDepth * 1.35, 0, 0.54);
      mudRes = Math.max(mudDrag, waterDrag);
    }
    state.mudResistance = mudRes;

    // 3. Physical vegetation / branch density contact & drag (Option 04)
    const localFoliage = foliageDensityFn
      ? foliageDensityFn(state.x, state.z)
      : clamp((surf.cls === 0 ? 0.65 : surf.cls === 2 ? 0.72 : 0.18) * (envState.foliageVigor ?? 0.8), 0, 1);
    const branchDrag = envState.foliagePushEnabled !== false
      ? clamp(localFoliage * 0.34, 0, 0.36)
      : 0;
    state.branchDrag = branchDrag;

    // 4. Stamina management
    const wantsRun = Boolean(input.run) && inLen > 0.25 && state.stamina > 0.08 && surf.waterDepth < 0.28;
    const isRunning = wantsRun;
    if (isRunning) {
      const drain = (0.14 + mudRes * 0.22 + Math.max(0, dirGrade) * 0.28 + branchDrag * 0.15) * d;
      state.stamina = clamp(state.stamina - drain, 0, 1);
    } else {
      const regen = (inLen < 0.1 ? 0.22 : 0.10) * d;
      state.stamina = clamp(state.stamina + regen, 0, 1);
    }

    const baseTargetSpd = (isRunning ? RUN_SPEED : WALK_SPEED) * clamp(inLen, 0, 1);
    const effectiveMaxSpd = baseTargetSpd * slopeFactor * (1 - mudRes) * (1 - branchDrag);

    // Slippery mud lowers horizontal acceleration/braking authority slightly
    const grip = envState.mudPhysicsEnabled !== false ? clamp(1.0 - mudRes * 0.65, 0.35, 1.0) : 1.0;
    const tau = inLen > 0.05 ? (10.5 * grip) : (13.5 * grip);
    const blend = 1 - Math.exp(-d * tau);
    state.vx += (wishX * effectiveMaxSpd - state.vx) * blend;
    state.vz += (wishZ * effectiveMaxSpd - state.vz) * blend;

    const prevX = state.x, prevZ = state.z;
    state.x = clamp(state.x + state.vx * d, -halfBound, halfBound);
    state.z = clamp(state.z + state.vz * d, -halfBound, halfBound);

    const moved = Math.hypot(state.x - prevX, state.z - prevZ);
    state.speed = d > 1e-4 ? moved / d : 0;

    // Ground following (sink eyes slightly when slogging in deep mud or stepping across terrain)
    state.groundY = field.groundHeight(state.x, state.z);
    const mudSink = envState.mudPhysicsEnabled !== false ? Math.min(0.14, surf.mudDepth * 0.45) : 0;
    const targetY = state.groundY + EYE_HEIGHT - mudSink;
    state.y += (targetY - state.y) * (1 - Math.exp(-d * 14));
    state.agl = Math.max(0.5, state.y - state.groundY);

    // Contact intensity with leaves/branches increases sharply while pushing through dense vegetation
    const targetBrush = envState.foliagePushEnabled !== false
      ? clamp(localFoliage * clamp(state.speed / 1.35, 0, 1.25), 0, 1)
      : 0;
    state.brushContact += (targetBrush - state.brushContact) * (1 - Math.exp(-d * 9));

    // Gait classification
    if (state.speed < 0.25) state.gait = 'idle';
    else if (surf.waterDepth >= 0.08) state.gait = 'wade';
    else if (surf.mudDepth >= 0.06) state.gait = 'mud_slog';
    else if (isRunning && state.speed > 2.8) state.gait = 'run';
    else state.gait = 'walk';

    // 5. Realistic stride cadence & camera bob (Option 05)
    const strideLen = state.gait === 'run' ? 1.52 : state.gait === 'wade' || state.gait === 'mud_slog' ? 0.92 : 1.18;
    if (moved > 0.001) {
      state.stridePhase += (moved / strideLen) * Math.PI;
      const halfCycle = Math.floor(state.stridePhase / Math.PI);
      if (halfCycle > lastHalfCycle) {
        lastHalfCycle = halfCycle;
        state.stepTriggered = true;
        state.stepFoot = halfCycle & 1;
      }
    }

    const comfortScale = envState.reducedMotion ? 0.14 : 1.0;
    const speedRatio = clamp(state.speed / RUN_SPEED, 0, 1);
    const bobAmpY = (0.032 + 0.045 * speedRatio) * comfortScale * clamp(state.speed / 1.2, 0, 1);
    const bobAmpX = (0.018 + 0.016 * speedRatio) * comfortScale * clamp(state.speed / 1.2, 0, 1);
    const targetBobY = Math.abs(Math.sin(state.stridePhase)) * -bobAmpY * 1.2 + Math.sin(state.stridePhase * 2) * bobAmpY * 0.35;
    const targetBobX = Math.cos(state.stridePhase) * bobAmpX;
    const targetRoll = (-nr * 0.018 + Math.cos(state.stridePhase) * 0.008 * clamp(state.speed / 2, 0, 1)) * comfortScale;

    const camSmooth = 1 - Math.exp(-d * 14);
    state.bobY += (targetBobY - state.bobY) * camSmooth;
    state.bobX += (targetBobX - state.bobX) * camSmooth;
    state.roll += (targetRoll - state.roll) * camSmooth;

    // 6. Observer acoustic disturbance footprint (fed to Package C wildlife reactions)
    const surfaceLoudness = surf.surfaceType === 'dry_litter' ? 1.25
      : surf.surfaceType === 'shallow_water' ? 1.35
      : surf.surfaceType === 'mud' ? 0.95 : 0.85;
    const rawNoise = clamp((state.speed / RUN_SPEED) * 0.72 * surfaceLoudness + state.brushContact * 0.42, 0, 1);
    state.movementNoise += (rawNoise - state.movementNoise) * (1 - Math.exp(-d * 5));

    return state;
  }

  return {
    state,
    teleport,
    step
  };
}
