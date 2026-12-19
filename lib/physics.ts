/**
 * Shared scientific physics engine for HomeInspector sensors.
 * Acoustic module implements IEC 61672-1 A-weighting, energy-averaged Leq,
 * L90 quiet background percentile, and T15/T20 energy-decay RT60 estimation.
 */

const A_WEIGHT_F1_SQ = 20.6 * 20.6;
const A_WEIGHT_F2_SQ = 107.7 * 107.7;
const A_WEIGHT_F3_SQ = 737.9 * 737.9;
const A_WEIGHT_F4_SQ = 12194 * 12194;

// Mean-square power of the Blackman window (a0=0.42, a1=0.5, a2=0.08) used by WebAudio AnalyserNode
const WEBAUDIO_BLACKMAN_POWER = 0.42 * 0.42 + (0.5 * 0.5) / 2 + (0.08 * 0.08) / 2; // 0.3046

const MIN_DBA = 24;
const MAX_DBA = 108;
const DEFAULT_MEMS_CALIBRATION_DB = 102;
const MIN_RT60_MS = 160;
const MAX_RT60_MS = 1100;
const CONSERVATIVE_ROOM_RT60_MS = 280;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Official IEC 61672-1 A-weighting gain A(f) in decibels.
 * Attenuates low-frequency rumble/wind (< 250 Hz) and ultrasonic noise to match human ear sensitivity.
 */
export function aWeightingDb(freqHz: number): number {
  if (!Number.isFinite(freqHz) || freqHz <= 0) {
    return -120;
  }

  const f2 = freqHz * freqHz;
  const f4 = f2 * f2;
  const numerator = A_WEIGHT_F4_SQ * f4;
  const denominator =
    (f2 + A_WEIGHT_F1_SQ) *
    Math.sqrt((f2 + A_WEIGHT_F2_SQ) * (f2 + A_WEIGHT_F3_SQ)) *
    (f2 + A_WEIGHT_F4_SQ);

  if (denominator <= 0 || numerator <= 0) {
    return -120;
  }

  const ra = numerator / denominator;
  return 20 * Math.log10(ra) + 2.0;
}

/**
 * Integrates A-weighted acoustic energy across 20 Hz - 16000 Hz from WebAudio
 * AnalyserNode.getFloatFrequencyData() dBFS bins.
 *
 * Compensates for WebAudio's one-sided Blackman-windowed FFT normalization so
 * a full-scale 1 kHz tone maps cleanly to -3.01 dBFS + calibrationOffsetDb.
 */
export function computeAWeightedDba(
  freqDbBins: Float32Array,
  sampleRate: number,
  calibrationOffsetDb: number = DEFAULT_MEMS_CALIBRATION_DB
): number {
  if (!freqDbBins || freqDbBins.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return MIN_DBA;
  }

  const fftSize = freqDbBins.length * 2;
  const binHz = sampleRate / fftSize;

  let weightedPowerSum = 0;

  for (let k = 1; k < freqDbBins.length; k++) {
    const freqHz = k * binHz;
    if (freqHz < 20) continue;
    if (freqHz > 16000) break;

    const binDb = freqDbBins[k];
    if (!Number.isFinite(binDb) || binDb <= -140) continue;

    const weightedDb = binDb + aWeightingDb(freqHz);
    weightedPowerSum += Math.pow(10, weightedDb / 10);
  }

  if (weightedPowerSum <= 1e-16) {
    return MIN_DBA;
  }

  // Factor of 2 converts positive-frequency bins to full two-sided energy;
  // dividing by WEBAUDIO_BLACKMAN_POWER removes Blackman window power attenuation.
  const rmsWeightedPower = (2 * weightedPowerSum) / WEBAUDIO_BLACKMAN_POWER;
  const dbfsA = 10 * Math.log10(rmsWeightedPower);
  const dba = clamp(dbfsA + calibrationOffsetDb, MIN_DBA, MAX_DBA);

  return Math.round(dba * 10) / 10;
}

