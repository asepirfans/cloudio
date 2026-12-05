import { Innertube, UniversalCache } from "youtubei.js";

const YTM_FETCH_TIMEOUT_MS = 10000;

const timedFetch: typeof fetch = (input, init) => {
  const timeoutSignal = AbortSignal.timeout(YTM_FETCH_TIMEOUT_MS);
  const signal = init?.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;
  return fetch(input, { ...init, signal });
};

let ytClient: Innertube | null = null;
let initPromise: Promise<Innertube> | null = null;

export async function getYtClient(): Promise<Innertube> {
  if (ytClient) return ytClient;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const yt = await Innertube.create({
      timezone: "Asia/Jakarta",
      cache: new UniversalCache(false),
      retrieve_player: false,
      fetch: timedFetch,
    });

    ytClient = yt;
    return yt;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}
