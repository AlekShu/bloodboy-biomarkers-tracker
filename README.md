# Bloodboy PR 16 verification

- Baseline `010c1046853f504896fc3a0422925253f7c5f312`
- Tested head `0abcb47b2b9cbdef7339d131470bb609358ee26d`
- Chromium 147.0.7727.15. Desktop 1280×820 and mobile 390×844.
- The baseline is its production build, loaded from disk by browser routing. The head runs on the Spur `dev` sidecar.

## Evidence

- [Before/after screenshots](screenshots/) show onboarding and reopening key settings on each viewport. The same directory contains synthetic backup and live provider evidence.
- [Command outputs and manual browser logs](logs/)
- [Full local Playwright report](playwright-report/). Download the repository archive and open `playwright-report/index.html` locally. Its `data/` directory contains the per-test trace archives.
- [Non-loopback browser trace](non-loopback-results/) and [insecure-context feature check](logs/non-loopback-context.log).
- [Earlier handoff screenshots](historical/) document historical prototypes and errors independently of the bound head/base comparisons.
- [Initial capture attempts](attempts/) and the corresponding logs are retained. The initial OpenAI run blocked the PDF worker CDN in the browser harness. The first HTTP 200 capture showed the UI while processing was still in progress, so it serves as HTTP response evidence only.
- [GitHub Actions workflow](https://github.com/ashugaev/bloodboy-biomarkers-tracker/actions/runs/49784575192) · [Playwright report](https://github.com/ashugaev/bloodboy-biomarkers-tracker/actions/runs/49784575192/artifacts/16993575256) · [Secret scan](https://github.com/ashugaev/bloodboy-biomarkers-tracker/actions/runs/49784575192/artifacts/16991553596)

## Reproduce

Install the application and Chromium dependencies in the tested checkout, then start the Spur `dev` sidecar. Run commands from the Bloodboy checkout so the QA scripts resolve its Playwright installation. Replace example paths with the sidecar URL and the output path for each run.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
PLAYWRIGHT_BASE_URL=http://127.0.0.1:4500 npm run e2e -- --workers=1 --timeout=90000 --retries=1 --trace=on
```

Build the base commit separately. Pass its `dist` directory to the screenshot script. The real provider script reads a locally approved test key from the path supplied as its first argument. It generates its own synthetic PDF, and it records no credentials or browser traces.

```sh
node /path/to/evidence/scripts/manual-browser.cjs /path/to/base/dist /path/to/output http://127.0.0.1:4500
node /path/to/evidence/scripts/live-openai.cjs "$HOME/.config/bloodboy/openai-smoke-key" /path/to/output
node /path/to/evidence/scripts/non-loopback-upload.cjs /path/to/output
```

The non-loopback script uses the QA stand's HTTP endpoint and a stubbed API response to confirm the file and exercise repeat upload without SubtleCrypto.

## Final results

- Local lint, typecheck, 1,203 unit tests, and both production builds passed.
- Local Playwright printed **13 passed** and generated the HTML report and all 13 traces. The shell wrapper received SIGTERM after report generation, so the HTML report was collected separately. GitHub Actions independently completed all five checks, including 13 Playwright cases.
- Real OpenAI key verification, failed-key replacement without losing the verified key, and live extraction and approval of the synthetic glucose PDF passed. The extracted value was 90 mg/dL.
- Non-loopback upload and confirmation succeeded with SubtleCrypto unavailable. Re-upload left one document and sent no additional model request.