/**
 * Computes true energy-averaged equivalent continuous sound level (Leq)
 * and the 10th-percentile quiet background floor (L90) in dBA.
 */
export function computeAcousticStats(samplesDba: number[]): { leqDb: number; l90Db: number } {
  const valid = samplesDba.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return { leqDb: 35, l90Db: 32 };
  }

  let linearEnergySum = 0;
  for (let i = 0; i < valid.length; i++) {
    linearEnergySum += Math.pow(10, valid[i] / 10);
  }
  const leqExact = 10 * Math.log10(linearEnergySum / valid.length);

  const sorted = [...valid].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * 0.1;
  const lowerIdx = Math.floor(pos);
  const upperIdx = Math.ceil(pos);
  const frac = pos - lowerIdx;
  const l90Exact =
    lowerIdx === upperIdx
      ? sorted[lowerIdx]
      : sorted[lowerIdx] * (1 - frac) + sorted[upperIdx] * frac;

  const leqDb = clamp(Math.round(leqExact), MIN_DBA, MAX_DBA);
  const l90Db = clamp(Math.round(Math.min(l90Exact, leqExact)), MIN_DBA, MAX_DBA);

  return { leqDb, l90Db };
}

/**
 * Estimates room reverberation time (RT60 in ms) from a timestamped dBA decay envelope
 * following a hand-clap impulse.
 *
 * - Detects a genuine clap impulse when peak >= baselineDb + 12 dB.
 * - Fits an OLS linear regression slope over the decay segment from -3 dB to -18 dB below peak
 *   (T15/T20 extrapolated to -60 dB) and clamps to 160-1100 ms.
 * - Returns conservative 280 ms with clapDetected: false when no clear clap impulse is present.
 */
export function estimateRt60Ms(
  envelopeDb: { tMs: number; db: number }[],
  baselineDb: number
): { echoMs: number; clapDetected: boolean } {
  const points = envelopeDb
    .filter((p) => Number.isFinite(p.tMs) && Number.isFinite(p.db))
    .sort((a, b) => a.tMs - b.tMs);

  if (points.length < 4 || !Number.isFinite(baselineDb)) {
    return { echoMs: CONSERVATIVE_ROOM_RT60_MS, clapDetected: false };
  }

  // Locate strongest impulse peak
  let peakIdx = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].db > points[peakIdx].db) {
      peakIdx = i;
    }
  }

  const peak = points[peakIdx];
  if (peak.db < baselineDb + 12) {
    return { echoMs: CONSERVATIVE_ROOM_RT60_MS, clapDetected: false };
  }

  const upperBound = peak.db - 3;
  const lowerBound = Math.max(peak.db - 18, baselineDb + 2);

  // Extract monotonic decay points in the [-3 dB, -18 dB] window after the peak
  const decaySegment: { dt: number; db: number }[] = [];
  let enteredWindow = false;
  let minSeenDb = peak.db;

  for (let i = peakIdx + 1; i < points.length; i++) {
    const dt = points[i].tMs - peak.tMs;
    if (dt <= 0) continue;
    if (dt > 1500) break;

    const db = points[i].db;

    // Stop if a subsequent loud impulse/rebound interrupts the decay tail
    if (enteredWindow && db > minSeenDb + 5) {
      break;
    }

    if (db <= upperBound && db >= lowerBound) {
      enteredWindow = true;
      decaySegment.push({ dt, db });
      if (db < minSeenDb) minSeenDb = db;
    } else if (enteredWindow && db < lowerBound) {
      // Include first crossing point below lowerBound if segment is still short
      if (decaySegment.length < 3 && db >= peak.db - 22) {
        decaySegment.push({ dt, db });
      }
      break;
    } else if (!enteredWindow && db < lowerBound) {
      // Fast dry-room decay jumped past the -3..-18 dB band between frames
      decaySegment.push({ dt: 0, db: peak.db });
      decaySegment.push({ dt, db: Math.max(db, baselineDb) });
      break;
    }
  }

  // Fallback for short decays where only 1 point fell inside [-3, -18]
  if (decaySegment.length === 1) {
    decaySegment.unshift({ dt: 0, db: peak.db });
  }

  if (decaySegment.length < 2) {
    return { echoMs: CONSERVATIVE_ROOM_RT60_MS, clapDetected: false };
  }

  // Ordinary least-squares linear regression of dB(dt) = a + slope * dt
  const n = decaySegment.length;
  let sumT = 0;
  let sumDb = 0;
  for (let i = 0; i < n; i++) {
    sumT += decaySegment[i].dt;
    sumDb += decaySegment[i].db;
  }
  const meanT = sumT / n;
  const meanDb = sumDb / n;

  let cov = 0;
  let varT = 0;
  for (let i = 0; i < n; i++) {
    const dt = decaySegment[i].dt - meanT;
    const dDb = decaySegment[i].db - meanDb;
    cov += dt * dDb;
    varT += dt * dt;
  }

  if (varT <= 0) {
    return { echoMs: CONSERVATIVE_ROOM_RT60_MS, clapDetected: false };
  }

  const slopeDbPerMs = cov / varT;
  // Require a genuine downward acoustic decay (not a sustained continuous tone)
  if (slopeDbPerMs >= -0.015) {
    return { echoMs: CONSERVATIVE_ROOM_RT60_MS, clapDetected: false };
  }

  const extrapolatedRt60Ms = -60 / slopeDbPerMs;
  const echoMs = clamp(Math.round(extrapolatedRt60Ms), MIN_RT60_MS, MAX_RT60_MS);

  return { echoMs, clapDetected: true };
}

