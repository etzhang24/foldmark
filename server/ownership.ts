import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveTxt } from "node:dns/promises";

export function tokenFor(
  domain: string,
  folder = join(homedir(), ".site-move-kit"),
) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, "secret");
  try {
    writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  const key = readFileSync(file);
  if (key.length !== 32)
    throw Error("Cannot read the ownership key on this computer.");
  return "site-move=" + createHmac("sha256", key).update(domain).digest("hex");
}
export async function verify(
  domain: string,
  token: string,
  lookup: (name: string) => Promise<string[][]> = resolveTxt,
) {
  const values = await lookup("_site-move." + domain).catch(() => []);
  if (!values.length)
    throw Error(
      "Record not found yet. Check the name and try again after DNS updates.",
    );
  if (!values.some((parts) => parts.join("") === token))
    throw Error(
      "The TXT value does not match. Copy the full value from this computer.",
    );
}
