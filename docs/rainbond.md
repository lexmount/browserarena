# Rainbond deployment

The website reads benchmark exports. Starting it does not start a campaign. The
upstream publishers run separately from cron and commit result files to Git.
This deployment keeps the benchmark protocol and export format, but stores local
campaigns on persistent volumes instead of invoking those publishers.

Set `BROWSERARENA_SERVICE=web` to start the website from the root Dockerfile.
Without this setting, the image retains its command-line benchmark entrypoint.
The build needs the repository root, including both npm lockfiles.
The manifest tracks this fork's `main` branch. Import it after the deployment
changes have been merged there, and set `BROWSERARENA_REVISION` to the exact
commit Rainbond builds. This keeps future deployments on the reviewed branch.

Mount persistent shared-file storage at `/app/results` and
`/data/browserarena`. The first holds reviewed historical exports and new public
exports. The second holds task state, run locks, private logs, screenshots and
session evidence. Historical exports seed the results volume on startup without
overwriting existing files. Back up both volumes. Keep one application replica;
the filesystem lock prevents overlapping campaigns but is not a distributed
scheduler.

Configure these runtime values through Rainbond:

| Variable | Purpose |
| --- | --- |
| `BROWSERARENA_SERVICE` | `web` |
| `BROWSERARENA_ADMIN_PASSWORD` | A private password of at least 16 characters |
| `BROWSERARENA_PUBLIC_URL` | Exact HTTPS origin of the website, without a trailing slash |
| `BROWSERARENA_REVISION` | Full 40-character Git commit used for the deployed build |
| `LEXMOUNT_API_KEY` | Existing test account API key |
| `LEXMOUNT_PROJECT_ID` | Existing test project |
| `LEXMOUNT_REGION` | Optional explicit browser region; omit to preserve the provider default |

The website listens on port 3000 by default; `PORT` can override it. The Hong Kong
manifest uses the platform gateway on port 8080. Expose that port through HTTPS. Open `/runs` and sign in as `admin` with the
configured password. This page starts CAPTCHA campaigns for Lexmount Light and
Normal, shows task progress, and links to `/captcha`. It offers one-round smoke
runs and five-round comparison runs. Both use concurrency 2 and the original
navigation, solving, cooldown and acceptance rules. hCaptcha is excluded while
its pinned fixture is broken, and the export records the resulting partial
campaign. No automatic schedule is installed.

Campaigns run in a separate child process. Reloading the page does not restart
them. Concurrent starts are rejected. Completed exports are written atomically;
the website cache can take about one minute to refresh. Raw evidence is never
served by the management page or copied into public exports. The service needs
no Git write token or deployment key.

If an instance stops during a campaign, the next instance keeps its run lock and
shows that the cloud sessions need review. An operator must check the session
IDs in the private evidence, release any remaining owned sessions, and reconcile
the run before removing `/data/browserarena/active`. Do not remove the lock just
to make another run start. A preflight failure before paid sessions begin can
release its lock automatically.

The Rainbond entrypoint and task controls are deployment support. Future
upstream contributions can keep the Lexmount providers and their protocol tests
separate from these files. Running a campaign does not commit, push or publish
anything to the upstream repository.
