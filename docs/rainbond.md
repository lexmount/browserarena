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
configured password. This page starts full comparison runs or separate CAPTCHA
campaigns for Lexmount Light and Normal and shows task progress. Separate CAPTCHA
runs use the current protocol, concurrency 2, and the upstream navigation, solving,
cooldown and acceptance rules. Older campaigns retain their original protocol and
excluded types. No automatic schedule is installed.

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

## Manual comparison releases

The complete-run form at `/runs` measures Lexmount Light and Normal using the
upstream lifecycle, browser-throughput and proxy protocols. Each mode gets 100
measured lifecycle sessions at c1 and c10, 100 throughput sessions at c1, and
50 proxy sessions per supported country. Unsupported proxy countries remain
explicit. Warm-ups are retained in raw data and excluded from scores. Set
`BROWSERARENA_REFERENCE_REVISION` to the full upstream commit shipped with the
reference data. `BROWSERARENA_RELEASE_DATE` optionally preselects the version
date in the form. Set `BROWSERARENA_RUNNER_LABEL` to the runner's public location
label; the manifest also records Node and available container CPU/memory limits.

Competitors come from the latest complete upstream day for each benchmark.
The reference revision is fixed when a run starts; later upstream publications
belong to a subsequent release. The throughput run uses that reference day's
page rotation. Completed CAPTCHA
results are reused with an upstream campaign of the same protocol; the
comparison includes only types measured by every method. Upstream weekly Bot
Detection aggregates are included unchanged because this repository does not
provide their runner.

A release date is a publication cohort, not a replacement measurement time.
Original JSONL records and timestamps are copied unchanged. `/release` shows
source dates, actual run times, source commits and artifact hashes. The public
manifest is available at `/api/release`.

Results are prepared on persistent storage under `.pending/`. The active
release pointer changes atomically only after every stage completes, samples
are counted, artifact hashes are checked, and no benchmark-owned sessions remain active.
A crash or incomplete paid run keeps the task lock for reconciliation. Existing
release dates cannot be overwritten. The website reads the active release,
and exact CAPTCHA campaign links still reach manually completed campaigns.

Session reconciliation uses only the IDs created by this task. Other activity
in the same project is neither treated as a leak nor deleted. After checking a
paused job, an operator can explicitly run its worker with `--resume` using the
same benchmark and reference revisions. Complete stages are verified and reused;
partial stages are held for review instead of automatically repeating paid work.

Use a stable HTTPS hostname, with DNS, the outer gateway and Rainbond's HTTP
rule all pointing to the same application. Set `BROWSERARENA_PUBLIC_URL` to
that origin so administrator form submissions pass the origin check. Preserve
both persistent volumes during upgrades, and do not replace the container
while a paid worker is running.
