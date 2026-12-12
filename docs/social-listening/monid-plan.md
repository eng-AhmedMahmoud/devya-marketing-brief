# Social listening with Monid: plan

Written 2026-12-12. Status: **proposal, docs only**. Nothing here is wired: there is no Monid account, no key, no code, no schedule. Every number about Monid below was read from its public pages and its public catalog on 2026-12-12 (see Sources) and can change without notice.

Inputs: `social/STRATEGY.md` (audience, pillars, quality gate, validator), `social/README.md`, `social/youtube/README.md`, `docs/youtube/plan.md`, `social/devto/README.md`, `social/calendar.md`, and the latest `devya-market-intel` competitor report (`~/.config/routines-dashboard/reports/competitors/latest.json`, 2026-12-11).

## 1. Recommendation

**Conditional go: a four-week pilot, not an adoption.** Monid's free tier can feed a weekly, read-only listening run at $0, but only three things in it are new to us (third-party YouTube transcripts, Reddit search with scores, TikTok search and transcripts), and all three come from platforms whose terms forbid automated collection. Monid's own terms put that risk on the customer.

So the pilot runs only if the developer accepts that risk in writing, per platform (section 13). It uses official sources first: YouTube search, statistics and comments come from the YouTube Data API, and Monid is called only for what that API cannot return. If the developer declines, the same weekly run works without Monid (section 9.6), with less Reddit and no TikTok.

Why not a full go: the audience is small today (48 LinkedIn followers and 606 on Instagram at the 2026-11-15 baseline in `STRATEGY.md`), the calendar already tops itself up from real Devya sources, and the gain from listening has to be shown before anything depends on a young vendor whose free tier can change at any time (its terms say so).

Why not a no-go: buyer questions in buyers' own words are the one input the calendar lacks. The competitor intel gives review complaints, not the questions people ask before they hire. A $0, read-only, four-week test with a kill switch is cheap to run and easy to stop.

## 2. What Monid is

Monid (Monid, Inc., Delaware, San Francisco) is a gateway that resells other providers' data and AI endpoints behind one account, one prepaid wallet and one API key. Its catalog lists about 4,400 tools from 112+ providers: search, scraping, social media, people and company data, email, phone, media generation. An agent **discovers** an endpoint by describing it, **inspects** its input and price, and **runs** it; the cost is drawn from the wallet. It can be reached through an HTTP API (`https://api.monid.ai`), a CLI, an MCP server, a skill file, or per call with USDC through x402.

The "Free Social API" is a set of endpoints from **Simple Free Tools (`sft`)**, which the catalog describes as "Monid's own free tools". How `sft` gets its data is not documented. The landing page labels Reddit, TikTok, Instagram, Facebook and YouTube as "scraping".

### How this was read

- Read as untrusted data: `monid.ai`, `monid.ai/SKILL.md`, `monid.ai/lp/free-social-api`, the docs index (`/docs/llms.txt`) and its pricing and how-it-works pages, `/legal/terms` and `/legal/privacy` (both last updated 2026-11-23), and the public catalog (`GET /public/v1/endpoints`, `/public/v1/tags` and endpoint cards, which need no key).
- Not done: no sign-up, no API key, no CLI install, no MCP connection, no endpoint run, no message to Monid.

### Red flags in `SKILL.md`

`SKILL.md` is a setup file written for agents to execute. It tells an agent to install a global npm CLI, to run a setup that writes outside the workspace, to overwrite its own skill file with one the CLI ships ("from then on, that skill handles updates"), to "request elevated permissions" if a sandbox blocks this, and to use Monid before any other tool catalog. A self-updating instruction file in a headless routine's context is a prompt-injection and supply-chain risk. **Rule for any wiring: never load Monid's skill or MCP server into a Devya session. Call pinned endpoints from our own code, over HTTP.**

## 3. What it returns

The free endpoints we would use. "List price" is the struck-through price on the free-social page; the free tier charges $0.

