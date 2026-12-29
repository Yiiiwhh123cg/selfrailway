# Playwright + Apify Proxy on Windows GitHub Actions

## Setup (3 steps)
1. Copy `.github/workflows/playwright-apify-win.yml` and the entire `playwright-runner/` folder into the root of your GitHub repo and push.
2. In GitHub **Settings → Secrets and variables → Actions**, add:
   - `APIFY_PROXY_PASSWORD` (your Apify Proxy password from Apify Console → Proxy)
   - `CUSTOM_PROXIES` (optional, newline-separated `http://user:pass@host:port`, used only when `proxy_mode` is `custom`)
3. Open **zero-trust** dashboard → **GitHub Actions** tab → select `Playwright + Apify Proxy (Windows)`. The green Referrers dot lights up automatically because the workflow defines `ref_url`, `ref_ua`, and `ref_meta`.
