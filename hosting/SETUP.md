# Connect your organization’s website to Foldmark

Your organization owns the GitHub repository, Cloudflare Pages project and domain. Columbia Software Solutions (CSS) provides the editor and release service. A release is a static website. Your published files keep working on Pages if Foldmark goes offline, provided the assets they use remain available.

Keep your existing website running until you have checked the new one. Use an organization account with at least two trusted administrators and account recovery set up.

## Set up once

1. Create a **new, private GitHub repository** in your organization. Put `build.mjs`, `package.json` and `SETUP.md` at its root on the `main` branch. Use the starter downloaded for this particular site. Keep secrets, site exports and the generated `dist` directory out of Git.
2. In your organization’s Cloudflare account, create a **Pages** project connected to that repository. Grant GitHub access to that repository only. Set the production branch to `main`, framework preset to None, build command to `node build.mjs` and output directory to `dist`. Leave the root at the repository root.
3. Set `NODE_VERSION` to `22` (use a current Node 22 patch, at least 22.2, or a newer supported version). Store the build key shown in Foldmark as an **encrypted production secret** named `FOLDMARK_BUILD_KEY`. Keep preview branches and pull requests away from the key. Disable preview deployments for this repository. Limit changes to the production branch to trusted maintainers. Anyone able to change its build code could read the key.
4. Run the production build. If the initial build ran before you set the key, retry it after saving the secret. Open the project’s main `https://your-project.pages.dev` address. Before the first release it shows a public setup page that asks search engines to skip it. The verification file at `/foldmark-status.json` contains a public proof and release ID. It contains no key.
5. In the Pages project settings, create a **Deploy Hook** for the production branch. Copy its URL into Foldmark along with the project’s main Pages address. Complete the connection check. Treat the hook as a secret because anyone with this URL can start a build. Foldmark needs no Cloudflare account token or GitHub credentials.

## Check the first release before moving your domain

1. Check the private staging copy, then publish the reviewed version to Pages. **Published files are public**, even before you connect a custom domain. Check that Cloudflare reports a successful production deployment and that Foldmark confirms the release. A queued build can still fail.
2. Review the public Pages address on a phone and a computer. Check every page, image, font, menu, download and destination. Confirm you own or have permission to publish these assets. Some styles, fonts, photos and videos may still rely on other servers. Replace dependencies on the old host before retiring it.
3. Scripts, embedded widgets and form submissions are blocked. Use verified links to external donation, event and signup services. Test these links safely. If your site needs embedded payments, logins, a database or scripted menus, keep your existing site live until those features have a suitable replacement.
4. Save a backup of your old site and DNS settings. In Pages, add your **custom domain** and follow Cloudflare’s instructions for that hostname. Preserve email and other DNS records. Check HTTPS, both the main and www addresses where applicable, and critical links. Keep a way to restore the previous site until the new one is confirmed.

After the domain points to Pages, future successful production deployments change what visitors see there. Saving a draft and updating a staging link stay separate. Publishing through Foldmark sends a Deploy Hook request. The Pages build downloads the latest selected release, verifies the archive and replaces the site on a successful build.

## Backups and taking over independently

- Keep the editable Foldmark download and a matching static `Foldmark-site.zip` for every release in storage your organization controls. Keep a copy of this build kit too. If you need the exact hosted files, use the kit in a clean directory, run `npm install`, set the production key privately in your local environment and run `node build.mjs`. Save the resulting `dist` directory. Remove the local secret afterward. A backup includes only the assets that were copied successfully.
- To recover **without Foldmark**, use a clean folder containing this kit and your original static ZIP. Install dependencies with `npm install`, then run `node build.mjs --from-zip Foldmark-site.zip`. This path uses no build key or release service. It validates the ZIP and generates `dist` with static pages, assets and Cloudflare security headers. The output directory must not already exist. Use a fresh folder instead of overwriting a backup.
- To run the same Pages project independently, save a copy of the current deployment, remove its Deploy Hook, and revoke the connection and key. Put the recovered static files in a `public` directory in your private repository, keep the generated `_headers` file, and remove any stale `foldmark-status.json`. Set the Pages build command to `exit 0` and output directory to `public`. Remove the encrypted build key. Deploy the reviewed static branch and verify your domain. Future changes can be made in GitHub or by your own developer.
- For an urgent rollback, use a previously working production deployment in Cloudflare Pages. Pause new releases and fix or roll back the selected version in Foldmark before triggering another build. Rotate the build key and replace the hook if either might have leaked.

Connected releases accept Foldmark static ZIPs up to 9 MB. Local recovery accepts up to 40 MB compressed and 60 MB expanded, with at most 24 pages and 150 local assets. Use the original exported ZIP. Repacking it can introduce extra files or metadata that fail validation.
