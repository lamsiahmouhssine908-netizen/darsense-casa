export type HealthProfileId = "standard" | "asthma" | "rheumatism" | "telework";
export type AiEngine = "gemini" | "oms-fallback";

export type FloorLevel = "rdc" | "middle" | "top";
export type VentilationType = "mono" | "cross";

export interface BuildingPhysics {
  floor: FloorLevel;
  ventilation: VentilationType;
}

export interface WeatherBaseline7d {
  avgHumidity7d: number;
  avgDewPoint7d: number;
  avgTemp7d: number;
  maxHumidity7d: number;
}

export interface SolarAnalysis {
  azimuth: number;
  orientation: string;
  sunHoursWinter: number;
  windKmh: number;
  outdoorHumidity: number;
  solarScore: number;
}

export interface AcousticAnalysis {
  ambientDb: number;
  peakDb: number;
  echoMs: number;
  isolationGrade: "Excellente" | "Moyenne" | "Faible";
  acousticScore: number;
}

export interface WallAnalysis {
  humidityRisk: number;
  moldDetected: boolean;
  fissuresDetected: boolean;
  cracksDetected?: boolean;
  visualSummary: string;
  wallScore: number;
  coverageDeg?: number;
  framesAnalyzed?: number;
  observations?: string[];
  engine?: AiEngine;
  humidityRange?: [number, number];
  confidenceScore?: number;
  buildingPhysics?: BuildingPhysics;
  weatherBaseline7d?: WeatherBaseline7d;
  hotspotFindings?: {
    zone: "ceiling_corner" | "window_frame" | "baseboard";
    status: "clean" | "warning" | "high_risk";
    note: string;
  }[];
}

export interface NetworkAnalysis {
  pingMs: number;
  downloadMbps: number;
  effectiveType: string;
  networkScore: number;
}

export interface AmenityItem {
  name: string;
  type: "pharmacy" | "park" | "school" | "cafe" | "transit" | "supermarket" | "clinic";
  distanceM: number;
  lat?: number;
  lng?: number;
}

export interface NeighborhoodCategoryCoverage {
  type: AmenityItem["type"];
  label: string;
  count: number;
  nearestName?: string;
  nearestDistanceM?: number;
}

export interface NeighborhoodInsights {
  live: boolean;
  searchRadiusM: number;
  coverageScore: number; // 0-100
  categories: NeighborhoodCategoryCoverage[];
  strengths: string[];
  weaknesses: string[];
  advice: string[];
}

export interface ConditionAlert {
  condition: string;
  status: "safe" | "warning" | "danger";
  badgeText: string;
  reason: string;
}

export interface HealthMatchResult {
  globalScore: number;
  personalMatchScore: number;
  verdict: "Recommandé" | "Sous conditions" | "Déconseillé";
  headlineSummary: string;
  conditionAlerts: ConditionAlert[];
  negotiationTip: string;
  usedAI?: boolean;
  engine?: AiEngine;
}

export interface PropertyScan {
  id: string;
  title: string;
  neighborhood: string;
  lat: number;
  lng: number;
  createdAt: string;
  profile: HealthProfileId;
  customNote?: string;
  solar: SolarAnalysis;
  acoustic: AcousticAnalysis;
  wall: WallAnalysis;
  network: NetworkAnalysis;
  amenities: AmenityItem[];
  neighborhoodInsights?: NeighborhoodInsights;
  healthMatch: HealthMatchResult;
}

export const HEALTH_PROFILES: {
  id: HealthProfileId;
  label: string;
  darija: string;
  desc: string;
}[] = [
  {
    id: "standard",
    label: "Standard",
    darija: "استعمال عادي",
    desc: "Équilibre global confort, lumière, bruit et réseau",
  },
  {
    id: "asthma",
    label: "Asthme & Allergies",
    darija: "الربو / الضيقة والحساسية",
    desc: "Tolérance zéro à l'humidité, moisissures et manque d'aération",
  },
  {
    id: "rheumatism",
    label: "Rhumatisme / Articulations",
    darija: "الروماتيزم والبرودة",
    desc: "Priorité à l'ensoleillement hivernal et protection contre le vent humide",
  },
  {
    id: "telework",
    label: "Télétravail / Sensible au bruit",
    darija: "العمل عن بعد والهدوء",
    desc: "Priorité à l'isolation phonique (<45 dB) et stabilité 4G/5G",
  },
];

export function azimuthToOrientation(deg: number): {
  orientation: string;
  sunHoursWinter: number;
  baseSolarScore: number;
} {
  const n = ((deg % 360) + 360) % 360;
  if (n >= 135 && n <= 225) {
    return { orientation: "Sud (S)", sunHoursWinter: 6.5, baseSolarScore: 92 };
  }
  if (n > 225 && n < 300) {
    return { orientation: "Sud-Ouest / Ouest", sunHoursWinter: 4.8, baseSolarScore: 76 };
  }
  if (n >= 60 && n < 135) {
    return { orientation: "Est / Sud-Est", sunHoursWinter: 5.2, baseSolarScore: 82 };
  }
  return { orientation: "Nord / Nord-Ouest", sunHoursWinter: 1.8, baseSolarScore: 38 };
}