export type CondensationRisk = "faible" | "modere" | "eleve";

export interface PsychrometricHumidityParams {
  avgTemp7d: number;
  avgDewPoint7d: number;
  avgHumidity7d: number;
  floor: "rdc" | "middle" | "top";
  ventilation: "mono" | "cross";
  solarOrientation: string;
}

export interface PsychrometricHumidityResult {
  physicalIndoorRh: number;
  indoorDewPointC: number;
  dewPointMarginC: number;
  condensationRisk: CondensationRisk;
}

/**
 * Magnus-Tetens saturation vapor pressure e_s(T) in hPa for temperature T in °C.
 */
export function saturationVaporPressureHpa(tempC: number): number {
  return 6.112 * Math.exp((17.62 * tempC) / (243.12 + tempC));
}

/**
 * Inverse Magnus-Tetens dew point temperature in °C from vapor pressure e in hPa.
 */
function dewPointFromVaporPressureC(vaporPressureHpa: number): number {
  const safeE = Math.max(0.5, vaporPressureHpa);
  const gamma = Math.log(safeE / 6.112);
  return (243.12 * gamma) / (17.62 - gamma);
}

/**
 * Computes physical indoor relative humidity, indoor dew point, and exterior-wall
 * condensation margin using Magnus-Tetens psychrometrics and building physics.
 */
