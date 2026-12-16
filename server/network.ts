import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";
import { address, createReader, type Reply } from "../shared/reader.ts";
export { address, type Reply };
export function reader(signal: AbortSignal) {
  return createReader(signal, request);
}
export function publicIP(ip: string) {
  const parsed = ipaddr.parse(ip);
  return parsed.kind() === "ipv4" && parsed.range() === "unicast";
}
export async function request(u: URL, signal?: AbortSignal): Promise<Reply> {
  address(u.href);
  // Pin the checked address to this socket. Keep the hostname for TLS and Host.
  const { address: ip } = await lookup(u.hostname, { family: 4 });
  if (!publicIP(ip)) throw Error("Only public websites can be read.");
  return new Promise((resolve, reject) => {
    const client = u.protocol === "https:" ? https : http;
    const req = client.get(
      u,
      {
        agent: false,
        family: 4,
        lookup: (_host, _options, done) => done(null, ip, 4),
        signal: AbortSignal.any([
          AbortSignal.timeout(12000),
          ...(signal ? [signal] : []),
        ]),
        headers: {
          "User-Agent":
            "SiteMoveKit/0.1 (+https://columbiasoftwaresolutions.com)",
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (
            size >
            (res.headers["content-type"]?.startsWith("image/")
              ? 12000000
              : 6000000)
          )
            res.destroy(Error("File too large"));
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode || 0,
            location: res.headers.location,
            type: res.headers["content-type"] || "",
            data: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
  });
}
