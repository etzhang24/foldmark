# Host your Foldmark website

Your organization owns the Cloudflare account, website files, GitHub copy and domain. Your current site stays where it is until you choose to move the domain.

## Set up hosting

1. In [Foldmark](https://foldmark.columbia-software-solutions.workers.dev/), choose **Live site → Connect your website**. Copy the private code.
2. Choose **Open Cloudflare**. Sign in to your organization’s Cloudflare and GitHub accounts. Select **Create private Git repository**. Give your new project a name and leave the D1 database set to **Create new**. Use a separate database for each site. Cloudflare creates both for you.
3. Paste your code into the **FOLDMARK_CODE** secret and choose **Deploy**. Keep the code out of GitHub, email and support messages.
4. Visit the new **workers.dev** address once the build finishes. If the site appears empty, wait a minute and reload. Return to your original Foldmark tab and check that the detected address matches. If needed, choose **Enter address manually** and paste it.
5. Choose who can publish and select **Connect this address**. Review your changes and publish when ready. Anyone who knows the new address can visit the published site.

Test every page on the new address before moving your domain. Check the layout on a phone and follow your donation and registration links. This site serves static pages. Use links to hosted forms and donation services for interactions that need scripts or a server.

## Move your domain when ready

Keep your old site running and save your DNS records. If Cloudflare already manages the domain in this account, open **Workers & Pages**, select the Worker, then choose **Domains → Add Domain**. On older dashboards, choose **Settings → Domains & Routes → Add → Custom Domain**. Select your domain and confirm the exact hostname you want visitors to use. Review any changes to existing records with your domain administrator. Protect email and verification records. If the domain is elsewhere, work with the administrator to [set up the domain in Cloudflare](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) first.

Keep the workers.dev address enabled for future updates. In Foldmark, choose **Check domain** and confirm the pages and links at your public address before retiring your old site.

## Keep control of your site

The Worker serves the latest published files from your D1 database even if Foldmark is offline. Images, fonts and other content that still use outside links depend on the providers at those links. Save your website export and editable project before disconnecting or replacing a release.

To stop Foldmark from publishing, remove the **FOLDMARK_CODE** secret in the Worker’s **Settings → Variables and Secrets** and deploy the change. Keep the Worker, D1 database and domain connected. Visit the website to confirm your pages are still available. Then disconnect hosting in Foldmark to remove the saved connection and release archives.

If a code expires during setup, get a new code in Foldmark and replace the secret on the existing Worker. If you suspect a code was shared, revoke it first. A new connection requires a fresh code.

## Deploy from a terminal

From this directory, run `npm run deploy` with a current Node.js installation. Sign in to the correct Cloudflare account and create a dedicated database when prompted. Run `npx wrangler@4 secret put FOLDMARK_CODE` and paste the private code at the prompt. Visit the new address and finish setup in Foldmark. The Worker creates its tables automatically and has no runtime dependencies.
