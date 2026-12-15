# Marvoz GTM analysis

## Local setup

Use Node.js 22.13 or newer with the built-in SQLite module enabled. From the project directory run the following commands.

```sh
npm ci
npm run setup:local
npm run dev
```

Open [the dashboard](http://localhost:3000/admin) and use the case-sensitive `ADMIN_ACCESS_CODE` in the ignored `.env.local` file. The setup command generates missing admin and encryption secrets. Restart the server after editing environment variables.

## Gemini

If you used a key from a previous example configuration, revoke it in [Google AI Studio](https://aistudio.google.com/apikey). Removing a key from this app does not revoke it with Google.

1. Open **AI Model & Credits Tracker** and enter a new key. Select a model available to your account.
2. **Test key** makes a short request with the draft key or the current key if the field is empty. It leaves the saved key unchanged.
3. **Verify & save** tests the key and stores it encrypted with a key derived from `MARVOZ_SECRET`. **Verify & replace** preserves the working key if verification fails.
4. **Remove key** removes the dashboard key and disables the optional `GEMINI_API_KEY` environment fallback. Verify and save a fresh key to enable Gemini again.

The budget is a shared, local estimate across all clients. Tests, research, analysis, image review and analyst questions use it. Concurrent calls reserve estimated costs before sending. Zero disables new generation requests. Resetting usage only clears local counters. Check [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) and provider usage separately.

Without Gemini, scans still score observable signals, compare manually supplied competitors and answer questions using the visible report. The analyst keeps recent context while the report is open. Reloading clears the conversation.

## Clients and reports

- Issue a separate invite per client. Everyone redeeming the same invite can see its workspace. Each sign-in consumes one use. Sessions last up to seven days. Revoking an invite invalidates its sessions and shared links.
- Scan the official domain for the clearest attribution. Empty, blocked or unreadable homepages produce an error. Administrators can expand **Evidence behind the score** for observations, sources, dates and category points. Client reports, shared links and client analyst responses omit this breakdown. B2B confidence is a heuristic. Inferences and discrepancies need human review.
- Automatic competitor discovery fills up to two comparison slots. The benchmark scores all companies using the same criteria.
- The first-screen audit captures a single 1440 × 900 desktop viewport with site scripts disabled. Set `CHROME_PATH` to a sandbox-capable Chrome, Chromium or Edge executable if automatic detection fails. Script-rendered content may be missing. Enable the separate Gemini option to send that desktop screenshot for up to three concise conversion findings. Otherwise, the audit displays local checks.
- With Gemini configured, research and synthesis send the target and selected public observations to Google. Client analyst requests include the question, recent conversation and client report context. The admin analyst handles supported private lookups locally. It omits previous messages from provider requests. The implementation playbook is restricted to administrators.
- **Re-scan** creates a new report and compares it with the previous one for the same workspace and root domain. Return to the workspace after a refresh to resume progress. An abandoned job becomes eligible for retry after three minutes without updates.
- Shared diagnostic links expire after seven days. Creating a new link replaces the old one. Shared views exclude the desktop audit, conversations, score evidence and the private playbook.

## Prospect intelligence

1. In **Admin → Business & services**, enter your target industries, markets or company size terms. Separate alternatives with commas. Review your buyer roles, minimum project size in USD, exclusions, proof and HTTPS booking link. Starter services are inactive drafts. Save after editing and activating the ones you offer.
2. In **Usage & limits**, review the default provider allowances before accepting scans. Automatic private research is enabled for new reports. To run it manually, disable automatic research and use **Research account** or **Run extended research** on a prospect. Existing reports appear in the dashboard without automatically creating paid jobs.
3. Open **Prospects** to filter the latest report per root domain. An account represents the company being researched. Enquiries record the visitor's self-reported affiliation, requested follow-up and consent separately. Confirm affiliation, public profiles and evidence before using a draft. The app does not send sales messages. The existing optional lead webhook can still notify your team when a visitor requests contact.
4. Choose **Client report & PDF** for a client-safe preview, then use **Export PDF** and select Save as PDF in the print dialog. Submitting a lead and opening the analyst are disabled in preview. **Private PDF** prints all intelligence tabs, including notes and visitor enquiries. Keep that export internal.

Only active services with an observed matching problem can appear in the client report. The public fields are the service name, problem category, description and CTA. The current configuration applies to older reports as well. The calculator uses visitor-supplied assumptions kept in the page. Booking requests are saved as enquiries. A configured calendar link is offered after a strategy session request. Completing a request does not confirm an appointment.

The sales opportunity score and research confidence are provisional heuristics. Qualification requires an eligible service, target criteria, company identity evidence and at least 50 points of confidence. Investment announcements, hiring, technology mentions and dated search results can suggest questions for a sales call. They cannot establish spending, ownership, intent, complete posting history or customer sentiment. Verify ambiguous records, ratings and source dates. Relative dates are estimates. An absence of results is inconclusive.

### Research operations

The SQLite migration adds prospect, research, usage and cache tables alongside existing reports. One persistent Node server runs a background worker that checks the queue every five seconds. Jobs are leased for four minutes and failed work retries up to three total attempts. Set `MARVOZ_WORKER=off` to stop processing, including manual jobs. Deleting a report removes its private research. Deleting a company's last report also removes account notes. Enquiries remain in the leads table and aggregate usage remains available for monthly limits.

The diagnostic, private enrichment and analyst calls share per-report limits. The defaults allow 24 SerpApi, 18 Exa, 15 Firecrawl and 12 Gemini requests per report, 150,000 estimated Gemini tokens per report and 500 calls per provider per UTC month. Cached evidence can be reused for 24 hours by default. Use zero cache hours to disable reuse. A zero request allowance blocks new calls. A zero USD limit disables the cost ceiling. Configure non-Gemini per-call prices before enabling the USD ceiling. Unpriced calls are then blocked. Costs and token reservations are estimates. Provider invoices may differ, particularly for document extraction and search. Key tests run independently of report allowances.

## Social discovery with SerpApi

In Admin → AI, enter the SerpApi key and choose **Verify & save**. **Test key** checks a draft or stored key using the account endpoint without running a search. An optional server environment key can be set with `SERPAPI_API_KEY`. Removing the key disables that fallback too.

For each company, including competitors, the app checks site links first. With SerpApi configured, it sends the company name and platform filter to Google through SerpApi for each missing or unreachable profile. That is up to six searches per company across LinkedIn, Instagram, Facebook, YouTube, X and GitHub. Exa can supply fallback candidates. Search listings by themselves do not earn website-link points. LinkedIn and Instagram retain the identity checks described below.

## Web search providers

In the admin AI section, add Exa for primary web search and Firecrawl for website crawling and content extraction. Tests run an Exa search or extract the example.com homepage with Firecrawl. Saving verifies the new key before replacing the encrypted value. Removing a key disables its server environment fallback. Optional server variables are `EXA_API_KEY` and `FIRECRAWL_API_KEY`.

Exa receives search queries for company research, LinkedIn profiles and competitor discovery. Google Search through Gemini remains available when Exa is unavailable or returns no results. Gemini handles summaries and competitor selection.

The crawler uses Firecrawl’s scrape endpoint for the homepage and up to three internal pages per company, including competitors. It shares page reads within a scan, extracts rendered HTML and Markdown and falls back to direct fetching. Technical checks read the site's own response headers and source HTML. Tests and scans use provider credits separately from the Gemini budget.

## LinkedIn discovery

Scans check the homepage and up to three linked company, contact, about or careers pages. If no usable company link appears, the scanner checks likely LinkedIn URLs and research candidates, using SerpApi candidates first when configured, then Exa before targeted Gemini searches. Set `BRAVE_SEARCH_API_KEY` on the server to enable independent Brave Search queries by company name and domain. Brave usage is billed separately. The same checks apply to competitors.

Off-site profiles earn 45 points only when the LinkedIn organization record identifies the scanned domain. A guessed URL or name match alone earns no credit. Unknown profiles are excluded from the denominator. When there are no other social links the entire category is unscored. Prior reports retain their original scoring until reviewed or rescanned.

## Instagram discovery

The social analyzer checks the homepage and navigation on sampled internal pages. For missing Instagram profiles it tests a small set of candidates based on the website title, domain and research results. If needed it requests Instagram results from Exa. An external profile must match the public display name and handle. Ambiguous or inaccessible profiles remain unknown. External name matches are marked Discovered and earn no website-link points.

## Hosting and storage

Run `npm run build` and `npm start` on a persistent Node host behind HTTPS. Set a unique `ADMIN_ACCESS_CODE` of at least 16 characters and a stable, random `MARVOZ_SECRET` of at least 32 characters. Changing the secret invalidates sessions and makes stored API keys unreadable. Back it up separately. The optional legacy `CLIENT_ACCESS_CODE` shares a single workspace and requires at least 12 characters in production. Enable `TRUST_PROXY=true` only behind a proxy that overwrites forwarded client addresses.

Use a single host with writable persistent storage. The default database is `data/marvoz.sqlite`. Override the directory with `MARVOZ_DATA_DIR`. The first database initialization imports existing reports, invites, leads and AI configuration in one transaction. The original JSON files are retained and subsequent writes go to SQLite. Reports tied only to previous browser sessions remain accessible to administrators. Back up the database using a SQLite-aware backup or stop the app before copying the entire data directory. Monitor storage as screenshots and reports accumulate.

## Verification

```sh
npm run typecheck
npm run test:core
npm run build
npm run test:app
```

Tests use temporary data and simulated Gemini responses. The application suite starts and stops a local production server. Set `MARVOZ_TEST_VISUAL=1` to exercise desktop capture against a local HTML fixture.