/**
 * Moteur de calcul déterministe basé sur les normes OMS (WHO Housing & Health Guidelines).
 * Utilisé comme référence scientifique et fallback garanti si l'API Gemini est indisponible.
 */
export function computeDeterministicHealthMatch(
  solar: SolarAnalysis,
  acoustic: AcousticAnalysis,
  wall: WallAnalysis,
  network: NetworkAnalysis,
  profile: HealthProfileId
): HealthMatchResult {
  const globalScore = Math.round(
    wall.wallScore * 0.35 +
      solar.solarScore * 0.25 +
      acoustic.acousticScore * 0.25 +
      network.networkScore * 0.15
  );

  let personal = globalScore;
  if (profile === "asthma") {
    personal = Math.round(
      wall.wallScore * 0.55 +
        solar.solarScore * 0.3 +
        acoustic.acousticScore * 0.1 +
        network.networkScore * 0.05
    );
    if (wall.moldDetected) personal = Math.min(personal, 36);
    if (wall.humidityRisk > 65) personal -= 12;
  } else if (profile === "rheumatism") {
    personal = Math.round(
      solar.solarScore * 0.45 +
        wall.wallScore * 0.4 +
        acoustic.acousticScore * 0.1 +
        network.networkScore * 0.05
    );
    if (solar.windKmh > 20 && solar.sunHoursWinter < 3) personal -= 10;
  } else if (profile === "telework") {
    personal = Math.round(
      acoustic.acousticScore * 0.5 +
        network.networkScore * 0.35 +
        solar.solarScore * 0.1 +
        wall.wallScore * 0.05
    );
    if (acoustic.ambientDb > 58) personal -= 10;
  }
  personal = Math.max(8, Math.min(98, personal));

  const asthmaStatus: "safe" | "warning" | "danger" =
    wall.moldDetected || wall.humidityRisk >= 65
      ? "danger"
      : wall.humidityRisk >= 45 || solar.solarScore < 55
      ? "warning"
      : "safe";

  const rheumStatus: "safe" | "warning" | "danger" =
    solar.sunHoursWinter < 3 && wall.humidityRisk >= 55
      ? "danger"
      : solar.sunHoursWinter < 4.5 || solar.windKmh > 20
      ? "warning"
      : "safe";

  const noiseStatus: "safe" | "warning" | "danger" =
    acoustic.ambientDb >= 58 || acoustic.isolationGrade === "Faible"
      ? "danger"
      : acoustic.ambientDb >= 45
      ? "warning"
      : "safe";

  const netStatus: "safe" | "warning" | "danger" =
    network.downloadMbps < 8 ? "danger" : network.downloadMbps < 20 ? "warning" : "safe";

  const conditionAlerts: ConditionAlert[] = [
    {
      condition: "Asthme & Allergies (الربو والحساسية)",
      status: asthmaStatus,
      badgeText: asthmaStatus === "danger" ? "Déconseillé" : asthmaStatus === "warning" ? "Vigilance" : "Compatible",
      reason:
        asthmaStatus === "danger"
          ? `Risque humidité à ${wall.humidityRisk}% (norme OMS : 40–60%). Risque élevé de moisissures et acariens.`
          : asthmaStatus === "warning"
          ? `Humidité modérée (${wall.humidityRisk}%) avec ensoleillement ${solar.orientation}. Aération quotidienne obligatoire.`
          : `Murs sains (${wall.humidityRisk}% risque) et bon renouvellement solaire conforme aux seuils OMS.`,
    },
    {
      condition: "Rhumatisme & Douleurs (الروماتيزم)",
      status: rheumStatus,
      badgeText: rheumStatus === "danger" ? "Déconseillé" : rheumStatus === "warning" ? "Vigilance" : "Compatible",
      reason:
        rheumStatus === "danger"
          ? `Faible soleil en hiver (${solar.sunHoursWinter}h/j) + humidité côtière (${solar.outdoorHumidity}%). Logement froid.`
          : `Exposition ${solar.orientation} (${solar.sunHoursWinter}h soleil/j) et vent mesuré à ${solar.windKmh} km/h.`,
    },
    {
      condition: "Sommeil, Migraine & Télétravail (الهدوء)",
      status: noiseStatus,
      badgeText: noiseStatus === "danger" ? "Déconseillé" : noiseStatus === "warning" ? "Vigilance" : "Compatible",
      reason:
        noiseStatus === "danger"
          ? `Bruit ambiant à ${acoustic.ambientDb} dB (seuil OMS nuit < 45 dB) et isolation ${acoustic.isolationGrade.toLowerCase()}.`
          : `Niveau acoustique maîtrisé (${acoustic.ambientDb} dB) avec isolation ${acoustic.isolationGrade.toLowerCase()}.`,
    },
    {
      condition: "Connectivité Indoor 4G/5G (الريزو)",
      status: netStatus,
      badgeText: netStatus === "danger" ? "Signal Faible" : netStatus === "warning" ? "Correct" : "Optimal",
      reason: `Débit intérieur mesuré à ${network.downloadMbps} Mbps (latence ${network.pingMs} ms).`,
    },
  ];

  const verdict: HealthMatchResult["verdict"] =
    personal >= 72 ? "Recommandé" : personal >= 50 ? "Sous conditions" : "Déconseillé";

  const headlineSummary =
    verdict === "Recommandé"
      ? `Logement sain (${personal}% match) respectant les principaux seuils OMS pour votre profil.`
      : verdict === "Sous conditions"
      ? `Compatibilité moyenne (${personal}%). Des points d'humidité ou de bruit demandent correction avant signature.`
      : `Alerte santé (${personal}% match) : les conditions mesurées présentent un risque concret pour votre profil.`;

  const negotiationTip =
    wall.humidityRisk >= 60
      ? "Exigez un traitement anti-humidité + peinture hydrofuge avant entrée, ou négociez -400 DH/mois sur le loyer."
      : acoustic.ambientDb >= 55
      ? "Demandez la pose de joints phoniques / double vitrage, ou négociez -300 DH/mois vu l'exposition au bruit."
      : "Score solide : ce bien justifie son loyer du marché. Vérifiez simplement le contrat et les charges syndic.";

  return {
    globalScore,
    personalMatchScore: personal,
    verdict,
    headlineSummary,
    conditionAlerts,
    negotiationTip,
    usedAI: false,
    engine: "oms-fallback",
  };
}