export function computePsychrometricHumidity(
  params: PsychrometricHumidityParams
): PsychrometricHumidityResult {
  const tOut = Number.isFinite(params.avgTemp7d) ? clamp(params.avgTemp7d, -10, 48) : 19;
  const rhOut = Number.isFinite(params.avgHumidity7d) ? clamp(params.avgHumidity7d, 10, 100) : 70;
  const esOut = saturationVaporPressureHpa(tOut);

  // Outdoor vapor pressure e_out = e_s(T_dew,7d), safely bounded by saturation at T_out
  const eOut = Number.isFinite(params.avgDewPoint7d)
    ? Math.min(esOut, saturationVaporPressureHpa(clamp(params.avgDewPoint7d, -20, tOut)))
    : (rhOut / 100) * esOut;

  // Indoor living temperature T_in = clamp(T_out + 2.5, 17.5, 25)
  const tIn = clamp(tOut + 2.5, 17.5, 25);
  const esIn = saturationVaporPressureHpa(tIn);

  // Realistic indoor vapor gain Δe from occupancy/ventilation + floor capillary/roof load
  const ventDeltaE = params.ventilation === "cross" ? 0.7 : 2.3;
  const floorDeltaE = params.floor === "rdc" ? 1.5 : params.floor === "top" ? 0.6 : 0.2;
  const deltaE = ventDeltaE + floorDeltaE;

  const rawIndoorRh = 100 * ((eOut + deltaE) / esIn);
  const physicalIndoorRh = Math.round(clamp(rawIndoorRh, 25, 94));

  // Indoor dew point consistent with clamped physical RH
  const effectiveIndoorVaporHpa = (physicalIndoorRh / 100) * esIn;
  const indoorDewPointC = Number(dewPointFromVaporPressureC(effectiveIndoorVaporHpa).toFixed(1));

  // Cold exterior wall inner-surface temperature T_wall accounting for nocturnal cooling,
  // North orientation solar deficit, and RDC / Top thermal bridges
  const orient = (params.solarOrientation || "").toLowerCase();
  const isNorth =
    (orient.includes("nord") || orient.includes("north")) &&
    !orient.includes("sud") &&
    !orient.includes("south");
  const isSouth =
    (orient.includes("sud") || orient.includes("south")) &&
    !orient.includes("nord") &&
    !orient.includes("north");
  const isPartialSouth =
    isSouth &&
    (orient.includes("est") ||
      orient.includes("east") ||
      orient.includes("ouest") ||
      orient.includes("west"));

  const nightOutdoorC = tOut - 3.0;
  const baseWallDropC = 0.35 * Math.max(3.5, tIn - nightOutdoorC);
  const orientAdjustC = isNorth ? -1.1 : isPartialSouth ? 0.25 : isSouth ? 0.7 : 0;
  const floorBridgeDropC = params.floor === "rdc" ? 0.9 : params.floor === "top" ? 0.8 : 0.2;

  const rawWallTempC = tIn - baseWallDropC - floorBridgeDropC + orientAdjustC;
  const tWall = clamp(rawWallTempC, Math.min(tOut - 1.5, tIn - 4.5), tIn - 0.3);

  const dewPointMarginC = Math.round((tWall - indoorDewPointC) * 10) / 10;
  const condensationRisk: CondensationRisk =
    dewPointMarginC <= 1.5 ? "eleve" : dewPointMarginC <= 3.5 ? "modere" : "faible";

  return {
    physicalIndoorRh,
    indoorDewPointC,
    dewPointMarginC,
    condensationRisk,
  };
}

export interface SolarExposureParams {
  lat: number;
  azimuthDeg: number;
  sunshineRatio?: number;
  floor?: "rdc" | "middle" | "top";
}

