// Both endpoints may return the disclosed demo. A live response must belong
// to the exact query that opened this request, including its punctuation.
function checkedBrief(payload, query) {
  const location = payload?.location?.query;
  const demo = payload?.meta?.demo;
  if (typeof location !== "string" || !location.trim() ||
      (demo !== true && (demo !== false || location !== query))) {
    throw new Error("The brief could not be matched to this request.");
  }
  return payload;
}

export function requestBrief(query, {
  onEvent,
  open = (url) => new EventSource(url),
  post = fetch,
}) {
  return new Promise((resolve, reject) => {
    const source = open("/api/analyze/stream?query=" + encodeURIComponent(query));
    let started = false;
    let closed = false;
    function close() {
      closed = true;
      source.close();
    }
    for (const type of ["stage", "warning", "result", "analysis-error"]) {
      source.addEventListener(type, (message) => {
        if (closed) return;
        started = true;
        try {
          const event = JSON.parse(message.data);
          if (type === "stage" || type === "warning") {
            onEvent(type, event);
            return;
          }
          close();
          if (type === "result") resolve(checkedBrief(event, query));
          else reject(new Error(event.message || "Analysis failed."));
        } catch (error) {
          if (!closed) close();
          reject(error instanceof SyntaxError ? new Error("The analysis stream returned unreadable data.") : error);
        }
      });
    }

    source.onerror = async () => {
      if (closed) return;
      close();
      // Retrying after progress could run the same analysis and model calls twice.
      if (started) {
        reject(new Error("The analysis stream ended before the result arrived."));
        return;
      }
      try {
        const response = await post("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Analysis failed.");
        resolve(checkedBrief(result, query));
      } catch (error) {
        reject(error);
      }
    };
  });
}
