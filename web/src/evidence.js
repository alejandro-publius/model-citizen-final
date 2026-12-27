function hasText(value) {
  return typeof value === "string" && value.trim() !== "";
}

function validRows(rows, isValid) {
  if (!Array.isArray(rows)) return false;
  for (const row of rows) {
    if (!row || !isValid(row)) return false;
  }
  return true;
}

function availableRows(data, source, rows, isValid) {
  // The historical demo predates the availability flags. Live failures may
  // carry placeholder arrays and zeroed summaries, so require a successful source.
  const legacySample = data.meta?.demo === true && data.availability === undefined;
  return (legacySample || data.availability?.[source] === true) && validRows(rows, isValid) ? rows : null;
}

function linked(indices, rows) {
  return rows && Array.isArray(indices) && indices.some((i) => Number.isInteger(i) && i >= 0 && i < rows.length);
}

// Keep the dashboard, the scene and the exported card on the same evidence.
// null means unavailable. An empty array means a successful search returned zero.
export function prepareReview(data) {
  const crashes = availableRows(data, "crashes", data.crashes, (row) =>
    hasText(row.collision_severity) || hasText(row.type_of_collision));
  const reports311 = availableRows(data, "reports311", data.reports311, (row) =>
    [row.service_name, row.service_subtype, row.service_details].some(hasText));
  const visual = data.vision?.skipped ? null : availableRows(data, "vision", data.findings, (row) =>
    hasText(row.id) && ["CONFIRMED", "CANDIDATE"].includes(row.status));

  const ids = new Set((visual || []).map((finding) => finding.id));
  const findings = visual && ids.size === visual.length ? visual.map((finding) => {
    const matched = finding.status === "CONFIRMED" && (
      linked(finding.evidence?.crashIndices, crashes) || linked(finding.evidence?.reportIndices, reports311)
    );
    return { ...finding, status: matched ? "CONFIRMED" : "CANDIDATE" };
  }) : null;
  const matchedIds = new Set((findings || []).filter((row) => row.status === "CONFIRMED").map((row) => row.id));

  // The second image depicts the complete list. Omit it if any link is ambiguous.
  const fixes = findings && validRows(data.fixes, (fix) => hasText(fix.title) && ids.has(fix.findingId))
    ? data.fixes.map((fix) => {
      if (!matchedIds.has(fix.findingId)) {
        return { ...fix, status: "CANDIDATE", cost: null, grant: null };
      }
      const price = /^\$(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?[km]?(?:\/block)?$/i;
      const cost = hasText(fix.cost) && price.test(fix.cost) ? fix.cost : null;
      return { ...fix, status: "CONFIRMED", cost, grant: hasText(fix.grant) ? fix.grant : null };
    }) : null;

  const reported = (Array.isArray(data.reported) ? data.reported : []).filter((row) => {
    const source = row?.source === "Traffic crash" ? crashes : row?.source === "311 report" ? reports311 : null;
    return source && Number.isInteger(row.recordIndex) && source[row.recordIndex];
  });
  const fatalCount = crashes?.every((row) => hasText(row.collision_severity))
    ? crashes.filter((row) => /^fatal$/i.test(row.collision_severity.trim())).length : null;
  const pedestrianCrashCount = crashes?.every((row) => hasText(row.type_of_collision))
    ? crashes.filter((row) => /pedestrian/i.test(row.type_of_collision)).length : null;

  return {
    ...data, crashes, reports311, findings, fixes, reported,
    summary: {
      crashCount: crashes?.length ?? null, fatalCount, pedestrianCrashCount,
      confirmedCount: findings && (crashes || reports311) ? matchedIds.size : null,
    },
  };
}

export function estimateLabel(fix) {
  if (fix.status !== "CONFIRMED") return "Image-only lead for field review";
  const cost = fix.cost ? `Estimate ${fix.cost}` : "Estimate unavailable";
  return fix.grant ? `${cost} · Check eligibility for ${fix.grant}` : cost;
}

// Historical sample text describes illustrative observations. Never address it
// to a real official, even when the fixture contains the district's contact.
export function draftEmail(data, title, letter) {
  if (!letter.trim()) return "";
  const sample = data?.meta?.demo === true;
  const recipient = sample ? "" : data?.civic?.email;
  if (!sample && (data?.meta?.demo !== false || !recipient)) return "";
  const subject = `${sample ? "[Historical sample] " : ""}Street safety request: ${title}`;
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(letter)}`;
}
