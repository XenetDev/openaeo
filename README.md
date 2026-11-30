# OpenAEO

See what AI says about your brand, and what to fix so it recommends you.

OpenAEO asks Claude, ChatGPT and other AI engines the questions your buyers ask, records who they recommend and which sites they cite, and audits your website for the things that stop AI from reading it. It runs on your own computer, on the AI subscriptions or API keys you already have. There is no account and nothing is sent to us.

## Install

macOS and Linux:

```sh
curl -fsSL https://openaeo.io/install | sh
```

Then run:

```sh
openaeo
```

The dashboard opens in your browser. Enter your website, confirm your brand and competitors, connect an engine, and the first run starts.

## What it does

- **Answers.** Every answer from every engine, word for word, with the sites it relied on.
- **Visibility.** How often you are named, in what position, and how often your own site is cited, tracked over time.
- **Brand check.** Every run also asks each engine what your company is and does, then shows whether it knows you, what it relied on and any doubts it raised.
- **Plan.** Concrete steps to get recommended, built from your own results: facts to fix, questions to answer, profiles to check and sites to get mentioned on. Tick them off as you go.
- **Sentiment.** Whether each engine talks about you positively, neutrally or negatively, as a 0 to 100 score with a trend.
- **Tags.** Group questions by topic, then filter questions, answers and the report by tag.
- **Export.** Download every answer from a run as a CSV file.
- **Competitors and sources.** Who gets recommended beside you, and which outside sites the engines trust.
- **Opportunities.** Questions where a competitor is named and you are not.
- **Country.** Choose the country your buyers are in, and a city if you only serve one area. Engines that accept a location are told it, and every question is asked as someone there would ask it.
- **Audit.** Checks your pages the way an AI crawler reads them: robots rules for AI bots, content without JavaScript, structured data, direct answers and more. Each finding comes with a fix.
- **Ask Aeo.** A built-in analyst that answers from your runs and audit, reads the pages you point it at, shows each step it takes and keeps your chats.

## Engines

| Engine         | How it connects                                                             |
| -------------- | --------------------------------------------------------------------------- |
| Claude         | Claude Code subscription on this computer, or an Anthropic API key          |
| ChatGPT        | Codex subscription on this computer, an OpenAI API key, or a DataForSEO key |
| Grok           | xAI API key                                                                 |
| Gemini         | Google API key, or a DataForSEO key                                         |
| Perplexity     | Perplexity API key                                                          |
| Google AI Mode | DataForSEO key                                                              |

Each engine is asked with web search turned on. Results are close to, but not identical to, the consumer apps, which add their own memory and personalisation.

### Answers from the real interfaces (optional)

An API answer and the answer a person gets in the chat window are not the same thing. The models, the searches they run and the pages they cite can all differ. If you add a [DataForSEO](https://dataforseo.com) key, OpenAEO collects ChatGPT and Gemini answers from their web interfaces instead of their APIs, and adds Google AI Mode as an engine.

- **What you get.** The answer as the interface showed it, the pages it cited and, for ChatGPT, the pages it searched.
- **What it is not.** Collection is logged out and not personalised, so it is still not what a signed-in person with chat history sees.
- **Getting the key.** Create a DataForSEO account, open [API access](https://app.dataforseo.com/api-access) and copy the key. Paste it under Settings, API keys, DataForSEO. A `login:password` pair works too.
- **Cost.** About $0.004 per answer, paid to DataForSEO from your own balance. OpenAEO adds nothing on top.
- **Location.** Answers are collected for the brand's country. A brand with no country, or a country DataForSEO does not cover, is collected for the United States.
- **Without a key.** Nothing changes. Claude, Grok and Perplexity always use their own APIs or your subscription.

While a DataForSEO key is set, ChatGPT through Codex is not asked, so ChatGPT is not counted twice.

## Command line

```
openaeo                 Open the dashboard in your browser
openaeo run             Run all active prompts now and print a report
openaeo audit [url]     Check a website against AEO rules and print the findings
openaeo status          Show projects and which AI engines are available
openaeo mcp             Run the connection your AI agent uses

--project <name>        Project to run (default: the first one)
--json                  Print the report as JSON
--no-open               Start the dashboard without opening a browser
--port <number>         Port for the dashboard (default: 4747)
```

## Use it from your AI agent

OpenAEO exposes its reports and audit findings over MCP, so Claude Code or Codex can read them and fix problems in your site's code:

```sh
claude mcp add openaeo --scope user -- openaeo mcp
codex mcp add openaeo -- openaeo mcp
```

See [plugins/openaeo](plugins/openaeo/README.md) for the tools, and for six ready-made skills that teach an agent to work through your plan: review visibility, fix the website, plan pages, fix profiles and prepare outreach.

## Your data

Everything is stored in `~/.openaeo` on your computer. Your questions go to the AI engines you connect, and the audit reads your public website. API keys stay on your computer.

## Install count

To know how many people use OpenAEO, the app can send one small message a day while the dashboard is open: a random id made on your computer, the app's version, and whether you are on macOS or Linux, on Intel or ARM. That is all. It never sends your brands, websites, questions, answers, keys or anything you type, and the id is not linked to you.

The message goes to `https://openaeo.io/api/telemetry/install`, and the app says so the first time it runs.

Turn it off for good with either of these:

```sh
export OPENAEO_TELEMETRY=off
export DO_NOT_TRACK=1
```

The code is in [`apps/local/src/install-ping.ts`](apps/local/src/install-ping.ts).

## Repository layout

```
packages/engine     Asking engines, matching mentions, scoring, auditing. No storage, no server.
apps/local          The app: command line, local server, SQLite store and the web dashboard.
deploy/installer    The install script and its test.
plugins/openaeo     MCP documentation and agent skills.
```

## Development

Requires [Bun](https://bun.sh).

```sh
bun install
bun run lint
bun run typecheck
bun run test

cd apps/local
bun run build:web       # build the dashboard
bun run dev             # run the app from source
bun run build           # compile the single binary to dist/openaeo
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/architecture.md](docs/architecture.md).

## Licence

MIT, see [LICENSE](LICENSE). Some dashboard components are affectUI Pro files under their own licence; see [LICENSE-NOTES.md](LICENSE-NOTES.md).
