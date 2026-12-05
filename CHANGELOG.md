# Changelog

## Unreleased

- Bars in lists such as By engine and Most cited sites sit on a muted track, so a row at zero shows an empty bar instead of a gap

## 0.2.0

- The Overview has three tabs: Summary, Breakdown and What AI says about you. On Summary, four headline cards (Visibility score, Named in, Recommended in, Your site cited in) pick what the chart and the By engine card show, and each shows its change against the last run
- Brand facts check: every run asks each engine about the brand by name (what it is, what it costs, how it compares with its top competitor and who it suits) and checks the answers against the brand's own website. Wrong facts are listed with the page each most likely came from, along with other businesses the engines confuse the brand with, and the plan gains a step to correct them
- Recommended, not only named: a run reads every answer for the businesses it puts forward as a choice, in order. Overview shows how often the brand is recommended, how often it comes first and its share of all recommendations, and each answer lists who it recommends
- A reason for every question the brand is not recommended for: open ground, not in the running, cited but not picked, or named but not picked. Opportunities shows them with a count per reason, and the plan takes a step from each, biggest first
- Competitors found in the answers: businesses recommended in two or more answers that are not tracked are offered on the Competitors page and by `find_competitors`, which now works even when no AI engine can suggest any
- Question types and wording: every question has a type (best, persona, alternatives, versus, price or how to) and is labelled as category words or buyer words. Suggested questions come back as a set mix of both, and the report splits results by each
- Cited pages: Sources lists the exact pages the engines cited, each with a type (directory, price guide, comparison, forum, video, business page or article) and whose it is. Each lost question shows its top cited pages next to the brand's closest page
- Before and after: Runs compares any two finished runs on the questions both asked, and keeps a dated log of fixes. Marking a plan step done adds an entry
- The audit flags a sitemap where most pages share one last-modified time, pages of the site that the latest answers cite but that are gone, and a pricing page with no price in its text, in any currency
- The audit respects links marked nofollow and paths that robots.txt disallows, and does not score pages marked noindex
- New tools `get_run_comparison` and `log_fix`. `list_sources` can list pages with `by: "page"`, `get_opportunities` gives the reason and the cited pages for each lost question, and `suggest_questions` tells the agent what mix to write when no engine is ready
- A host can have buying questions asked several times per engine, with Answers showing how often the brand was named across them, and can name engines that answer each question once and are left out of the brand check
- Not to be confused with: give a brand words for something else that shares its name (a film, another company). A mention in a sentence with one of them is no longer counted. In Settings and through `create_brand` and `update_brand`
- The audit also checks that Googlebot and Bingbot are allowed in, and for noindex pages, a missing sitemap and a site without HTTPS
- An audit reads up to 100 pages (was 25), follows links as well as the sitemap, finds a sitemap named only in robots.txt, and keeps what it has read if it runs out of time
- The plan shows the website step before the first run
- The Audit badge in the sidebar counts critical and warning problems only
- A host can add its own checks to the audit, in their own area with its own score, and choose which areas a workspace sees
- A host can add pages of its own to the sidebar, under their own heading
- The sidebar has Overview and Ask Aeo at the top, then Plan and Audit under Improve, above Results and Tracking
- The audit tests for a firewall that turns away AI crawlers robots.txt allows: it asks for the home page again under each crawler's name and reports the ones refused, in one finding. The test request says it is OpenAEO's. Local addresses are not tested
- New skill `aeo-fact-check`: an agent checks the prices, plans, features and company facts AI states against the brand's own website, traces each wrong one to the page it came from and says how to fix it
- New tool `get_brand_answers`: in full, what each engine said when asked what the brand is and does. `list_answers` can filter by words in the answer (`search`)
- Recommended or only mentioned: the check that labels tone now also says whether an answer puts your brand forward as a choice or just names it, in the same request. Overview shows how many answers recommend you, each answer says which it is, and it is in the printed report, the CSV export (new `recommended` column after `sentiment`), `get_report` and `list_answers`
- Every page loads with a skeleton in its own layout, instead of the same full-width bars
- Stopping a run works even when the process that started it is gone, and a run that was stopped elsewhere stops asking
- A host can give runs a time limit and ask more questions at once on larger runs
- An answer that an engine rate-limits waits before it is asked again, and gets one more try
- Ask Aeo looks things up before it answers: it reads a link you paste or a page on any site, searches the full text of your stored answers, and reads a competitor's detail, the audit findings and the cited pages. Each lookup shows as a step while it happens and stays under the answer
- Ask Aeo chats are saved per brand, with a list of past chats to reopen or delete
- The sidebar starts folded on Runs
- Answers from the real interfaces: with a DataForSEO key, ChatGPT and Gemini answers are collected from their web interfaces instead of their APIs, and Google AI Mode is a new engine. Optional, about $0.004 per answer paid to DataForSEO. Without a key nothing changes
- Settings shows how each engine's answers are collected
- Brands have a country, required during setup, with an optional city. The country is guessed from the computer's time zone
- ChatGPT, Claude, Grok and Perplexity are told the brand's country and city on their web search, as well as in the question. Gemini's API has no such setting
- Agents can set a brand's country through `create_brand` and `update_brand`

## 0.1.0

First public release.

- Ask Claude and ChatGPT through the subscriptions on your computer, and OpenAI, Anthropic, xAI, Gemini and Perplexity through API keys
- Visibility score, mention rate, position and citations, tracked over time
- Brand check on every run: what each engine knows about you, its sources and its doubts
- A plan of concrete steps to get recommended, built from your results, with progress
- Sentiment score, overall and per engine, with a trend
- A location per brand, so every question is asked as a buyer there would ask it
- An anonymous, optional install count, described in the README and off until its address is set
- Tags on questions, with filtering, and a CSV export of answers
- Answers, Sources, Competitors and Opportunities pages
- Website audit with fixes and a brief for your AI agent
- Ask Aeo, an analyst that answers from your own data
- Command line and MCP server
