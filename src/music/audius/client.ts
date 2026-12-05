/**
 * Audius API client — uses public discovery nodes, no API key required.
 * Discovery node list fetched dynamically from https://api.audius.co
 */

const AUDIUS_REGISTRY = "https://api.audius.co";
const FALLBACK_AUDIUS_NODE = "https://discoveryprovider.audius.co";
const APP_NAME = "Cloudio"; // app name for Audius API identification
const NODE_CACHE_TTL_MS = 60 * 60 * 1000;
const AUDIUS_FETCH_TIMEOUT_MS = 10000;

const FORBIDDEN_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home",
  ".lan",
  ".arpa",
  ".localdomain",
];

let cachedNode: string | null = null;
let nodeExpiry = 0;
const trustedAudiusOrigins = new Set<string>([FALLBACK_AUDIUS_NODE]);

export function validateAudiusNodeUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 256) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;
  if ((parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search || parsed.hash) {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || !hostname.includes(".")) return null;
  // Reject IPv4, integer/hex IP encodings, and IPv6 literals
  if (
    hostname.includes(":") ||
    hostname.startsWith("[") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) ||
    /^(?:0x[0-9a-f]+|\d+)$/i.test(hostname)
  ) {
    return null;
  }
  if (
    hostname === "localhost" ||
    hostname === "metadata.google.internal" ||
    FORBIDDEN_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    return null;
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(hostname)) {
    return null;
  }

  return parsed.origin;
}

async function refreshDiscoveryNodes(): Promise<string[]> {
  try {
    const res = await fetch(AUDIUS_REGISTRY, {
      cache: "no-store",
      signal: AbortSignal.timeout(AUDIUS_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Audius registry HTTP ${res.status}`);
    const data = await res.json();
    const rawNodes: unknown[] = Array.isArray(data?.data) ? data.data : [];
    const validNodes = Array.from(
      new Set(
        rawNodes
          .map((item) => validateAudiusNodeUrl(item))
          .filter((origin): origin is string => origin !== null)
      )
    );
    if (validNodes.length === 0) throw new Error("No valid Audius nodes available");

    trustedAudiusOrigins.clear();
    trustedAudiusOrigins.add(FALLBACK_AUDIUS_NODE);
    for (const origin of validNodes) {
      trustedAudiusOrigins.add(origin);
    }

    cachedNode = validNodes[Math.floor(Math.random() * validNodes.length)];
    nodeExpiry = Date.now() + NODE_CACHE_TTL_MS;
    return validNodes;
  } catch {
    cachedNode = FALLBACK_AUDIUS_NODE;
    nodeExpiry = Date.now() + 5 * 60 * 1000;
    return [FALLBACK_AUDIUS_NODE];
  }
}

export async function getDiscoveryNode(): Promise<string> {
  if (cachedNode && Date.now() < nodeExpiry) return cachedNode;
  await refreshDiscoveryNodes();
  return cachedNode || FALLBACK_AUDIUS_NODE;
}

export async function isTrustedAudiusOrigin(origin: string): Promise<boolean> {
  const normalized = validateAudiusNodeUrl(origin);
  if (!normalized) return false;
  if (trustedAudiusOrigins.has(normalized)) return true;
  if (Date.now() >= nodeExpiry) {
    await refreshDiscoveryNodes();
    return trustedAudiusOrigins.has(normalized);
  }
  return false;
}

export async function audiusFetch<T>(
  path: string,
  params?: Record<string, string>
): Promise<T> {
  const node = await getDiscoveryNode();
  const url = new URL(path, node);
  if (url.origin !== node) {
    throw new Error("Invalid Audius API path");
  }
  url.searchParams.set("app_name", APP_NAME);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(AUDIUS_FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Audius API error: ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  return json.data as T;
}
