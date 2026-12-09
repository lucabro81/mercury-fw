/**
 * Asking the npm registry for a package's package.json at a tag (`latest`) or
 * a version: what `mfw create` reads a package's version and declarations
 * from, and what tells a stale CLI there's a newer one.
 */

/** The registry answered and doesn't have the package (as opposed to not answering). */
export class NotOnRegistryError extends Error {}

/** `name`'s package.json at `tag` on `opts.registry`. Rejects naming the
 * package the registry doesn't have, or saying the registry can't be reached
 * (also when it hasn't answered within `timeoutMs`, if given). */
export async function registryPackageJson(
  name: string,
  tag: string,
  opts: { registry: string; fetchFn?: typeof fetch; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const registry = opts.registry.replace(/\/+$/, "");
  const fetchFn = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    const signal = opts.timeoutMs === undefined ? undefined : AbortSignal.timeout(opts.timeoutMs);
    res = await fetchFn(`${registry}/${name.replace("/", "%2F")}/${tag}`, { signal });
  } catch {
    throw new Error(`Can't reach ${registry} to look up ${name}`);
  }
  if (!res.ok) {
    throw new NotOnRegistryError(`${name} is not on ${registry}`);
  }
  const body = (await res.json().catch(() => undefined)) as unknown;
  if (typeof body !== "object" || body === null || typeof (body as { version?: unknown }).version !== "string") {
    throw new Error(`${registry} gave no version for ${name}`);
  }
  return body as Record<string, unknown>;
}