export const SEEDED_CASA_SCANS: PropertyScan[] = [
  {
    id: "casa-maarif-01",
    title: "Appartement 2CH — Rue Jura",
    neighborhood: "Maârif",
    lat: 33.5832,
    lng: -7.6328,
    createdAt: "2026-12-15T10:30:00Z",
    profile: "standard",
    solar: { azimuth: 175, orientation: "Sud (S)", sunHoursWinter: 6.5, windKmh: 11, outdoorHumidity: 62, solarScore: 91 },
    acoustic: { ambientDb: 43, peakDb: 54, echoMs: 180, isolationGrade: "Excellente", acousticScore: 86 },
    wall: { humidityRisk: 22, moldDetected: false, fissuresDetected: false, visualSummary: "Enduit sain, aucune trace d'infiltration détectée.", wallScore: 90 },
    network: { pingMs: 28, downloadMbps: 48.5, effectiveType: "5G / 4G+", networkScore: 94 },
    amenities: [
      { name: "Pharmacie Al Massira", type: "pharmacy", distanceM: 140 },
      { name: "Parc de la Ligue Arabe", type: "park", distanceM: 520 },
      { name: "Station Tramway Bd Ghandi", type: "transit", distanceM: 310 },
      { name: "Café Maârif", type: "cafe", distanceM: 90 },
    ],
    healthMatch: computeDeterministicHealthMatch(
      { azimuth: 175, orientation: "Sud (S)", sunHoursWinter: 6.5, windKmh: 11, outdoorHumidity: 62, solarScore: 91 },
      { ambientDb: 43, peakDb: 54, echoMs: 180, isolationGrade: "Excellente", acousticScore: 86 },
      { humidityRisk: 22, moldDetected: false, fissuresDetected: false, visualSummary: "Enduit sain.", wallScore: 90 },
      { pingMs: 28, downloadMbps: 48.5, effectiveType: "5G", networkScore: 94 },
      "standard"
    ),
  },
  {
    id: "casa-bourgogne-02",
    title: "Studio R+1 — Proche Corniche",
    neighborhood: "Bourgogne",
    lat: 33.5985,
    lng: -7.6435,
    createdAt: "2026-12-15T14:00:00Z",
    profile: "asthma",
    solar: { azimuth: 15, orientation: "Nord / Nord-Ouest", sunHoursWinter: 1.8, windKmh: 26, outdoorHumidity: 83, solarScore: 34 },
    acoustic: { ambientDb: 63, peakDb: 78, echoMs: 420, isolationGrade: "Faible", acousticScore: 39 },
    wall: { humidityRisk: 78, moldDetected: true, fissuresDetected: false, visualSummary: "Début d'efflorescence et taches sombres à l'angle plafond/fenêtre.", wallScore: 28 },
    network: { pingMs: 65, downloadMbps: 14.2, effectiveType: "4G", networkScore: 62 },
    amenities: [
      { name: "Pharmacie Bourgogne", type: "pharmacy", distanceM: 180 },
      { name: "École Primaire Al Manar", type: "school", distanceM: 290 },
      { name: "Café Littoral", type: "cafe", distanceM: 120 },
    ],
    healthMatch: computeDeterministicHealthMatch(
      { azimuth: 15, orientation: "Nord / Nord-Ouest", sunHoursWinter: 1.8, windKmh: 26, outdoorHumidity: 83, solarScore: 34 },
      { ambientDb: 63, peakDb: 78, echoMs: 420, isolationGrade: "Faible", acousticScore: 39 },
      { humidityRisk: 78, moldDetected: true, fissuresDetected: false, visualSummary: "Taches d'humidité.", wallScore: 28 },
      { pingMs: 65, downloadMbps: 14.2, effectiveType: "4G", networkScore: 62 },
      "asthma"
    ),
  },
  {
    id: "casa-benmsick-03",
    title: "Appartement Étudiant — Proche FSBM",
    neighborhood: "Ben M'Sick / Sidi Othmane",
    lat: 33.5621,
    lng: -7.5412,
    createdAt: "2026-12-16T09:15:00Z",
    profile: "telework",
    solar: { azimuth: 110, orientation: "Est / Sud-Est", sunHoursWinter: 5.2, windKmh: 14, outdoorHumidity: 67, solarScore: 80 },
    acoustic: { ambientDb: 54, peakDb: 69, echoMs: 290, isolationGrade: "Moyenne", acousticScore: 61 },
    wall: { humidityRisk: 38, moldDetected: false, fissuresDetected: true, visualSummary: "Micro-fissure superficielle sur enduit, pas de moisissure active.", wallScore: 74 },
    network: { pingMs: 36, downloadMbps: 34.0, effectiveType: "4G+", networkScore: 84 },
    amenities: [
      { name: "Faculté des Sciences Ben M'Sick", type: "school", distanceM: 250 },
      { name: "Pharmacie Ben M'Sick", type: "pharmacy", distanceM: 190 },
      { name: "Station Tramway Bd Driss El Harti", type: "transit", distanceM: 220 },
      { name: "Espace Vert Sidi Othmane", type: "park", distanceM: 410 },
    ],
    healthMatch: computeDeterministicHealthMatch(
      { azimuth: 110, orientation: "Est / Sud-Est", sunHoursWinter: 5.2, windKmh: 14, outdoorHumidity: 67, solarScore: 80 },
      { ambientDb: 54, peakDb: 69, echoMs: 290, isolationGrade: "Moyenne", acousticScore: 61 },
      { humidityRisk: 38, moldDetected: false, fissuresDetected: true, visualSummary: "Micro-fissure superficielle.", wallScore: 74 },
      { pingMs: 36, downloadMbps: 34.0, effectiveType: "4G+", networkScore: 84 },
      "telework"
    ),
  },
  {
    id: "casa-aindiab-04",
    title: "Duplex — Résidence Calme",
    neighborhood: "Anfa / Ain Diab",
    lat: 33.5912,
    lng: -7.6691,
    createdAt: "2026-12-16T11:00:00Z",
    profile: "rheumatism",
    solar: { azimuth: 205, orientation: "Sud (S)", sunHoursWinter: 6.2, windKmh: 22, outdoorHumidity: 76, solarScore: 78 },
    acoustic: { ambientDb: 38, peakDb: 48, echoMs: 160, isolationGrade: "Excellente", acousticScore: 92 },
    wall: { humidityRisk: 49, moldDetected: false, fissuresDetected: false, visualSummary: "Peinture saine mais humidité saline ambiante élevée.", wallScore: 68 },
    network: { pingMs: 24, downloadMbps: 62.0, effectiveType: "5G", networkScore: 96 },
    amenities: [
      { name: "Parc Sindibad / Espace Vert", type: "park", distanceM: 380 },
      { name: "Pharmacie Anfa", type: "pharmacy", distanceM: 300 },
      { name: "Café Corniche", type: "cafe", distanceM: 210 },
    ],
    healthMatch: computeDeterministicHealthMatch(
      { azimuth: 205, orientation: "Sud (S)", sunHoursWinter: 6.2, windKmh: 22, outdoorHumidity: 76, solarScore: 78 },
      { ambientDb: 38, peakDb: 48, echoMs: 160, isolationGrade: "Excellente", acousticScore: 92 },
      { humidityRisk: 49, moldDetected: false, fissuresDetected: false, visualSummary: "Humidité saline modérée.", wallScore: 68 },
      { pingMs: 24, downloadMbps: 62.0, effectiveType: "5G", networkScore: 96 },
      "rheumatism"
    ),
  },
];