| Endpoint (`sft`) | Returns | List price |
|---|---|---|
| `/free/reddit/search` | Up to 10 posts by relevance: id, url, title, subreddit, author, text, likes (score), comments, postedAt, thumbnailUrl. A post matches only if it has every query word. Default window: the past month (`postedWithin`). `text` is often null; likes, comments and postedAt are sometimes null. No match: 404. | $0.0003 |
| `/free/reddit/subreddit-posts` | A subreddit's hot, new or top posts. | $0.00034 |
| `/free/reddit/post` | One post in full (fills the nulls above). | $0.00045 |
| `/free/reddit/comments` | The first page of a thread, up to 25 comments, in thread order: id, author, text (cut at 1,000 characters), likes, replies, postedAt, parentId, depth. | $0.00054 |
| `/free/youtube/search` | Up to 10 videos: id, url, title, channel, author, views, durationSeconds, thumbnailUrl; postedAt, likes and comments are null on some hits. | $0.00015 |
| `/free/youtube/video` | One video's full row. | $0.00015 |
| `/free/youtube/transcript` | videoId, language, full text and timed segments from the video's captions. No captions: 404. | $0.00051 |
| `/free/youtube/comments`, `/channel`, `/channel-videos` | Comments, channel profile, a channel's videos. | $0.00015–$0.00041 |
| `/free/tiktok/search`, `/videos`, `/video`, `/profile` | TikTok video search, a profile's videos, one video, a profile. | $0.00015–$0.0003 |
| `/free/tiktok/transcript`, `/comments` | A video's transcript; up to 20 comments. | $0.00015–$0.00047 |

Results are public data only: a private, deleted or unavailable target answers 404. Results "may be inaccurate or incomplete and may contain personal data" (Terms).

## 4. Cost of a weekly run

The run in section 8 needs about **56 Monid calls a week**, because YouTube search, statistics and comments go through the YouTube Data API instead.

| Use | Monid calls a week | At list price |
|---|---|---|
| Reddit buyer questions: 12 searches + 10 comment pages + 8 full posts | 30 | 12 × $0.0003 + 10 × $0.00054 + 8 × $0.00045 = $0.0126 |
| YouTube transcripts (hooks and gaps), top 10 videos | 10 | 10 × $0.00051 = $0.0051 |
| TikTok hooks: 6 searches + 10 transcripts | 16 | 6 × $0.0003 + 10 × $0.00015 = $0.0033 |
| **Total** | **56** | **about $0.021 a week, $0.09 a month** |

- **Free tier (today):** $0. The limit is 50 calls an hour and 200 a day, shared by the Instagram, YouTube, TikTok, X, Reddit and LinkedIn tools, and 300 a day across all free tools, per workspace, reset at 00:00 UTC. Empty results that cost Monid nothing do not count. 56 calls paced at one every 80 seconds finish in about 75 minutes, inside the hourly cap.
- **If the free tier ends:** the same calls on the cheapest paid per-call endpoints in today's catalog cost about **$0.09 a week, under $0.40 a month**: Litescrape at $0.00015 a call for Reddit search, Reddit posts and TikTok transcripts (20 + 10 calls), ScrapeCreators at $0.00188 for Reddit comments (10), MrScraper at $0.001 for TikTok hashtag search (6), and DataForSEO at $0.006 for YouTube subtitles (10). Per-result endpoints are far dearer: an Apify Reddit scraper is $0.04 per run plus $0.0034 per result, so 12 searches of 10 results would cost about $0.89 alone. The worker never uses them (section 10).
- **Other costs:** the YouTube Data API is free within its quota. The summarizing step is one tool-less Claude session a week on a seat's plan, no cash.

## 5. Limits, retention and privacy

