export function pageWatchStart(release: number) {
  return release - 10_000;
}
export function watchPhase(now: number, release: number, end: number) {
  if (now < pageWatchStart(release) || now >= end) return "idle";
  return now < release ? "local" : "refresh";
}
