export function serve(request, env, config) {
  const u = new URL(request.url);
  if (u.hostname !== config.host)
    return new Response("Wrong domain", { status: 404 });
  const key = u.pathname + u.search;
  const legacy = ["page_id", "p"].find((k) =>
    /^\d+$/.test(u.searchParams.get(k)),
  );
  const alias =
    legacy && u.pathname === "/"
      ? config.routes["/?" + legacy + "=" + u.searchParams.get(legacy)]
      : undefined;
  const route = config.routes[key] ?? alias ?? config.routes[u.pathname];
  if (route?.to) return Response.redirect(new URL(route.to, u), 301);
  if (route?.removed) return new Response("Page retired", { status: 410 });
  if (route?.file) {
    const secure = (response) => {
      const copy = new Response(response.body, response);
      copy.headers.set(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      );
      return copy;
    };
    const response = env.ASSETS.fetch(new URL(route.file, u));
    return response instanceof Response
      ? secure(response)
      : response.then(secure);
  }
  if (/^\/(images\/|robots\.txt$|sitemap\.xml$)/.test(u.pathname))
    return env.ASSETS.fetch(request);
  return new Response("Page not found", { status: 404 });
}