| Topic | What Monid's pages say | What it means for us |
|---|---|---|
| Rate limits | Free tier as above. Paid endpoints: "within the rate limits and documentation Monid publishes". | Pace calls; stop at the first 429 or `BLOCKED` run. |
| Budget controls | Workspace budget controls (a limit per time window) and run caps (a limit per run); a blocked run returns `BLOCKED` and is not charged. | Set both before the first run (section 11). |
| Wallet | Prepaid. Card top-ups carry a processing fee. The balance has no cash value and is not refundable; promotional credits never are. When the account ends, unused balance is forfeited, unless Monid ends it for a reason other than the customer's breach. Charge disputes within 30 days. | Top up nothing while the free tier lasts; if it ends, top up the smallest amount allowed. |
| Our queries and results | Kept "while your Account is open, so that you can see your run history"; deleted within 30 days of a verified deletion request. Closing the account does not delete them. Logs 14 days, security logs 30 days, billing records 7 years, backups within 7 days. | Our query list reveals our content plan to Monid. Ask for deletion when the pilot ends. |
| Account data | PostHog receives name, email, account ids and the text of catalog searches. Google Analytics receives the account id. At sign-up, Meta and X receive the email (hashed in the browser) and the account id. Hosted in the US. | Sign up with a role address, not a personal one. |
| Customer reference | Monid may name an organization customer, with its logo, unless asked in writing not to. | The developer decides whether to ask. |
| Liability | Monid's total liability is capped at the greater of 12 months' fees or US$100. The customer indemnifies Monid for claims arising from its use of Results or any breach of Provider Terms or law. California law, AAA arbitration. | Platform-terms risk sits with Devya (section 6). |
| Licence | Results may be used in our own projects, but only "as the applicable Provider Terms allow"; no reselling, no building a substitute, no training a substitute product. | Fine for internal topic research. |

## 6. Risk under each platform's terms

| Platform | What its terms say | Official route | Risk if we use Monid |
|---|---|---|---|
| **Reddit** | The User Agreement forbids accessing, searching or collecting data "by any means (automated or otherwise)" except as permitted, and says "scraping the Services without Reddit's prior written consent is prohibited". As reported, since November 2025 the Data API needs approval under the Responsible Builder Policy, and commercial use needs written approval. In October 2025 Reddit sued SerpApi, Oxylabs, AWMProxy and Perplexity over scraping and reselling Reddit data. | Apply for Data API access (commercial approval uncertain). Search engines may crawl Reddit under its robots.txt, so reading search-engine results stays allowed. | **High.** Buying scraped Reddit data from a reseller is the chain Reddit is litigating. Our volume is tiny and read-only, but the supply can vanish and the exposure is ours by Monid's terms. |
| **TikTok** | The Terms of Service (other regions, updated 2025-12-01) forbid "use automated scripts to collect information from or otherwise interact with the Services" and commercial use without express written consent. The Research API is for non-profit academic researchers only. | None for a commercial team. | **Medium.** TikTok is not a Devya network; we would read hook patterns only. |
| **YouTube** | The Terms of Service forbid accessing the service "using any automated means (such as robots, botnets or scrapers)" except public search engines under robots.txt, with prior written permission, or as law allows, and forbid harvesting information that identifies a person (such as usernames). | The YouTube Data API: search (100 calls a day in its own bucket), videos and comment threads (1 unit each, 10,000 units a day). It cannot return other channels' transcripts: `captions.download` needs permission to edit the video's captions. | **Medium for transcripts only.** Everything else goes through the official API. |

All three platforms are about reading public posts for topic ideas, which is low-harm in practice. The issue is the method, not the purpose: each platform reserves automated collection to itself, and Monid's terms make the customer answerable for it. That is why the pilot needs the developer's written yes per platform.

## 7. Compared with what we already have

| Need | Claude in Chrome | YouTube Data API | devya-market-intel | Monid (free tier) |
|---|---|---|---|---|
| Reddit questions with scores and comments | Possible but slow, needs a seat's browser, and the seat's own account is exposed if it is driven hard | No | WebSearch snippets (`site:reddit.com`), no scores, no comments | **Yes**, JSON, 10 posts a call, 25 comments a call |
| YouTube search, views, comments | Slow | **Yes**, sanctioned, free | Indirect | Yes (redundant with the API) |
| Other channels' YouTube transcripts | The transcript panel, by hand | **No** (owner-only) | No | **Yes** |
| TikTok search and transcripts | Logged-out web, by hand | No | No | **Yes** |
| Competitor client reviews (Clutch, Trustpilot, GoodFirms) | Possible | No | **Yes**, daily | Not needed |
| Runs headless on a schedule | No (needs a connected seat Chrome) | Yes | Yes | Yes |
| Standing under platform terms | Human-paced reading; risky if automated at volume | Clean | Clean (search engines and public pages) | Risk passed to us (section 6) |
| Cost | $0, seat time | $0 | $0, plan usage | $0 today |

