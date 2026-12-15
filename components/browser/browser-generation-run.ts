type BrowserRequest = { query: string; append: boolean };
type BrowserRun = BrowserRequest & ({
  state: "pending";
} | {
  state: "ready";
  notice: string;
} | {
  state: "failed";
  error: unknown;
});

/** A foreground view may detach without owning the request or consuming its outcome. */
export function createBrowserGenerationRun() {
  let current: BrowserRun | null = null;
  const listeners = new Set<(run: BrowserRun) => void>();

  function publish(run: BrowserRun) {
    current = run;
    for (const listener of listeners) listener(run);
  }

  return {
    get: () => current,
    subscribe(listener: (run: BrowserRun) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start(request: BrowserRequest, generate: () => Promise<string>) {
      if (current?.state === "pending") return;
      const pending: BrowserRun = { ...request, state: "pending" };
      publish(pending);
      void Promise.resolve().then(generate).then(
        notice => publish({ ...request, state: "ready", notice }),
        error => publish({ ...request, state: "failed", error }),
      );
    },
    acknowledge(run: BrowserRun) {
      if (run.state !== "pending" && current === run) current = null;
    },
  };
}
