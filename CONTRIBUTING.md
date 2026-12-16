# Contributing

Use Node 24.14+ and npm ci. Run npm run format and npm run check. Install Chromium with npx playwright install chromium and run npm run test:browser. Alternatively set CHROME to an installed Chromium executable. Restart npm run dev after UI edits to rebuild the browser bundle. Run `npm run build:pages` and `PAGES_URL=build node tests/browser.mjs` to test the GitHub Pages artifact. Pushes to main publish only the tested pages-dist directory.

- src contains the React wizard and shared project validation. shared contains the crawl, layout and packaging logic. server provides Node networking and DNS verification. src/hosted.ts provides GitHub Pages browser equivalents. kit contains the standalone scripts copied into each export.
- Keep fixtures fictional. Never submit real organization files, private repository code, screenshots containing personal information, secrets or DNS records. Report security concerns privately to the maintainers.
- Test migrations from a staff member's perspective. Exercise interrupted imports, an empty result, damaged links, mobile navigation and a volunteer reopening the project. Include a regression test with every correctness fix.
- Keep the volunteer path independent of an AI account. Document new settings, data flows and recurring costs. Describe migration risks and rollback in each pull request.
- Request a human review for deployment, content handling and ownership changes. Include an Opus 5.5 review when available and record which findings were resolved. CI runs without an AI credential.