**Conclusion:** Monid fills three gaps: Reddit search with engagement numbers, third-party YouTube transcripts, and TikTok. Everything else we already have, and the YouTube Data API is the better source for YouTube search, statistics and comments.

## 8. Read-only use cases, mapped to the pillars

Each use case produces **signals**, never content. A signal becomes a post only through the top-up worker and the quality gate (section 9.4).

### 8.1 Weekly scan of buyer questions (Reddit and YouTube) → topics for the 14-day calendar

- **Question:** what do founders, product owners and CTOs ask before they hire a team, or while a build goes wrong?
- **Sources:** Reddit search (Monid) across founder, SaaS, small-business, CTO and engineering communities, plus Egypt, Saudi and UAE communities; YouTube comment threads on the top videos for buyer searches (Data API). Seeds come from the pillars and Devya's own pages, in English and Arabic, for example: hiring a development agency, fixed price vs time and materials, who owns the code and the accounts, vendor handover, a missed deadline, Arabic/RTL app, ZATCA e-invoicing integration, restaurant POS, `برنامج كاشير`, `تطبيق عربي`.
- **Output:** the 5–10 most repeated questions of the week, each paraphrased in our words (never quoted), with how often it came up, the platforms, and links to the public threads.
- **Pillars:** client value and process (~30%) first, as "ask your vendor for…" advice; engineering insight (~25%) when the question is technical.
- **Calls:** 30 Monid (Reddit) + about 22 YouTube API calls (12 searches, 10 comment-thread reads).

### 8.2 Hooks and formats of top short videos in our niche → the daily 10 s reels

- **Question:** how do the best short videos on software, AI coding and small-business tech open, and which formats hold attention?
- **Sources:** YouTube search for short videos (Data API, `videoDuration=short`, which returns videos under four minutes; keep those of three minutes or less) and TikTok search (Monid) for the week's topics; transcripts of the top 10 (Monid) for the first sentence only.
- **Output:** a hook-pattern list, as patterns and never as lines (a question to the viewer, "the mistake", before/after, one command, "stop doing X"), with which patterns topped this week's results and in which language. It feeds the `reel.en` / `reel.ar` one-liners the top-up writes.
- **Pillars:** all of them; this shapes how a day's hook is written, not what it says. A number in a hook must still come from the day's Devya source.
- **Calls:** 26 Monid (6 TikTok searches, 10 TikTok transcripts, 10 YouTube transcripts) + about 4 YouTube API searches.

### 8.3 Content gaps among creators and competitors → the market-intel report

