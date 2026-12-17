# Public website requests for CSS

This private Worker lets the Foldmark reader reach a public website hosted in the same Cloudflare account. Requests follow the website’s normal public access controls. It needs no database, secrets, custom domains or routes.

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/etzhang24/foldmark/tree/main/egress) in the CSS account. Keep the name **foldmark-public-web** and leave public and preview URLs disabled. In the reader Worker, add an HTTP service binding to this Worker. Use **PUBLIC_WEB** as the binding name.

Pass the validated target address as the request URL. Only the direct CSS workers.dev subdomain is accepted. The reader checks the approved hostname at each redirect and verifies the destination’s signed status. This service never follows redirects. The recipient checks the release signature before installing the files.

Keep the service private. A nonprofit installing its own website does not need this helper.
