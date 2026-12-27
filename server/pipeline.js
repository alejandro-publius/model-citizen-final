import { readCache, writeCache } from "./cache.js";
import { throwIfAborted, withAbortSignal } from "./abort.js";
import { resolveCivicContext } from "./civic.js";
import { corroborate } from "./corroborate.js";
import { fetchDataSF, fetchDistrictLeaderboard } from "./datasf.js";
import { sanitizeError } from "./errors.js";
import { mapFixes } from "./fixes.js";
import { geocode } from "./geocode.js";
import { fallbackLastMile, generateLastMile } from "./lastmile.js";
import { fetchLegislativeTrail } from "./legislative.js";
import { fetchOsm } from "./osm.js";
import { fetchSatellite, fetchStreetView } from "./streetview.js";
import { runBlindVision } from "./vision.js";

// An earlier prototype already used 3 for unchecked model-authored letters.
const SCHEMA_VERSION = 4;

function shortLabel(query) {
  return String(query)
    .replace(/\s*,?\s*san francisco.*$/i, "")
    .replace(/\s*&\s*/g, " & ")
    .trim();
}

function summarize(crashes, reports311, findings) {
  return {
    crashCount: crashes.length,
    fatalCount: crashes.filter((item) => /fatal/i.test(item.collision_severity || "")).length,
    pedestrianCrashCount: crashes.filter((item) => /pedestrian/i.test(item.type_of_collision || "")).length,
    severeCount: crashes.filter((item) => /severe/i.test(item.collision_severity || "")).length,
    reportCount: reports311.length,
    confirmedCount: findings.filter((item) => item.status === "CONFIRMED").length,
    candidateCount: findings.filter((item) => item.status === "CANDIDATE").length,
  };
}

// Replay the recorded inputs with the current rules. The archived totals, links
// and example testimony predate these checks and are not inputs to the UI.
export function replaySample(sample) {
  const { crashes, reports311, vision } = sample;
  const { findings, reported } = corroborate(vision.observations, crashes, reports311);
  const data = {
    ...sample,
    meta: { ...sample.meta, demo: true, cached: true },
    availability: { crashes: true, reports311: true, vision: true },
    findings,
    reported,
    fixes: mapFixes(findings),
    summary: summarize(crashes, reports311, findings),
  };
  return { ...data, advocacy: fallbackLastMile(data) };
}

