# Changelog

## Unreleased

- Not to be confused with: give a brand words for something else that shares its name (a film, another company). A mention in a sentence with one of them is no longer counted. In Settings and through `create_brand` and `update_brand`
- A host can switch the audit's Search area off (`runtime.search`). Four basics stay in every audit: Googlebot or Bingbot blocked, noindex, no sitemap and no HTTPS
- The audit now covers search engines as well as AI. New checks: Googlebot or Bingbot blocked, noindex, canonical links, redirect chains, broken internal links, sitemap problems, duplicate and badly sized titles and descriptions, missing alt text, viewport, language, HTTPS and thin pages
- Two scores, AI and Search. The AI score is worked out as before, so existing scores do not change. The Audit page, `get_audit` and `get_fix_brief` can show one area at a time
- An audit reads up to 100 pages (was 25), follows links as well as the sitemap, finds a sitemap named only in robots.txt, and keeps what it has read if it runs out of time
- The plan shows website steps before the first run, with search problems as their own step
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
