import ipaddr from "ipaddr.js";
import robotsParser from "robots-parser";

export function address(value: string) {
  const u = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
  if (
    !/^https?:$/.test(u.protocol) ||
    u.port ||
    u.username ||
    u.password ||
    !u.hostname.includes(".") ||
    u.hostname.endsWith(".") ||
    ipaddr.isValid(u.hostname)
  )
    throw Error("Enter a public website address, like example.org.");
  return u;
}
export type Reply = {
  status: number;
  location?: string;
  type: string;
  data: Uint8Array;
};
export function createReader(
  signal: AbortSignal,
  request: (u: URL, signal: AbortSignal) => Promise<Reply>,
) {
  const rules = new Map<string, ReturnType<typeof robotsParser>>();
  const files = new Map<string, string>();
  let next = 0;
  async function get(u: URL, delay = 500) {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, next - Date.now())),
    );
    signal.throwIfAborted();
    next = Date.now() + delay;
    return request(u, signal);
  }
  async function read(u: URL, hops = 0): Promise<Reply & { url: URL }> {
    if (hops > 5) throw Error("Too many redirects.");
    address(u.href);
    const root = new URL("/robots.txt", u);
    if (!rules.has(u.origin)) {
      let robot = await get(root),
        location = root;
      for (
        let i = 0;
        i < 5 && robot.location && robot.status >= 300 && robot.status < 400;
        i++
      ) {
        location = address(new URL(robot.location, location).href);
        robot = await get(location);
      }
      // The Wix static asset origin returns 403 for robots.txt even for
      // public images. Treat only that metadata file as unavailable.
      const assetHost =
        u.hostname === "static.wixstatic.com" && robot.status === 403;
      if (!assetHost && ![200, 404, 410].includes(robot.status))
        throw Error(
          "Could not check website crawl permissions. Try a WordPress export.",
        );
      const raw =
        robot.status === 200 ? new TextDecoder().decode(robot.data) : "";
      if (raw.length > 250000) throw Error("Crawl rules are too large.");
      rules.set(u.origin, robotsParser(root.href, raw));
      files.set(u.origin, raw);
    }
    const rule = rules.get(u.origin)!;
    if (rule.isAllowed(u.href, "SiteMoveKit") === false)
      throw Error("The site asks automated tools to skip this address.");
    const delay = rule.getCrawlDelay("SiteMoveKit") || 0;
    if (delay > 30)
      throw Error("This site requires a longer crawl delay. Try an export.");
    const r = await get(u, Math.max(delay * 1000, 500));
    if (r.status >= 300 && r.status < 400 && r.location)
      return read(new URL(r.location, u), hops + 1);
    return { ...r, url: u };
  }
  return { read, rules, files };
}
