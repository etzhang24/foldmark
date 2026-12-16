# Site Move Kit

Preview a nonprofit website, edit a copy and give a volunteer a checked project for the organization's own hosting. The kit never changes DNS, creates accounts, collects old passwords or publishes a site.

## [Open Site Move Kit](https://columbiasoftwaresolutions.github.io/site-move-kit/)

Choose **Try a sample site**, **Open saved draft** or **More options → WordPress XML**. The GitHub Pages edition reads these files and creates downloads in your browser. It does not upload your draft. Save before closing the tab.

Choose **Import full site** to open the private importer. **More options → Try a URL directly** accepts public HTTPS addresses when the site allows it. The browser needs permission to read the site and its crawl rules across domains (CORS). The browser skips redirects and allows only the original site and selected Wix, Squarespace and WordPress asset hosts. Many sites block these requests.

### When the browser cannot read your site

**For a quick preview of one page**, open the public page in Chrome or Edge and scroll through it to load its photos. Choose **Save Page As → Webpage, Single File** if available. In the hosted editor, choose **Preview one page** and open the .mhtml file. The kit reads the saved copy on your device. Missing resources stay missing until replaced. Avoid pages with private or signed-in information. You can edit and save a preview, but a single page cannot unlock a site handoff.

**For the full website**, use a private importer.

1. [Open the private importer in GitHub Codespaces](https://codespaces.new/columbiasoftwaresolutions/site-move-kit?quickstart=1). Sign in to GitHub and create a Codespace. Check your included usage and billing settings first. Compute and storage can incur charges.
2. Wait for setup. If the app does not open automatically, use **Ports → Site Move Kit (4173) → Open in Browser**. Keep the port private. Enter the web address in the app. The importer reads the site from your GitHub workspace.
3. **Save draft** to your device and use **Open saved draft** in the Pages edition to continue. [Stop the Codespace](https://github.com/codespaces) when done and delete it when you no longer need its storage or verification key.

### Optional offline editor and local importer

Install [Node.js](https://nodejs.org/) 24.14 or newer. On macOS, double-click **Open Site Move Kit.command** from a trusted checkout. For other systems, run these commands in the project folder.

```sh
npm ci
npm run dev
```

Open [Site Move Kit](http://127.0.0.1:4173). Keep the terminal open while you work. Press Control+C to stop. Use the exact loopback address shown above.

## Using the editor

1. Choose **Try a sample site**. Select the illustration and expand **Optional AI help** to review an example description. Apply it or dismiss it. Choose **Finish**, review the giving reminder, mark the page checked and choose **Handoff** to download the example.
2. For your own project, enter the homepage address or choose **More options → WordPress XML**. Use only content you have permission to move. The crawler reads public pages and images. The old website and asset hosts see requests from your browser, Codespace or local importer.
3. In **Edit**, select the words you want to change and type. Press Enter or click away to finish. Escape cancels, and Undo restores the previous change. Click a photo to replace it or a link to change its destination. In **Browse**, internal links open the draft and external links open real websites. Choose **Original** on desktop to compare with the source, or **Settings → See original** on smaller screens. Choose **Stop here** to save a partial draft during a long import. Use the page name in the top bar to switch pages, **Settings** to edit metadata or redirects, and **Finish** for checks. Keep the old site running. Check actual donation and registration destinations before signing off.
4. **Save draft** downloads a local project. Reopen it from **More options → Saved draft**. There is no autosave or share server. To preload a local project after building, run node server/main.ts path/to/file.move.json and visit [the draft](http://127.0.0.1:4173/?draft). Use a private channel to share files. **Handoff** lets you print a summary even before review is complete.
5. For a real site, the domain administrator adds the displayed TXT record. Some providers append the zone automatically. For example, enter only _site-move.www if the provider appends example.org. Verify and download using the same browser profile, Codespace or local account that generated the value. The Pages app keeps the challenge in browser storage and sends the record name to Cloudflare DNS only when you click **Verify and download**. The Node importer keeps its ownership key at ~/.site-move-kit/secret. Keep it private. Remove the TXT record once the project has been delivered.

## What the volunteer gets

Unzip the bundle into a fresh, private directory. Read HANDOFF.md before connecting anything. It includes the original page metadata and sitemaps, an address inventory, editable JSON, mirrored photos, Pages CMS configuration, a Cloudflare Worker and a static page generator. Only the public output directory belongs in the asset binding. Keep source and backups private.

Run npm install and npm run build in that directory. The build exercises the Worker router against local HTML and checks content fields and captured routes. It reports changed titles and descriptions. Run npm run preview to check the generated site locally before connecting your accounts. The preview build blocks indexing. Use npm run live only with owner approval. Follow HANDOFF.md for deployment and rollback. Run npm run verify to check real HTTPS responses after the switch. Verify both the www and bare host manually if you use both. One project serves one hostname.

## Limits of this pilot

- Designed for small public sites with readable HTML. No script rendering, .wpress archive reader or authenticated import. WordPress XML imports published pages and posts and needs manual media review. Large or dynamic Wix and Squarespace sites may need a separate migration.
- The editor and exporter share a sandbox-compatible renderer. It preserves supported sections, external and inline styles, navigation, background images, photos, text and selected WOFF2 fonts. Site scripts never run. Some menus become native disclosure controls, video becomes a poster or direct link, and forms are previews until connected to a service. Payment processing, account areas, search, analytics, live data and animations require separate work. Fonts, dynamic lists, embeds, mobile breakpoints and images can differ or be missing. Check permission to reuse artwork, fonts and themes before publishing. Review these items manually. Link out to an approved payment processor. The simple layout remains available for plain HTML and WordPress XML. Older saved drafts cannot regain missing styles or images without importing the original site again. Rehome linked PDFs separately. Check rights, accessibility, tracking and search metadata before launch. Ranking and complete URL discovery are never guaranteed.
- A capture reads the homepage and follows same-origin links and sitemap entries. Choose 50, 250 or 2,000 pages. The local crawler uses public IPv4, checks robots rules, spaces requests, limits HTML responses to 6 MB and images to 12 MB and imports up to 100 photos per page. A roughly 20 MB content budget and sitemap limits bound imports. Partial imports cannot be exported. A WordPress import allows up to 4,001 rows including ID aliases. Draft files must fit in 55 MB.
- The TXT gate is a courtesy check in open-source software. Never expose the Node server publicly. Accounts, editor invitations, deployment and domain cutover require a volunteer. Live provider integration has not been certified. Test private builds and recovery before moving a real site.
- No API key, telemetry or inference bill. See [AI options](AI.md) and [contributing](CONTRIBUTING.md). MIT covers this code, not imported content, names or third-party assets. Geist fonts are distributed under the SIL Open Font License.
