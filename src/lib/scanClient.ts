import type { AnalysisRequest, ProgressEvent, ProgressStepId } from "./types";
type Progress = Partial<Record<ProgressStepId, ProgressEvent>>;
export async function loadJob(id?: string, signal?: AbortSignal) {
  const response = await fetch("/api/analyze" + (id ? "?id=" + encodeURIComponent(id) : ""), {
    signal,
    cache: "no-store",
  });
  const body = await response.json();
  if (!response.ok) throw Error(body.error || "Unable to check scan progress.");
  return body.job as { id: string; progress: Progress; state: string } | null;
}
export async function runScan(
  input: AnalysisRequest | string,
  onProgress?: (p: Progress) => void,
  signal?: AbortSignal,
) {
  let id: string;
  if (typeof input === "string") id = input;
  else {
    const res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "respond-async" },
      body: JSON.stringify(input),
      signal,
    });
    const data = await res.json();
    if (!res.ok || !data.id) throw Error(data.error || "Could not start the scan.");
    id = data.id;
  }
  for (let i = 0; i < 300; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const job = await loadJob(id, signal);
    if (!job) throw Error("Scan unavailable. Refresh your workspace.");
    onProgress?.(job.progress);
    if (job.state === "failed") throw Error(job.progress.error?.message || "Analysis failed.");
    if (job.progress.complete?.reportId) return job.progress.complete.reportId;
  }
  throw Error("This scan is still running. Return to the workspace to check progress.");
}
