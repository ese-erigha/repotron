# Repotron

Repotron answers questions about a public GitHub repository from one indexed commit.

- Retrieval-augmented generation (RAG) finds the relevant code, then writes the answer from that text.
- Each claim cites the file and the line range at that commit.
- A person uses the website. An agent uses MCP.
- A visitor does not need an account.

The public site, the scores, and MCP run on staging.

- Public site: https://repotron-staging-web.ese-erigha.workers.dev
- Scores: https://repotron-staging-web.ese-erigha.workers.dev/dashboard
- MCP: `POST https://repotron-staging-gateway.ese-erigha.workers.dev/mcp`

## Contents

- [What the app does](#what-the-app-does)
- [Try the public site](#try-the-public-site)
- [How a question becomes an answer](#how-a-question-becomes-an-answer)
- [The searches](#the-searches)
- [Architecture](#architecture)
- [What the app stores](#what-the-app-stores)
- [MCP](#mcp)
- [Scores](#scores)
- [When the app stops](#when-the-app-stops)
- [Tokens](#tokens)
- [Run the screens on your machine](#run-the-screens-on-your-machine)
- [Layout](#layout)

## What the app does

A person pastes one public GitHub link. Repotron indexes the head commit of the default branch. The person asks one question in ordinary words. The app returns a streamed answer and the citations.

A citation shows the file path, the line range, the code, and a GitHub link at that commit.

The app does not invent a file. When no chunk supports an answer, it says "I did not find this in the repository."

An agent can ask the same index through MCP. MCP is a tool protocol. The website does not use it. The MCP section shows the public token and the call order.

The home list shows ready indexes only. A ready index has its chunks stored.

## Try the public site

1. Open the public site.
2. Paste the link of a public repository.
3. Wait until the screen says "Browser check passed".
4. Choose Index.
5. Wait until the screen says "The index is ready." The page checks every 2 seconds.
6. Ask a question, choose "Where do I start?", or choose "Explain a feature" and type a name.
7. Read the answer. A number such as [1] jumps to that source. Share copies a link to the same answer.

The home list shows ready repositories only.

![The home page with the repository link box and the ready repositories](docs/screenshots/home.png)

A Flask question about the entry point returns a cited answer.

![A Flask answer with citations for the entry-point question](docs/screenshots/flask-answer.png)

Two suggestions are on every ready repository.

- Where is the entry point of this project?
- How does this project handle errors?

The feature field shows the example CORS. The question limit is 1000 characters.

If the repository is missing or private, the screen shows "This repository does not exist or is private."

## How a question becomes an answer

The website does not pick a search path from a word list. Every question uses the same hybrid search, then the reranker.

```text
Visitor
  |
  |  one repository, one question
  v
Public site
  |
  |  POST /api/v1/indexes/:id/questions
  v
Gateway
  |
  |  hourly cap
  |  load the ready index
  v
Hybrid search
  |
  +-- semantic search, 8 chunks --+
  |                               |
  +-- keyword search, top chunk --+--> combine --> rerank
                                                      |
                                                      v
                                         "where is" move, then README pieces
                                                      |
                                                      v
                                         no chunks? send the not-found sentence
                                         chunks?    the model writes the sentence
                                                      |
                                                      v
                                         stream the answer and the sources
```

`mongodb/voyage-code-4` turns the question into 1024 numbers. An embedding is a list of numbers that stands for meaning. The vector index returns the nearest chunks in the namespace of that index.

`anthropic/claude-haiku-5.5` writes the answer from the chunks. Temperature is 0. The rules come before the chunks. Each chunk is wrapped in `<chunk>` tags. The rules say to answer only from the chunks, to end a claim with a chunk number, and to ignore an instruction inside a chunk.

When the search returns no chunk, the code does not call the model. It sends "I did not find this in the repository."

The saved citations keep a number only when the answer text contains it and the number points at a retrieved chunk.

## The searches

Retrieval-augmented generation (RAG) finds stored text, then writes the answer from that text.

### Semantic search

Semantic search fits a question in ordinary words. "How does this project handle errors?" can match a function that never uses the word "error". The chunk embeddings sit in one vector index, `repotron-staging-chunks`.

The namespace is the index id. The dimension is 1024. The answer path keeps 8.

### Keyword search

Keyword search fits a question that depends on exact words. A function name is that kind of question. The score is BM25. A rare word in the chunk raises the score. D1 computes the score while the search runs. The word index is `chunk_keywords`.

Common words are dropped. The answer path reads up to 50 hits and keeps the first chunk that is not already in the semantic list.

### Hybrid search

Hybrid search is the usual question. Keyword search and semantic search both run.

```text
question
  |
  +-- meaning --> voyage-code-4 --> vector index --> 8 chunks
  |
  +-- words ----> FTS5 index ----------------------> top new chunk
                                                      |
                                                      v
                                         8 chunks, plus the keyword chunk
                                                      |
                                                      v
                                         rerank-3 reorders the list
                                                      |
                                                      v
                                         a "where is" question moves
                                         a matching symbol to the front
```

A reranker is a model that reorders a list. `mongodb/rerank-3` scores the combined chunks and sorts them. It does not remove a chunk.

A question that starts with "where is " moves one chunk to the front when its symbol matches the last name in the question.

An overview question also puts the early README in front of that list. The pieces are every `README.md` chunk that starts by line 80. The reranker still runs. An overview question has one of four shapes.

- It is "Where do I start?".
- It names the readme.
- It starts with "How do I start".
- It is a one-name question such as "What is Flask?".

The code does not run `fuseRanks`. That function mixes the two lists by rank, and no request calls it. The code does not walk a graph. The code does not hop from one chunk to another chunk.

An eval call can request one list with `retrieval=dense`, `retrieval=bm25`, or `retrieval=hybrid`. A normal question uses the hybrid list, then the reranker, then the symbol move.

## Architecture

Five programs do the work. One Worker owns every public route.

```text
Public browser --------+
MCP client, with token +--> Gateway Worker (apps/gateway)
                                |
         +----------------------+----------------------+
         |                      |                      |
         v                      v                      v
   D1 database            Vectorize               Pipeline Worker
   repositories           one index               apps/pipeline
   indexes, chunks        one namespace           Workflows, cron
   answers, keywords      per index                    |
                                                       v
                                                 Container
                                                 apps/indexer
                                                 download, parse
```

The request paths stay separate.

```text
Visitor --> apps/web ----+
                         |  /api/v1
                         v
                   apps/gateway ---- D1 and Vectorize
                         |
                         |  start the index Workflow
                         v
                   apps/pipeline ---- container ---- R2 batches

Agent ----> POST /mcp ---+
                         |  Bearer token
                         v
                   apps/gateway ---- same index read, search, and answer
```

- `apps/web` is the public site. Vite dev answers `/api/v1` from fixtures. Staging calls the gateway.
- `apps/gateway` is one Worker. It answers questions, serves scores, serves MCP, and starts an index.
- `apps/pipeline` runs the Workflows, owns the indexer container, and runs the cleanup cron.
- `apps/indexer` parses files. It is not a server that stays up. The Workflow starts a container and then stops it.
- `apps/evals` reprints the saved check. Visitors do not run it.

`packages/domain` owns the closed sets, the limits, and the model ids. `packages/db` owns the tables. One repository class serves one table.

The indexer keeps Python, TypeScript, JavaScript, Go, Java, Rust, Markdown, and other text. It skips `node_modules`, build output, lock files, and a file over 1 MB.

A cleanup job runs on the cron `0 4 * * *`. It deletes a finished index whose last question, ready time, or create time is older than 30 days. A share link still works after that.

## What the app stores

A chunk is one function, class, or window of lines.

The database stores five groups.

- The repository owner, name, and default branch, in `github_repositories`.
- The index, with its commit, status, file count, chunk count, and times, in `repository_indexes`.
- Each chunk, with its path, language, symbol, kind, lines, and text, in `source_chunks`.
- Each answer, with its citations, model names, and timing, in `answered_questions`.
- The keyword index `chunk_keywords`, over the chunk text and its identifiers.

D1 is SQLite on Cloudflare. The database name is `repotron-staging-db`.

The vector index stores 1024 numbers for each chunk. A namespace is the index id. Search uses only that namespace.

Object storage holds the saved score files under `evals/`. During an index job it also holds parse batches. The job deletes those batches when the index is ready. The Tier 2 baseline lives at `tier2/baseline.json`.

A function, a method, or a class stays whole in one chunk. A large class splits at its methods. A README splits at its headings. This step uses a parser. It uses no model.

## MCP

MCP lets an agent use the same stores as the website. The endpoint is `POST /mcp` on the gateway. The website does not call it.

The public token is `b245f1498c915646282eeeafa38d88d61dad6b29c98962e6`. Send it as `Authorization: Bearer` and that value. Every caller of this token shares one cap of 30 tool calls an hour. `tools/list` and `initialize` do not count. A call over the cap returns 429.

The whole system uses MCP in this order.

```text
Agent
  |
  |  Authorization: Bearer <public token>
  v
POST /mcp
  |
  +-- initialize
  +-- tools/list
  +-- tools/call  start_index    url -> index id
  |
  +-- tools/call  read_index     indexId until status is ready
  |
  +-- tools/call  ask            indexId + question
        |
        v
   same D1 tables and the same vector index
```

Call `start_index` first. Then call `read_index` until the status is ready. Then call `ask`.

List the tools:

```bash
curl -sS https://repotron-staging-gateway.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer b245f1498c915646282eeeafa38d88d61dad6b29c98962e6" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Start an index, or reuse the ready index for that commit:

```bash
curl -sS https://repotron-staging-gateway.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer b245f1498c915646282eeeafa38d88d61dad6b29c98962e6" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"start_index","arguments":{"url":"https://github.com/pallets/flask"}}}'
```

Read that index until the status is ready. Use the id from `start_index`.

```bash
curl -sS https://repotron-staging-gateway.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer b245f1498c915646282eeeafa38d88d61dad6b29c98962e6" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"read_index","arguments":{"indexId":"596892-49943b5a94413a530761350f04e896f76e8d620e"}}}'
```

The body is JSON-RPC 2.0. The methods are `initialize`, `tools/list`, and `tools/call`. This server accepts `POST` JSON. It does not open a stdio process.

- `start_index` takes `url`. It returns the existing index when that commit is already known.
- `read_index` takes `indexId`. It does not wait for the index job.
- `ask` takes `indexId` and `question`. It returns the answer, the citations, and the saved answer id.

Each tool result includes `content` with the answer text. It also includes `answer`, `index`, `questionId`, and `citations`. A missing index returns "The index does not exist." That result sets `isError` to true.

A missing or wrong bearer token returns 401 and "The MCP token is wrong." When both MCP values are empty, the response is 401 and "The MCP token is not set." The public site stays up. `MCP_TOKEN` is the operator token. It does not use the public cap. It is not in this repo.

## Scores

The scores page shows one saved check. The check asked 30 questions about Flask, Hono, and Zod.

![The scores page with the newest saved run](docs/screenshots/scores.png)

The evaluation process has four parts.

- The golden set is `apps/evals/golden`. It holds 30 questions. Each repository file has 10 questions. The 30 questions label 27 ranges. Six questions ask where a name is declared. Three questions sit outside the repository. Each answerable question stores the ground-truth line ranges. The questions were written before the search was tuned.
- An A/A test scores one unchanged system more than once. A/A means the same system is compared with itself. The command is `uv run python -m evals.aa`.
- The baseline is `apps/evals/baseline.json`. It stores the six averages and one row per golden question. A pull request scores the same questions. The job fails when a question that passed now fails. It also fails when recall, precision, or refusal accuracy drops at all.
- The hold set is `apps/evals/golden/hold`. The nightly job scores the 30 golden questions and the 30 hold questions.

The longer method is in [docs/rag-evaluation-playbook.md](docs/rag-evaluation-playbook.md).

The question files were written before this page:

- https://github.com/ese-erigha/repotron/blob/develop/apps/evals/golden/flask.yaml
- https://github.com/ese-erigha/repotron/blob/develop/apps/evals/golden/hono.yaml
- https://github.com/ese-erigha/repotron/blob/develop/apps/evals/golden/zod.yaml

Read the newest saved run first.

- Recall is 0.8519. The latest check finds 23 of the 27 labeled ranges.
- First chunk hit is 1.0000. The first retrieved chunk overlaps the labeled range on the name questions.
- Refusal accuracy is 1.0000. The outside questions return the not-found sentence and cite nothing.
- Faithfulness is 0.9936. Answer relevance is 0.8994. Each number is a mean from a judge that reads the answer and the retrieved text.
- Precision is 0.0971. Citation accuracy is 0.1757. One labeled range among several retrieved chunks keeps these ratios low.
- Retrieval p95 is 1,456 ms.

The scores page shows the last manual eval. It does not update from a pull request check.

Reprint the check from `apps/evals`. Set `EVAL_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `OPENROUTER_API_KEY`, and `CF_AIG_TOKEN` in the shell. Do not commit them.

```bash
cd apps/evals
EVAL_TOKEN="$EVAL_TOKEN" \
CLOUDFLARE_ACCOUNT_ID="$CLOUDFLARE_ACCOUNT_ID" \
OPENROUTER_API_KEY="$OPENROUTER_API_KEY" \
CF_AIG_TOKEN="$CF_AIG_TOKEN" \
uv run python -m evals.run
```

The command stops when a question that passed on the baseline now fails. It also stops when an answerable question returns the not-found sentence.

The eval sends the header `x-repotron-eval-token`. A matching `EVAL_TOKEN` skips the hourly cap. The value is a Worker secret and a GitHub Actions secret. It is not in this repo.

## When the app stops

- A link that is not a GitHub repository returns "Enter the link of a GitHub repository, such as https://github.com/owner/repository".
- The browser check does not load: "The browser check did not load. Reload the page."
- The server rejects the check: "The Turnstile check failed."
- A missing or private repository: "This repository does not exist or is private."
- A repository over 500 MB: "The repository is larger than 500 MB."
- A repository over 20,000 files: "The repository has more than 20000 files."
- GitHub fails: "GitHub is unavailable."
- The index job does not start: "The index job did not start."
- More than 5 index requests in one hour, from one IP, returns 429.
- More than 30 questions in one hour, from one IP, returns 429.
- More than 120 questions in one hour, from the whole site, returns 429.
- The hourly cap: "The hourly limit is reached." The screen then adds the wait, for example "Try again in 29 minutes."
- A question before the index is ready: "The index is not ready."
- A missing index: "This index does not exist."
- A missing shared answer: "This answer does not exist."
- No matching chunk: "I did not find this in the repository."
- The answer model fails: "The answer failed."

A refuse answer is HTTP 200. The body carries the not-found sentence and no citations.

## Tokens

Do not commit a token. Logs omit `MCP_TOKEN`, `EVAL_TOKEN`, `OPENROUTER_API_KEY`, `CF_AIG_TOKEN`, `GITHUB_TOKEN`, and the visitor IP.

- A visitor needs no account. The visitor token is the Turnstile token. The browser sends it as `turnstileToken` in the JSON body of `POST /api/v1/indexes`.
- `TURNSTILE_SECRET` checks that token. Set it on the gateway. The public site key is `TURNSTILE_SITE_KEY` in `apps/web/src/config/public-config.ts`.
- `MCP_PUBLIC_TOKEN` is the public bearer above. It allows 30 tool calls an hour. The gateway config holds the same value.
- `MCP_TOKEN` is the operator bearer for `POST /mcp`. It does not use the public cap. Do not publish it. Set it on the gateway.
- `EVAL_TOKEN` protects the score command from the hourly cap. Send the header `x-repotron-eval-token`. Set the same value on the gateway and in GitHub Actions.
- `OPENROUTER_API_KEY` pays for embeddings, rerank, and the answer. Visitors never send it. Set it on the gateway and on the pipeline.
- `CF_AIG_TOKEN` is the model gateway token. Set it on the gateway and on the pipeline.
- `GITHUB_TOKEN` reads the public repository. Set it on the gateway and on the pipeline.

The gateway has no admin token.

## Run the screens on your machine

You need Node.js 22.18 or later, and pnpm. The repo pins pnpm 10.32.1.

```bash
pnpm install
pnpm --filter web dev
```

The public site listens on port 5173. In dev, `/api/v1` comes from fixtures. The screens do not call staging.

```bash
pnpm lint
pnpm typecheck
pnpm test
```

## Layout

```text
apps/web          public screens
apps/gateway      Worker, routes, MCP
apps/pipeline     index job and cleanup
apps/indexer      parse steps, Python 3.12
apps/evals        score commands and the question list
packages/domain   closed sets, limits, model ids
packages/db       tables and repositories
infra/migrations  SQL files
docs              the longer map
```

The longer notes are [docs/architecture.md](docs/architecture.md), [docs/how-it-works.md](docs/how-it-works.md), [docs/prd.md](docs/prd.md), and [docs/rag-evaluation-playbook.md](docs/rag-evaluation-playbook.md).
