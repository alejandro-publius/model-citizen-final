import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { requestBrief } from "./analysis.js";
import { draftEmail, estimateLabel, prepareReview } from "./evidence.js";
import { exportPostcard } from "./postcard.js";

const Diorama = lazy(() => import("./three/Diorama.jsx"));

// A failed renderer or bundle download must leave the brief and editor usable.
class SceneBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onStatus("unavailable");
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const STAGES = [
  ["01", "LOOK", "Image-only visual survey"],
  ["02", "CHECK", "Independent crash + 311 evidence"],
  ["03", "FIX", "Planning ideas and estimates"],
  ["04", "ACT", "Resident draft for review"],
];

function Icon({ name }) {
  const paths = {
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    spark: <><path d="m12 2 1.5 5.3L19 9l-5.5 1.7L12 16l-1.5-5.3L5 9l5.5-1.7L12 2Z"/><path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z"/></>,
    layers: <><path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></>,
    arrow: <><path d="M5 12h14"/><path d="m14 7 5 5-5 5"/></>,
    copy: <><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
    download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
    external: <><path d="M14 3h7v7"/><path d="m10 14 11-11"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></>,
  };
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function formatDate(value) {
  if (!value) return "Date unavailable";
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function StreetReference({ items = [], satellite }) {
  const [mode, setMode] = useState(items.some((item) => item.available && item.image) ? "street" : "satellite");
  const available = items.find((item) => item.available && item.image);
  const overhead = satellite?.available && satellite.image ? satellite : null;
  const selected = mode === "satellite" ? overhead : available;
  if (selected) {
    return (
      <div className="street-reference image-ready" style={{ backgroundImage: `url(${selected.image})` }}>
        <div className="reference-label"><span className="live-dot" /> {mode === "satellite" ? "SATELLITE · NORTH-UP" : `STREET VIEW · ${available.heading}°`}</div>
        {available && overhead && <div className="reference-switch"><button className={mode === "street" ? "selected" : ""} onClick={() => setMode("street")}>STREET</button><button className={mode === "satellite" ? "selected" : ""} onClick={() => setMode("satellite")}>OVERHEAD</button></div>}
        <div className="reference-credit">{mode === "satellite" ? overhead.source : available.copyright || "Street View reference"}</div>
      </div>
    );
  }
  return (
    <div className="street-reference placeholder">
      <div className="reference-label"><span className="sample-dot" /> STREET-LEVEL REFERENCE</div>
      <div className="placeholder-sky" />
      <div className="placeholder-building left" />
      <div className="placeholder-building right" />
      <div className="placeholder-road"><i /><i /><i /><i /></div>
      <div className="placeholder-copy">
        <span>Illustrative street scene</span>
        <small>Reference imagery unavailable</small>
      </div>
    </div>
  );
}

function FindingCard({ finding, fix }) {
  return (
    <article className="finding-card">
      <div className="finding-topline">
        <span className={`status-pill ${finding.status.toLowerCase()}`}><i />{finding.status === "CONFIRMED" ? "TOPIC MATCH" : "IMAGE ONLY"}</span>
        <span className="zone-tag">{finding.zone}</span>
      </div>
      <h3>{finding.hazard}</h3>
      <p>{finding.detail}</p>
      <div className="confidence-line">
        <span>Model self-rating</span>
        <div className="meter"><i style={{ width: `${Math.round((finding.confidence || 0) * 100)}%` }} /></div>
        <strong>{Math.round((finding.confidence || 0) * 100)}%</strong>
      </div>
      {fix && (
        <div className="fix-mini">
          <div>
            <small>PROPOSED FIX</small>
            <strong>{fix.title}</strong>
          </div>
          <div className="fix-price">{estimateLabel(fix)}</div>
        </div>
      )}
    </article>
  );
}

function ReportedCard({ item }) {
  return (
    <article className="finding-card reported-card">
      <div className="finding-topline">
        <span className="status-pill reported"><i />REPORTED</span>
        <span className="zone-tag">record-only signal</span>
      </div>
      <h3>{item.source}</h3>
      <p>{item.detail}</p>
      <div className="reported-date">Official record · {formatDate(item.date)}</div>
    </article>
  );
}

export default function App() {
  const dioramaRef = useRef(null);
  const [data, setData] = useState(null);
  const [query, setQuery] = useState("16th St & Mission St");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sceneStatus, setSceneStatus] = useState("loading");
  const [remodeled, setRemodeled] = useState(false);
  const [panel, setPanel] = useState("findings");
  const [draft, setDraft] = useState({ letter: "", post: "" });
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState("");
  const [telemetry, setTelemetry] = useState([]);
  const [exportStatus, setExportStatus] = useState("");

  function showBrief(payload) {
    setData(prepareReview(payload));
    setQuery(payload.location.query);
    setDraft({ letter: payload.advocacy?.letter || "", post: payload.advocacy?.post || "" });
    setPanel("findings");
    setCopied("");
    setProgress(4);
    setTelemetry(payload.meta?.telemetry || []);
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/demo", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load the historical sample.");
        return response.json();
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        if (payload?.meta?.demo !== true || !payload.location?.query) {
          throw new Error("Could not identify the historical sample.");
        }
        showBrief(payload);
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(loadError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const runAnalysis = async (event, overrideQuery) => {
    event.preventDefault();
    const targetQuery = String(overrideQuery || query).trim();
    if (loading || !targetQuery) return;
    setQuery(targetQuery);
    setLoading(true);
    setError("");
    setNotice("");
    setProgress(0);
    setTelemetry([]);
    setSceneStatus("loading");
    setExportStatus("");
    setRemodeled(false);
    try {
      const payload = await requestBrief(targetQuery, {
        onEvent(type, update) {
          if (type === "stage") setProgress(update.progress || 0);
          const entry = type === "warning"
            ? { stage: "NOTICE", status: "warning", message: update.message, at: new Date().toISOString() }
            : update;
          setTelemetry((events) => [...events, entry].slice(-8));
        },
      });
      if (payload.meta.demo) {
        if (data && !data.meta.demo) throw new Error("Only a historical sample was returned.");
        setNotice(`Demo mode only shows the historical sample for ${payload.location.query}. No live analysis ran.`);
        if (data?.location.query === payload.location.query) {
          // Repeating a fixed demo must not erase a resident's edits.
          setQuery(data.location.query);
          setTelemetry(data.meta.telemetry || []);
          setProgress(4);
          return;
        }
      }
      showBrief(payload);
    } catch (analysisError) {
      setTelemetry(data?.meta.telemetry || []);
      setProgress(data ? 4 : 0);
      const previous = data ? ` Showing the previous brief for ${locationTitle}.` : "";
      setError(`${analysisError.message}${previous}`);
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (value, key) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
    } catch {
      setCopied(`failed-${key}`);
    }
    window.setTimeout(() => setCopied(""), 1400);
  };

  const fixesByFinding = useMemo(
    () => new Map((data?.fixes || []).map((fix) => [fix.findingId, fix])),
    [data],
  );
  const latestCrash = data?.crashes?.[0];
  const hasCrashes = Boolean(data?.crashes);
  const hasReports = Boolean(data?.reports311);
  const hasVision = Boolean(data?.findings);
  const mapped = data?.geometry?.elements?.length || 0;
  const sceneReady = mapped > 0 && sceneStatus === "ready";
  const noPreview = !mapped || sceneStatus === "unavailable";
  const mode = data?.meta.demo ? "HISTORICAL SAMPLE" : data?.meta.cached ? "CACHED ANALYSIS" : "LIVE ANALYSIS";
  const locationTitle = data?.location?.shortLabel || data?.location?.query || "16th St & Mission St";
  const mailto = draftEmail(data, locationTitle, draft.letter);

  const downloadPostcard = async () => {
    setExportStatus("Preparing…");
    try {
      const pair = dioramaRef.current?.capturePair();
      if (!pair) throw new Error("The 3D scene is still preparing.");
      await exportPostcard({ pair, data, title: locationTitle });
      setExportStatus("Downloaded");
      window.setTimeout(() => setExportStatus(""), 2200);
    } catch (downloadError) {
      setExportStatus(downloadError.message);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Model Citizen home">
          <span className="brand-mark"><i /><i /><i /><i /></span>
          <span>MODEL <b>CITIZEN</b></span>
        </a>
        <nav>
          <a href="#method">How it works</a>
          <a href="#evidence">Evidence</a>
          <span className="track-chip">OPENAI BUILD WEEK · APPS FOR YOUR LIFE</span>
        </nav>
      </header>

      <main id="top">
        <section className="hero">
          <div className="eyebrow"><span>INDEPENDENT VISION</span><i /> <span>PUBLIC DATA</span><i /> <span>PLANNING IDEAS</span></div>
          <h1>See the street.<br /><em>Fund the fix.</em></h1>
          <p className="hero-copy">Explore public records for a San Francisco intersection, compare possible changes in 3D and draft a request for review.</p>
          <form className="search-form" onSubmit={runAnalysis}>
            <Icon name="search" />
            <input disabled={loading} value={query} onChange={(event) => setQuery(event.target.value)} aria-label="San Francisco intersection" placeholder="Try 16th St & Mission St" />
            <button type="submit" disabled={loading}>{loading ? "Analyzing…" : "Analyze corner"}<Icon name="arrow" /></button>
          </form>
          <div className="search-note"><Icon name="shield" /> Live image review receives images only. The sample uses illustrative findings.</div>
        </section>

        {!loading && data?.leaderboard?.intersections?.length > 0 && (
          <section className="leaderboard-card" aria-labelledby="leaderboard-title">
            <div className="leaderboard-heading">
              <div><span>DISCOVER THE NEED</span><h2 id="leaderboard-title">Highest-priority corners in District {data.leaderboard.district}</h2></div>
              <p>{data.leaderboard.recordsAnalyzed} returned injury-crash records since 2021 · severity-weighted and street-pair deduplicated</p>
            </div>
            <div className="leaderboard-list">
              {data.leaderboard.intersections.slice(0, 10).map((item) => {
                const current = item.key === "16TH ST & MISSION ST" && /16th/i.test(locationTitle) && /mission/i.test(locationTitle);
                const disabled = data.meta?.demo && !current;
                return (
                  <button key={item.key} disabled={disabled || loading} onClick={(event) => runAnalysis(event, item.label)} title={disabled ? "Live keyed mode analyzes this corner; judge mode remains fixed to 16th & Mission." : `Analyze ${item.label}`}>
                    <b>{String(item.rank).padStart(2, "0")}</b>
                    <span><strong>{item.label}</strong><small>{item.crashCount} crashes · {item.fatalCount} fatal · {item.pedestrianCount} pedestrian</small></span>
                    <em>{item.score}</em>
                  </button>
                );
              })}
            </div>
            <div className="leaderboard-method"><span>SCORE</span>{data.leaderboard.methodology}</div>
          </section>
        )}

        <section className="stage-rail" id="method" aria-label="Analysis pipeline">
          {STAGES.map(([number, verb, detail], index) => (
            <div className={`stage ${progress > index ? "complete" : ""} ${loading && progress === index ? "active" : ""}`} key={number}>
              <span className="stage-number">{progress > index ? "✓" : number}</span>
              <div><strong>{verb}</strong><small>{detail}</small></div>
            </div>
          ))}
        </section>

        {telemetry.length > 0 && (
          <section className="telemetry-feed" aria-live="polite">
            <div><span className="pulse-dot" /><strong>PIPELINE UPDATES</strong><small>{loading ? "Analysis in progress" : mode}</small></div>
            <ol>
              {telemetry.slice(-4).map((item, index) => (
                <li className={item.status === "warning" ? "warning" : ""} key={`${item.at}-${index}`}><b>{item.stage}</b><span>{item.message}</span><time>{item.at ? new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""}</time></li>
              ))}
            </ol>
          </section>
        )}

        {error && <div className="error-banner" role="alert">{error}</div>}
        {notice && <div className="notice-banner" role="status">{notice}</div>}

        {!loading && data && (
          <>
            <section className="location-heading">
              <div>
                <span className="section-kicker">INTERSECTION BRIEF · {mode}</span>
                <h2>{locationTitle}</h2>
                <p>Supervisor District {data.civic?.district || "—"} · San Francisco, California</p>
              </div>
              <div className="data-freshness">
                <div>
                  <strong>{hasCrashes && hasReports ? "CRASH + 311 RECORDS CHECKED" : "INCOMPLETE PUBLIC RECORDS"}</strong>
                  <small>Brief generated {formatDate(data.meta?.generatedAt)}</small>
                </div>
              </div>
            </section>

            <section className="metric-grid" id="evidence">
              <article className="metric danger">
                <small>FATAL CRASH RECORDS</small><strong>{data.summary.fatalCount ?? "—"}</strong>
                <span>{!hasCrashes ? "Crash records unavailable" : data.summary.fatalCount === null ? "Incomplete severity data" : "within 100 m in returned records"}</span>
              </article>
              <article className="metric">
                <small>INJURY CRASH RECORDS</small><strong>{data.summary.crashCount ?? "—"}</strong>
                <span>{!hasCrashes ? "Crash records unavailable" : data.summary.pedestrianCrashCount === null ? "Incomplete collision types" : `${data.summary.pedestrianCrashCount} involving pedestrians`}</span>
              </article>
              <article className="metric">
                <small>VISUAL FINDINGS</small><strong>{data.findings?.length ?? "—"}</strong>
                <span>{!hasVision ? "Image review unavailable" : data.summary.confirmedCount === null ? "Topic matches unavailable" : `${data.summary.confirmedCount} with a topic match`}</span>
              </article>
              <article className="metric accent">
                <small>PLANNING IDEAS</small><strong>{data.fixes?.length ?? "—"}</strong>
                <span>{data.fixes ? "subject to field review" : "Ideas unavailable"}</span>
              </article>
            </section>

            <section className="workspace-card">
              <div className="workspace-toolbar">
                <div className="view-title"><Icon name="layers" /><div><strong>THE CORNER, REBUILT</strong><small>{sceneReady ? "Drag to orbit · scroll to zoom" : "Interactive 3D preview"}</small></div></div>
                <div className="workspace-actions">
                  <button className="postcard-button" disabled={!sceneReady || exportStatus === "Preparing…"} onClick={downloadPostcard}><Icon name="download" />{exportStatus || "EXPORT POSTCARD"}</button>
                  <div className="remodel-control" role="group" aria-label="Street design view">
                    <button disabled={!sceneReady} aria-pressed={!remodeled} className={!remodeled ? "selected" : ""} onClick={() => setRemodeled(false)}>BASE MODEL</button>
                    <button disabled={!sceneReady || !data.fixes?.length} aria-pressed={remodeled} className={remodeled ? "selected proposed" : ""} onClick={() => setRemodeled(true)}><Icon name="spark" />PROPOSED</button>
                  </div>
                </div>
              </div>
              <div className={`split-view ${noPreview ? "no-preview" : ""}`}>
                <div className="reference-column">
                  <StreetReference items={data.streetview} satellite={data.satellite} />
                  <div className="source-caption"><span>A</span><div><strong>STREET-LEVEL VIEW</strong><small>Visual input is isolated from city records</small></div></div>
                </div>
                <div className="diorama-column">
                  {noPreview ? (
                    <div className="scene-message" role="status">
                      <strong>3D preview unavailable</strong>
                      <p>{!mapped && "Map geometry unavailable. "}You can still review the evidence and edit your drafts below.</p>
                    </div>
                  ) : (
                    <SceneBoundary onStatus={setSceneStatus}>
                      <Suspense fallback={<div className="scene-message" role="status">Loading 3D preview…</div>}>
                        <Diorama ref={dioramaRef} data={data} remodeled={remodeled} onStatus={setSceneStatus} />
                      </Suspense>
                    </SceneBoundary>
                  )}
                  {sceneReady && (
                    <>
                      <div className={`scene-state ${remodeled ? "proposed" : ""}`}><i />{remodeled ? "PROPOSED MODEL" : "BASE MODEL"}</div>
                      <div className="orbit-hint">↔ DRAG TO EXPLORE</div>
                      <div className="source-caption dark"><span>B</span><div><strong>ILLUSTRATIVE MODEL</strong><small>{mapped} mapped street elements</small></div></div>
                    </>
                  )}
                </div>
              </div>
              {sceneReady && remodeled && (
                <div className="fix-reveal-labels" aria-live="polite">
                  {data.fixes.map((fix, index) => (
                    <div className="fix-reveal-label" style={{ animationDelay: `${index * 350}ms` }} key={fix.id}>
                      <b>+</b><span>{fix.title}</span><small>{estimateLabel(fix)}</small>
                    </div>
                  ))}
                </div>
              )}
              {sceneReady && (
                <div className="legend-bar">
                  <div><span className="legend-ring red" /> Topic match</div>
                  <div><span className="legend-ring amber" /> Image only</div>
                  {!!data.fixes?.length && <div><span className="legend-block green" /> Proposed intervention</div>}
                  <p>{remodeled ? "Check site conditions, costs and funding eligibility." : "Rings show approximate zones. A topic match cannot establish cause."}</p>
                </div>
              )}
            </section>

            <section className="detail-grid">
              <div className="findings-panel">
                <div className="panel-tabs">
                  <button className={panel === "findings" ? "active" : ""} onClick={() => setPanel("findings")}>FINDINGS <span>{data.findings?.length || 0}</span></button>
                  <button className={panel === "letter" ? "active" : ""} onClick={() => setPanel("letter")}>TAKE ACTION</button>
                </div>
                {panel === "findings" ? (
                  <div className="finding-list">
                    {(data.findings || []).map((finding) => <FindingCard key={finding.id} finding={finding} fix={fixesByFinding.get(finding.id)} />)}
                    {(data.reported || []).slice(0, 4).map((item) => <ReportedCard key={item.id} item={item} />)}
                    {!data.findings?.length && <div className="empty-state">{hasVision ? "The image review returned no visual findings." : "Image review unavailable."}</div>}
                  </div>
                ) : (
                  <div className="letter-card">
                    <div className="letter-heading">
                      <div><span>{data.meta?.demo ? "SAMPLE DRAFT" : "REVIEW DRAFT"} · DISTRICT {data.civic?.district || "—"}</span>
                        <h3>Letter to {data.civic?.supervisor ? `Supervisor ${data.civic.supervisor.split(" ").at(-1)}` : "your Supervisor"}</h3>
                      </div>
                      <button disabled={!draft.letter.trim()} onClick={() => copyText(draft.letter, "letter")}><Icon name="copy" />{copied === "letter" ? "Copied" : "Copy"}</button>
                    </div>
                    <p className="draft-note">
                      {data.meta?.demo ? "This example uses illustrative claims. The email preview leaves the recipient blank. " : ""}
                      Check the facts and recipient, add your own experience and sign in your own words.
                      Edits stay in this tab until you load another result. Only your email app can send the letter.
                    </p>
                    {copied.startsWith("failed-") && <p role="alert">Clipboard unavailable. Select and copy the draft directly.</p>}
                    <textarea aria-label="Letter draft" rows={16} value={draft.letter}
                      onChange={(event) => setDraft({ ...draft, letter: event.target.value })} />
                    {mailto && (
                      <a className="email-letter-button" href={mailto}>
                        <Icon name="mail" />
                        {data.meta.demo ? "Preview sample in email" : `Open draft in email to ${data.civic.supervisor}`}
                      </a>
                    )}
                    <div className="social-post">
                      <div><span>NEIGHBOR POST · {draft.post.length}/280</span>
                        <button disabled={!draft.post.trim()} onClick={() => copyText(draft.post, "post")}>{copied === "post" ? "Copied" : "Copy post"}</button>
                      </div>
                      <textarea aria-label="Neighbor post draft" rows={4} maxLength={280} value={draft.post}
                        onChange={(event) => setDraft({ ...draft, post: event.target.value })} />
                    </div>
                  </div>
                )}
              </div>

              <aside className="evidence-panel">
                <div className="aside-heading"><span>REVIEW THE EVIDENCE</span><h3>What supports this request?</h3></div>
                {latestCrash && (
                  <article className="record-card fatal-record">
                    <div className="record-icon">!</div>
                    <div><span>DATASF TRAFFIC CRASH</span><h4>{latestCrash.collision_severity} {latestCrash.type_of_collision}</h4><p>{formatDate(latestCrash.collision_datetime)} · {latestCrash.primary_rd} & {latestCrash.secondary_rd}</p></div>
                  </article>
                )}
                <article className="firewall-card">
                  <Icon name="shield" />
                  <div><span>THE TRUST FIREWALL</span><p>{!hasVision
                    ? "Image review was unavailable. No visual findings were used in the draft."
                    : data.meta?.demo ? "This sample uses illustrative visual findings and recorded public data."
                      : "The image review had no access to city records. A later topic match cannot establish a cause."}</p></div>
                </article>
                {data.civic && (
                  <article className="official-card">
                    <span>DISTRICT OFFICE ON FILE</span>
                    <h4>Supervisor {data.civic.supervisor}</h4>
                    <p>District {data.civic.district} · {data.civic.phone}</p>
                    <small>District record as of {formatDate(data.civic.dataAsOf)}</small>
                    <div><a href={data.civic.rosterUrl} target="_blank" rel="noreferrer">Official roster <Icon name="external" /></a></div>
                  </article>
                )}
                <div className="source-list">
                  <div><span className="source-logo ds">SF</span><div><strong>DataSF</strong><small>
                    {hasCrashes ? `${data.crashes.length} crash records` : "Crash records unavailable"} · {hasReports ? `${data.reports311.length} relevant 311 reports` : "311 unavailable"}
                  </small></div><b>{data.meta?.demo ? "SAMPLE" : data.meta?.cached ? "CACHED" : "SF"}</b></div>
                  <div><span className="source-logo osm">◇</span><div><strong>OpenStreetMap</strong><small>{mapped ? "Roads, buildings, signals, crossings" : "Map geometry unavailable"}</small></div><b>ODbL</b></div>
                  <div><span className="source-logo ai">✦</span><div><strong>Draft source</strong><small>{data.meta?.demo ? "Historical sample" : data.advocacy?.generatedBy === "deterministic fallback" ? "Default selection" : "Model-selected focus"} · editable text</small></div><b>ACT</b></div>
                </div>
                <section className="paper-trail">
                  <div className="paper-trail-heading"><span>LEGISLATIVE PAPER TRAIL</span><b>{data.legislative?.records?.length || 0} MATCHES</b></div>
                  {(data.legislative?.records || []).slice(0, 3).map((record) => (
                    <a href={record.url} target="_blank" rel="noreferrer" key={record.id}>
                      <small>FILE {record.file} · {formatDate(record.actionAt)}</small>
                      <strong>{record.name}</strong>
                      <span>{record.status} · {record.action}</span>
                    </a>
                  ))}
                  {!data.legislative?.records?.length && <p>No exact street-name match was returned. That is not evidence that no action occurred.</p>}
                  <em>{data.legislative?.disclosure}</em>
                </section>
                {data.warnings?.length > 0 && <div className="warning-stack"><span>TRANSPARENCY NOTICES</span>{data.warnings.map((warning, index) => <p key={`${warning}-${index}`}>{warning}</p>)}</div>}
                <button className="action-button" onClick={() => setPanel("letter")}>Review and edit drafts <Icon name="arrow" /></button>
              </aside>
            </section>
          </>
        )}
      </main>

      <footer>
        <div className="brand footer-brand"><span className="brand-mark"><i /><i /><i /><i /></span><span>MODEL <b>CITIZEN</b></span></div>
        <p>Original build for OpenAI Build Week 2026.</p>
        <span>PUBLIC DATA · INDEPENDENT EVIDENCE · MIT LICENSE</span>
      </footer>
    </div>
  );
}
