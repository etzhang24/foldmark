// Codespaces terminates HTTPS at its private port proxy. Never derive an
// allowed browser origin from a caller-supplied forwarding header.
export function access(port: number, env: NodeJS.ProcessEnv = process.env) {
  const local = "127.0.0.1:" + port;
  const hosts = new Set([local]);
  let origin = "http://" + local;
  if (env.CODESPACES === "true" && env.CODESPACE_NAME) {
    const domain =
      env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || "app.github.dev";
    const forwarded = env.CODESPACE_NAME + "-" + port + "." + domain;
    hosts.add("localhost:" + port);
    hosts.add(forwarded);
    origin = "https://" + forwarded;
  }
  return { hosts, origin };
}