export interface SolarExposureResult {
  orientation: string;
  sunHoursWinter: number;
  sunHoursSummer: number;
  sunshineRatioPct: number;
  baseSolarScore: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const DEFAULT_MOROCCO_SUNSHINE_RATIO = 0.74;

const FLOOR_SHADING_FACTOR: Record<"rdc" | "middle" | "top", number> = {
  rdc: 0.72,
  middle: 0.92,
  top: 1.0,
};

function shortestAngularDiffDeg(a: number, b: number): number {
  const diff = (((a - b) % 360) + 540) % 360 - 180;
  return Math.abs(diff);
}

function azimuthToOrientationLabel(azimuthDeg: number): string {
  const n = ((Math.round(azimuthDeg) % 360) + 360) % 360;
  const labels = [
    "Nord (N)",
    "Nord-Est (NE)",
    "Est (E)",
    "Sud-Est (SE)",
    "Sud (S)",
    "Sud-Ouest (SO)",
    "Ouest (O)",
    "Nord-Ouest (NO)",
  ];
  const idx = Math.round(n / 45) % 8;
  return labels[idx];
}

/**
 * Simulates direct-window solar hours across a 24h day in 15-minute steps for a given
 * latitude and solar declination (Winter Solstice = -23.44°, Summer Solstice = +23.44°).
 * Counts steps where solar altitude > 8° (urban skyline clearance) AND solar azimuth
 * is within ±72° of the window's normal azimuth.
 */
function simulateSolsticeDirectHours(
  latDeg: number,
  declinationDeg: number,
  windowAzimuthDeg: number
): number {
  const latRad = latDeg * DEG_TO_RAD;
  const decRad = declinationDeg * DEG_TO_RAD;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinDec = Math.sin(decRad);
  const cosDec = Math.cos(decRad);

  let directSteps = 0;
  const stepHours = 0.25; // 15-minute steps
  const totalSteps = 96;

  for (let i = 0; i < totalSteps; i++) {
    const solarHour = (i + 0.5) * stepHours;
    const hourAngleRad = (solarHour - 12) * 15 * DEG_TO_RAD;
    const cosH = Math.cos(hourAngleRad);
    const sinH = Math.sin(hourAngleRad);

    const sinAlt = clamp(sinLat * sinDec + cosLat * cosDec * cosH, -1, 1);
    const altDeg = Math.asin(sinAlt) * RAD_TO_DEG;
    if (altDeg <= 8) continue;

    // Exact clockwise azimuth from North (0° N, 90° E, 180° S, 270° W)
    const eastComponent = -cosDec * sinH;
    const northComponent = cosLat * sinDec - sinLat * cosDec * cosH;
    const sunAzimuthDeg = ((Math.atan2(eastComponent, northComponent) * RAD_TO_DEG) + 360) % 360;

    if (shortestAngularDiffDeg(sunAzimuthDeg, windowAzimuthDeg) <= 72) {
      directSteps++;
    }
  }

  return directSteps * stepHours;
}

/**
 * Astronomical solar exposure calculator for any latitude, window azimuth,
 * Open-Meteo local sunshine ratio, and urban floor shading level.
 */
export function computeSolarExposure(params: SolarExposureParams): SolarExposureResult {
  const safeLat = Number.isFinite(params.lat) ? clamp(params.lat, -66, 66) : 33.57;
  const normalizedAzimuth = Number.isFinite(params.azimuthDeg)
    ? ((params.azimuthDeg % 360) + 360) % 360
    : 180;
  const clampedSunshineRatio = Number.isFinite(params.sunshineRatio)
    ? clamp(params.sunshineRatio as number, 0.35, 0.95)
    : DEFAULT_MOROCCO_SUNSHINE_RATIO;
  const floorFactor = FLOOR_SHADING_FACTOR[params.floor ?? "middle"];

  const rawWinterHours = simulateSolsticeDirectHours(safeLat, -23.44, normalizedAzimuth);
  const rawSummerHours = simulateSolsticeDirectHours(safeLat, 23.44, normalizedAzimuth);

  const effectiveFactor = clampedSunshineRatio * floorFactor;
  const sunHoursWinter = Number((rawWinterHours * effectiveFactor).toFixed(1));
  const sunHoursSummer = Number((rawSummerHours * effectiveFactor).toFixed(1));
  const sunshineRatioPct = Math.round(clampedSunshineRatio * 100);

  // Score prioritizes winter direct sun (fights dampness/mold) + balanced summer daylight,
  // with a mild thermal-comfort penalty for intense late-afternoon West overheating.
  const winterComponent = Math.min(68, sunHoursWinter * 13.5);
  const summerBalanceComponent = Math.min(10, sunHoursSummer * 2.5);
  const westDist = shortestAngularDiffDeg(normalizedAzimuth, 270);
  const westFactor = Math.max(0, 1 - westDist / 45);
  const westOverheatPenalty =
    sunHoursSummer > 3.0 ? westFactor * Math.min(9, (sunHoursSummer - 2.5) * 3.0) : 0;

  const baseSolarScore = Math.round(
    clamp(22 + winterComponent + summerBalanceComponent - westOverheatPenalty, 20, 96)
  );

  return {
    orientation: azimuthToOrientationLabel(normalizedAzimuth),
    sunHoursWinter,
    sunHoursSummer,
    sunshineRatioPct,
    baseSolarScore,
  };
}