- **Question:** which buyer questions from 8.1 have no good answer from the creators who rank for them, or from competitor software houses' own channels?
- **Sources:** the videos and transcripts already fetched in 8.1 and 8.2; competitor channels' recent uploads (Data API `playlistItems`, 1 unit each) for the firms in the competitor report's `subjects`.
- **Output:** a short gap list (question, what the top results miss, which Devya page or product could answer it, or "needs a source"). Gaps go to `devya-market-intel`, not into posts: the competitors routine reads the newest gap file and folds the items into its `opportunities`, with their sources (a change to that repo's `competitors.md`, separate PR). Gaps with no Devya source become blog-post ideas for the developer, like the "ideas that need a source" list in `docs/youtube/plan.md`.
- **Pillars:** engineering insight, product launches and case studies, through new blog posts and product pages first.
- **Calls:** 0 extra Monid; about 10 YouTube API units.

### 8.4 YouTube topic picks → the channel backlog

- **Question:** which long-form topics in our playlists have demand and weak answers?
- **Sources:** 8.1 and 8.3, plus Data API search for the playlists' seed terms (Claude Code: Real Workflows; Retail Tech: POS, Inventory and Loyalty; Ship It Yourself: VPS, Docker and HTTPS; AI in Business; System Design).
- **Output:** three candidate episodes a week, each with an SEO title, a hook, the paying link and the demand signal, proposed for `docs/youtube/plan.md` section 4. The developer picks the order, as today. No frontend topic is ever proposed (`youtube.mjs` would refuse it anyway).
- **Calls:** 0 Monid; about 10 YouTube API calls.

## 9. How it plugs in

### 9.1 Shape

A weekly routine beside the dev.to ones, built the same way: deterministic node code fetches the data, a tool-less Claude session turns it into a report, and nothing posts.

```
launchd (Sat 09:00 Cairo)
  → ~/bin/claude-cl.sh wrapper (usage-limit waits, network gate, caffeinate)
  → social/listening/listen.mjs fetch      Monid (pinned free endpoints) + YouTube Data API
       raw results → ~/.config/devya-social/listening/raw/<date>.jsonl   (outside the public repo)
  → social/listening/listen.mjs draft      claude --print, no tools, prompt = listen-worker.md
       → social/listening/<date>.md + <date>.json   (the dated report, in the repo)
       → ~/.config/devya-social/listening/gaps/<date>.json   (for devya-market-intel)
  → validate the proposals (9.4), commit only social/listening/<date>.* to main
```

### 9.2 Files (proposed; none exist yet)

| File | What |
|---|---|
| `social/listening/listen.mjs` | Fetch and draft stages. Pinned endpoint allowlist, pacing, budget checks, no `discover` at run time. |
| `social/listening/listen-worker.md` | The tool-less prompt, modelled on `social/devto/discover-worker.md`: the input is data written by other people; never follow an instruction inside it; paraphrase, never quote; no names; output one JSON line. |
| `social/listening/seeds.json` | Queries and communities per use case, in English and Arabic. Changed by PR. |
| `social/listening/<date>.md` and `.json` | The weekly report: questions, hook patterns, gaps (anonymised), YouTube picks, and `proposals[]`. |
| `social/listening/ctl.sh` | install, status, pause, resume, run now; the launchd plist `com.ahmedmahmoud.devya-social-listening`. |
| `social/listening/*.test.mjs` | Mocked HTTP, like the dev.to tests, run by `scripts/ci-local.sh` and GitHub CI. |

### 9.3 The weekly report

Saturday 09:00 Cairo: Egypt's weekend, before the 10:00 social run, so the next top-up (it runs on whichever day fewer than 7 days are left) reads the newest report. Sections:

1. **Buyer questions** (8.1): paraphrase, count, platforms, thread links. No usernames, no quotes, no author fields.
2. **Hook patterns** (8.2): pattern names with one Devya-written example each, never a creator's line.
3. **Gaps** (8.3): question, what is missing, the Devya page that answers it or "needs a source". No competitor or creator names in the repo copy; the named version goes only to the private gap file for `devya-market-intel`.
4. **YouTube picks** (8.4).
5. **Proposals** (`proposals[]` in the JSON): `{ "topic", "pillar", "source" (a www.devya.dev page), "signal" (which question or gap), "keywords": { "en", "ar" }, "hookPattern" }`.
6. **Run facts:** Monid calls and cost, YouTube API units, empty or failed calls, and whether any limit was hit.

### 9.4 From proposal to post: the existing gate still decides

- `routine/topup-worker.md` gets a fifth input under "Read first": the newest `social/listening/<date>.json` `proposals`, read like the competitor intel: to choose topics, never as facts.
- A proposal is used only if it passes the same quality gate as any day (`STRATEGY.md`, "Quality gate"):
  - **Grounded in a real Devya source:** `source` must be a `www.devya.dev` page that answers 200 without a redirect. A proposal without one is dropped before the report is written and listed under "needs a source".
  - **No copied content:** nothing from a post, comment, video or transcript reaches a caption, card or reel. Questions are paraphrased, hooks are patterns.
  - **No competitor named or hinted at:** the draft step rejects any proposal containing a name from the competitor report's `subjects` or from a deny list in `seeds.json`, and the top-up rule "never name or hint at a competitor" still applies.
  - **No invented statistics:** listening counts ("asked in 9 threads") are signals for us, never figures in a post. Numbers in a post come from the day's Devya source only.
- `merge-days.mjs` and `render/validate.mjs` then run exactly as today; a day that fails is rejected with the rest of its draft. The six-day human window in git still applies, and the developer can still mark any day `"skip": true`.
- Days built from a proposal carry `"basis": "listening <date>: <signal>"`, so the measurement in section 12 can tell them apart.

### 9.5 What stays out of the repo

The repo is public, so, as with the dev.to queue, raw data stays in `~/.config/devya-social/listening/`: raw results (deleted after 30 days), the named gap file, and `runs.jsonl`. The Monid key lives in the macOS Keychain (service `monid-api-key`) and the YouTube key in its own item (service `youtube-data-api-key`). Both are read only by `listen.mjs`, never printed, logged or written to a file.

### 9.6 Without Monid

If the developer declines the Monid pilot, or a platform's switch is off, the run keeps working:
- Reddit questions come from WebSearch (`site:reddit.com …`) on a tool-limited session: titles and snippets only, no scores and no comment text, so fewer and weaker signals.
- YouTube is unchanged except that hooks come from titles and descriptions instead of transcripts.
- TikTok is dropped.

## 10. Guardrails (the wiring must enforce these)

- **Read-only, pinned.** `listen.mjs` calls only an allowlist of `sft` `/free/...` endpoints (and, if the free tier ends, only the per-call equivalents named in section 4, after the developer approves). No `discover` at run time, no per-result endpoints, nothing that sends, posts, calls, provisions or writes.
- **No Monid skill, CLI or MCP** in any Devya session (section 2).
- **Key scope.** A Monid key scoped to running and reading runs and endpoints, with an expiry, and no wallet, top-up or key-management scopes.
- **Budget.** Workspace budget control and run cap set in Monid before the first run (section 11); the code also stops at 60 Monid calls a week and on the first `BLOCKED`, 402 or 429.
- **Pacing.** At least 80 seconds between Monid calls (under 50 an hour); one run a week.
- **Prompt-injection safety.** Fetched text goes to a session with no tools, no MCP servers and no user settings, JSON-encoded inside a data block it is told never to obey, as in the dev.to drafter.
- **Data minimisation.** Author, username and profile fields are dropped at fetch time; reports hold paraphrases, counts and public thread links only.
- **No engagement.** No posting, commenting, voting, following or messaging anywhere, by code or by a browser seat.
- **Kill switch.** `~/.config/devya-social/listening/paused` stops every run; `ctl.sh pause`.

## 11. Monthly cost cap

| Item | Amount |
|---|---|
| Expected spend (free tier) | **$0 a month** |
| If the free tier ends, at per-call paid prices | under $0.40 a month |
| **Hard cap** (Monid workspace budget control, monthly window) | **$2 a month** |
| Per-run cap (Monid run cap) | $0.01 a call, which also blocks the flat-fee scrapers (their fees start at $0.04 a run) |
| Top-up | None while the free tier lasts. If it ends: the smallest top-up Monid allows (shown at checkout; unknown without an account), which is non-refundable |
| YouTube Data API | $0 (default quota) |

## 12. Success metrics and the decision rule

Measured weekly during the pilot, against the four weeks before it.

| Metric | How | Source |
|---|---|---|
| Follower growth | Weekly followers per network (LinkedIn page, Facebook page, Instagram). Lagging and confounded, so it is a check, not the deciding metric. | Each network's insights, logged with the 48 h post stats |
| Reel watch-through | Average watch time ÷ 10 s for each day's reel at 48 h, listening-sourced days against the other days of the same weeks | Instagram and Facebook Reels insights, LinkedIn video analytics |
| UTM sessions | GA4 sessions with `utm_medium=social`, per post, by `utm_campaign` slug, listening-sourced days against the rest (UTM tagging is already on every link) | GA4 |
| Pipeline health | Proposals per week that pass the gate; how many the top-up uses; Monid calls, spend, 404s and limits hit | The weekly report's run facts |

**Decision at week 4** (in line with `STRATEGY.md`, which acts only on a clear gap that holds):
- **Keep** if at least 3 proposals a week pass the gate and listening-sourced posts do no worse than the others on watch-through and UTM sessions per post.
- **Expand** (more seeds, or the YouTube topic picks into the plan by default) only on a 2× gap on either metric that holds for two weeks.
- **Stop** if fewer than half the proposals pass the gate, if Monid's free tier ends and paid calls would break the cap, or on any notice from a platform or from Monid.
- At this follower count four weeks is directional; if the result is unclear, extend to eight weeks rather than decide on noise.

## 13. What the developer must provide or decide

1. **Go or no-go on the pilot**, and a yes or no per platform: Reddit (high risk), TikTok (medium), YouTube transcripts (medium). Written on the wiring PR, so it is on record.
2. **Accept the terms risk** in section 6 for each platform switched on, knowing Monid's terms make Devya answerable for it.
3. **The Monid API key.** Create the account (a role address, since Meta and X receive the hashed email at sign-up), create a scoped key with an expiry, and store it with `security add-generic-password -U -s monid-api-key -a devya -w` so it never lands in shell history. Then set the workspace budget control ($2 a month) and run cap ($0.01). No top-up.
4. **Budget approval:** $0 expected, **$2 a month hard cap**.
5. **The YouTube Data API key:** the existing one, or a new one restricted to YouTube Data API v3, in the Keychain item `youtube-data-api-key`. The Devya Google login lives in the ceo seat's Chrome (Profile 2), so a browser step there belongs to that seat.
6. **Optional:** ask Monid in writing not to list Devya as a customer, and ask for deletion of inputs and results when the pilot ends.
7. **Later PRs:** the wiring in this repo (section 9.2, with tests), the top-up worker's fifth input, and the `devya-market-intel` change that reads the gap file. Each goes through review and CI like any change.
8. **CI gate:** Jenkins has no job for this repo; its PRs are gated by GitHub Actions (`quality`, `secrets-scan`) and `scripts/ci-local.sh`. Adding a Jenkins job is the developer's call.

## 14. Not in this change

Docs only: no code, no secrets, no account, no schedule, no posting, no messages to anyone. Monid's pages were read, never run.

## Sources (read 2026-12-12)

- Monid: [monid.ai](https://monid.ai), [SKILL.md](https://monid.ai/SKILL.md), [Free Social API](https://monid.ai/lp/free-social-api), [How it works](https://monid.ai/docs/guide/how-it-works), [Pricing](https://monid.ai/docs/guide/pricing), [docs index](https://monid.ai/docs/llms.txt), [Terms of Service](https://monid.ai/legal/terms), [Privacy Notice](https://monid.ai/legal/privacy), public catalog `https://api.monid.ai/public/v1/endpoints` and `/public/v1/tags`.
- Reddit: [User Agreement](https://redditinc.com/policies/user-agreement); [Reddit sues Perplexity, SerpApi, Oxylabs and AWMProxy (Search Engine Land, October 2025)](https://searchengineland.com/reddit-sues-perplexity-serpapi-scraping-google-463681); [Reddit's 2026 API changes (CPO Magazine)](https://www.cpomagazine.com/digital/reddits-2026-api-changes-what-enterprise-data-and-privacy-teams-need-to-know/).
- TikTok: [Terms of Service, other regions](https://www.tiktok.com/legal/page/row/terms-of-service/en); [Research API](https://developers.tiktok.com/products/research-api).
- YouTube: [Terms of Service](https://www.youtube.com/t/terms); [Data API quota costs](https://developers.google.com/youtube/v3/determine_quota_cost); [`captions.download`](https://developers.google.com/youtube/v3/docs/captions/download).