export async function analyzeIntersection(query, options = {}) {
  const { signal } = options;
  throwIfAborted(signal);
  const fetchImpl = withAbortSignal(options.fetchImpl, signal);
  const cached = !options.refresh && await readCache(query, options.cacheDirectory);
  throwIfAborted(signal);
  const telemetry = [];
  const emit = (event) => {
    if (signal?.aborted) return;
    const enriched = { ...event, at: new Date().toISOString() };
    telemetry.push(enriched);
    options.onProgress?.(enriched);
  };
  if (cached?.meta?.schemaVersion === SCHEMA_VERSION &&
      cached.meta.demo === false && cached.location?.query === String(query).trim()) {
    emit({ stage: "ACT", progress: 4, status: "complete", message: "Loaded a complete cached intersection brief." });
    return { ...cached, meta: { ...cached.meta, cached: true, telemetry } };
  }

  const startedAt = Date.now();
  emit({ stage: "LOOK", progress: 0, status: "active", message: "Resolving the intersection." });
  const location = await geocode(query, fetchImpl);
  throwIfAborted(signal);
  location.shortLabel = shortLabel(query);
  emit({ stage: "LOOK", progress: 0, status: "active", message: `Geocoded ${location.shortLabel}.` });

  const googleMapsKey = options.googleMapsKey || process.env.GOOGLE_MAPS_KEY;
  const [streetResult, satelliteResult, dataResult, osmResult, civicResult, legislativeResult] = await Promise.allSettled([
    fetchStreetView(location, options.googleMapsKey || process.env.GOOGLE_MAPS_KEY, fetchImpl),
    fetchSatellite(location, googleMapsKey, fetchImpl),
    fetchDataSF(location, fetchImpl),
    fetchOsm(location, fetchImpl),
    resolveCivicContext(location, fetchImpl),
    fetchLegislativeTrail(location, fetchImpl),
  ]);
  throwIfAborted(signal);

  const streetview = streetResult.status === "fulfilled"
    ? streetResult.value.map((view) => view.available ? view : { ...view, reason: sanitizeError(view.reason) })
    : [];
  const satellite = satelliteResult.status === "fulfilled"
    ? satelliteResult.value.available
      ? satelliteResult.value
      : { ...satelliteResult.value, reason: sanitizeError(satelliteResult.value.reason) }
    : { available: false, reason: sanitizeError(satelliteResult.reason) };
  const data = dataResult.status === "fulfilled"
    ? dataResult.value
    : {
      crashes: [], reports311: [], availability: { crashes: false, reports311: false },
      warnings: [sanitizeError(dataResult.reason)],
    };
  const geometry = osmResult.status === "fulfilled"
    ? osmResult.value
    : { elements: [], warning: sanitizeError(osmResult.reason) };
  const civic = civicResult.status === "fulfilled" ? civicResult.value : null;
  const legislative = legislativeResult.status === "fulfilled"
    ? legislativeResult.value
    : { records: [], warnings: [sanitizeError(legislativeResult.reason)] };

  const leaderboardPromise = civic
    ? fetchDistrictLeaderboard(civic.district, fetchImpl)
    : Promise.resolve(null);

  const availableViews = streetview.filter((item) => item.available).length;
  emit({
    stage: "LOOK",
    progress: 0,
    status: "active",
    message: `Loaded ${availableViews} street view${availableViews === 1 ? "" : "s"}${satellite.available ? " plus satellite context" : ""}.`,
  });

  let vision;
  try {
    vision = await runBlindVision(streetview, {
      apiKey: options.openaiApiKey,
      model: options.model,
      client: options.openaiClient,
      satellite,
      signal,
    });
  } catch (error) {
    throwIfAborted(signal);
    vision = {
      observations: [],
      overall_impression: "The blind visual survey failed, so no visual claims are shown.",
      skipped: true,
      reason: new Error("OpenAI visual analysis failed", { cause: error }),
    };
  }
  if (vision.skipped) vision = { ...vision, reason: sanitizeError(vision.reason) };
  emit({
    stage: "LOOK",
    progress: 1,
    status: "complete",
    message: vision.skipped
      ? `Blind survey unavailable: ${vision.reason}`
      : `Blind survey returned ${vision.observations.length} visual finding${vision.observations.length === 1 ? "" : "s"}.`,
  });

  const { findings, reported } = corroborate(vision.observations, data.crashes, data.reports311);
  const leaderboardResult = await Promise.allSettled([leaderboardPromise]);
  throwIfAborted(signal);
  const leaderboard = leaderboardResult[0].status === "fulfilled" ? leaderboardResult[0].value : null;
  emit({
    stage: "CHECK",
    progress: 2,
    status: "complete",
    message: [
      data.availability.crashes ? `${data.crashes.length} crash records` : "Crash records unavailable",
      data.availability.reports311 ? `${data.reports311.length} relevant 311 reports` : "311 unavailable",
      `${legislative.records?.length || 0} legislative matches`,
    ].join(" · "),
  });

  const fixes = mapFixes(findings);
  const summary = summarize(data.crashes, data.reports311, findings);
  const availability = { ...data.availability, vision: !vision.skipped };
  emit({
    stage: "FIX",
    progress: 3,
    status: "complete",
    message: `Mapped ${fixes.length} intervention${fixes.length === 1 ? "" : "s"} to planning costs and grant programs.`,
  });
  const advocacy = await generateLastMile(
    {
      location,
      civic,
      findings,
      crashes: data.crashes,
      reports311: data.reports311,
      availability,
      fixes,
      summary,
      legislative: legislative.records?.slice(0, 3) || [],
    },
    { apiKey: options.openaiApiKey, model: options.model, client: options.openaiClient, signal },
  );
  throwIfAborted(signal);
  emit({
    stage: "ACT",
    progress: 4,
    status: "complete",
    message: civic?.supervisor
      ? `Prepared an addressed action letter for Supervisor ${civic.supervisor}.`
      : "Prepared a resident action letter.",
  });

  const warnings = [
    advocacy.warning,
    ...(data.warnings || []).map(sanitizeError),
    ...(legislative.warnings || []).map(sanitizeError),
    streetResult.status === "rejected" ? sanitizeError(streetResult.reason) : null,
    satelliteResult.status === "rejected" ? sanitizeError(satelliteResult.reason) : null,
    osmResult.status === "rejected" ? sanitizeError(osmResult.reason) : null,
    civicResult.status === "rejected" ? sanitizeError(civicResult.reason) : null,
    leaderboardResult[0].status === "rejected" ? sanitizeError(leaderboardResult[0].reason) : null,
    vision.skipped ? sanitizeError(vision.reason) : null,
  ].filter(Boolean);

  const payload = {
    location,
    civic,
    streetview,
    satellite,
    vision,
    crashes: data.crashes,
    reports311: data.reports311,
    geometry,
    findings,
    reported,
    fixes,
    summary,
    availability,
    legislative,
    leaderboard,
    advocacy,
    warnings,
    meta: {
      demo: false,
      cached: false,
      model: options.model || process.env.OPENAI_MODEL || "gpt-5.6",
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      schemaVersion: SCHEMA_VERSION,
      telemetry,
      firewall: "Vision received street-level and satellite imagery only; crash, 311, legislative, district, and OSM data were introduced afterward.",
    },
  };

  throwIfAborted(signal);
  await writeCache(query, payload, options.cacheDirectory);
  return payload;
}
