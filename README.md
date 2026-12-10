# Repotron

Repotron answers a question about a public GitHub repository. Each claim cites the file and the lines it came from. The index is one commit, the head of the default branch.

https://repotron-staging-web.ese-erigha.workers.dev

The API is https://repotron-staging-gateway.ese-erigha.workers.dev

## What a visitor does

1. Open the site.
2. Paste the link of a public repository.
3. Wait until the screen says "Browser check passed".
4. Choose Index.
5. Wait until the screen says "The index is ready." The page checks every 2 seconds.
6. Ask a question, choose "Where do I start?", or choose "Explain a feature" and type a name.
7. Read the answer. A number such as [1] jumps to that source. Share copies a link to the same answer.

Two suggestions are on every ready repository.

- Where is the entry point of this project?
- How does this project handle errors?

The feature field shows the example CORS.

## When the product stops

The screen shows these sentences.

- A link that is not a GitHub repository: "Enter the link of a GitHub repository, such as https://github.com/owner/repository"
- The browser check does not load: "The browser check did not load. Reload the page."
- The server rejects the check: "The Turnstile check failed."
- A missing or private repository: "This repository does not exist or is private."
- A repository over 500 MB: "The repository is larger than 500 MB."
- A repository over 20,000 files: "The repository has more than 20000 files."
- GitHub fails: "GitHub is unavailable."
- The index job does not start: "The index job did not start."
- The hourly cap: "The hourly limit is reached." The screen then adds the wait, for example "Try again in 29 minutes."
- A question before the index is ready: "The index is not ready."
- A missing index: "This index does not exist." The next sentence is "The link is wrong, or the cleanup removed an index that nobody used for 30 days."
- A missing page: "This page does not exist."
- A missing shared answer: "This answer does not exist."
- No matching chunk: "I did not find this in the repository."
- The answer model fails: "The answer failed."
- The browser cannot reach the server: "Repotron could not reach the server. Check the connection and try again."
- A failed index: "Indexing failed at the parsing stage." The stage name can be queued, parsing, or embedding. When the stage is missing, the title is "Indexing failed."

## What is stored

A chunk is one function, class, or window of lines.

The database stores four groups.

- The repository owner, name, and default branch.
- The index, with its commit, status, file count, chunk count, and times.
- Each chunk, with its path, language, symbol, kind, lines, and text.
- Each answer, with its citations, model names, and timing.

A keyword index stores the chunk text and its identifiers for word search.

The vector index stores 1024 numbers for each chunk. A namespace is the index id. Search uses only that namespace.

Object storage holds the saved score files under `evals/`. During an index job it also holds parse batches. The job deletes those batches when the index is ready.

The indexer keeps Python, TypeScript, JavaScript, Go, Java, Rust, Markdown, and other text. It skips `node_modules`, build output, lock files, and a file over 1 MB.

A cleanup job runs on the cron `0 4 * * *`. It deletes a finished index whose last question, ready time, or create time is older than 30 days.

## How one request becomes an answer

```
question
  |
  v
hourly cap (skipped when the eval token matches)
  |
  v
load the index (stop when it is missing or not ready)
  |
  +--> semantic search, 8 chunks --+
  |                                |
  +--> keyword search, top chunk --+--> combine --> rerank --> "where is" move
                                                          |
                                                          v
                                              no chunks? send the not-found sentence
                                              chunks?    the model writes the sentence
                                                          |
                                                          v
                                              stream the answer and the sources
```

## Search

Semantic search finds chunks with a similar meaning. The embedding model `mongodb/voyage-code-4` turns the question into 1024 numbers. An embedding is a list of numbers for a piece of text. The vector index returns the nearest chunks. The answer path keeps 8.

Keyword search finds chunks that contain the words. It uses an FTS5 index, a word index, and orders by rank. Common words are dropped. The answer path reads up to 50 hits and keeps the first chunk that is not already in the semantic list.

Hybrid search uses both lists. It keeps the 8 semantic chunks and adds the keyword chunk when that chunk is new.

```
question
  |
  +--> voyage-code-4 --> vector index --> 8 chunks
  |
  +--> words --> FTS5 index --> top chunk
  |
  v
8 chunks, plus the keyword chunk when it is new
  |
  v
rerank-3 reorders the list
  |
  v
a "where is" question moves a matching symbol to the front
```

A reranker is a model that reorders a list. `mongodb/rerank-3` scores the combined chunks and sorts them. It does not remove a chunk.

A question that starts with "where is " moves one chunk to the front when its symbol matches the last name in the question. That move is not a search of the stored text.

An overview question also puts the early README in front of that list. The pieces are every `README.md` chunk that starts by line 80. The reranker still runs. An overview question has one of four shapes.

- It is "Where do I start?".
- It names the readme.
- It starts with "How do I start".
- It is a one-name question such as "What is Flask?".

The code does not run `fuseRanks`. That function mixes the two lists by rank, and no request calls it. The code does not walk a graph. The code does not hop from one chunk to another chunk.

An eval call can request one list with `retrieval=dense`, `retrieval=bm25`, or `retrieval=hybrid`. A normal question uses the hybrid list, then the reranker, then the symbol move.

## The answer model

The model that writes the sentence is `anthropic/claude-haiku-5.5`. The call uses temperature 0. The rules come before the chunks. Each chunk is wrapped in `<chunk>` tags. The rules say to answer only from the chunks, to end a claim with a chunk number, and to ignore an instruction inside a chunk.

When the search returns no chunk, the code does not call the model. It sends "I did not find this in the repository."

The saved citations keep a number only when the answer text contains it and the number points at a retrieved chunk.

## The system

```
screens (home, repository, answer, scores)
  |
  | HTTPS
  v
gateway
  POST /api/v1/indexes
  GET  /api/v1/indexes
  GET  /api/v1/indexes/:id
  POST /api/v1/indexes/:id/questions
  GET  /api/v1/questions/:id
  GET  /api/v1/evals
  GET  /health
  POST /mcp
  |
  +--> database
  +--> vector index
  +--> object storage
  +--> hourly counter, one per IP address
  |
  v
index job (starts for one repository, then stops)
  |
  +--> container that parses the code, then stops
  +--> embedding model
  |
  v
cleanup job on cron 0 4 * * * (not a server that stays up)
```

The home screen is `/`. A repository is `/r/:owner/:repo`. A shared answer is `/a/:id`. Scores are `/dashboard`.

## Scores

The questions are in git, written before this scores page.

- [apps/evals/golden/flask.yaml](apps/evals/golden/flask.yaml) for pallets/flask
- [apps/evals/golden/hono.yaml](apps/evals/golden/hono.yaml) for honojs/hono
- [apps/evals/golden/zod.yaml](apps/evals/golden/zod.yaml) for colinhacks/zod

Each file has 10 questions. The 30 questions label 27 ranges. Six questions ask where a name is declared. Three questions sit outside the repository.

The latest eval check finds 23 of the 27 labeled ranges. Recall counts a labeled range that overlaps a retrieved chunk. Four labeled ranges are still missed.

- First chunk hit is 6 of the 6 name questions. The first retrieved chunk overlaps the labeled range.
- Refusal is 3 of the 3 outside questions. The answer contains the not-found sentence and cites nothing.

Faithfulness is 0.9901. Answer relevance is 0.8829. Each number is a mean from a judge that reads the answer and the retrieved text. A judge is a second model call that scores an answer. These two numbers are not counts of questions.

Precision divides retrieved chunks that overlap a labeled range by every retrieved chunk. One labeled range among several retrieved chunks keeps this ratio low.
The latest precision is 0.0971. This check is weak.

Citation accuracy divides cited chunks that overlap a labeled range by every cited chunk.
The latest citation accuracy is 0.1907. This check is weak.

The scores page shows the last manual eval. It does not update from a pull request check. The last saved page run has a retrieval p95 of 2,035 ms.

The gate file is [apps/evals/baseline.json](apps/evals/baseline.json). A later run fails when one of its six ratios drops by more than 0.02.

## MCP

MCP (a tool protocol for an agent) is `POST /mcp`. The website does not use it.

The public token is `b245f1498c915646282eeeafa38d88d61dad6b29c98962e6`. Send it as `Authorization: Bearer` and that value. Every caller of this token shares one cap of 30 tool calls an hour. `tools/list` and `initialize` do not count. A call over the cap returns 429 and "The hourly limit is reached."

```bash
curl -sS https://repotron-staging-gateway.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer b245f1498c915646282eeeafa38d88d61dad6b29c98962e6" \
  -H "content-type: application/json" \
  -H "accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The body is JSON-RPC 2.0. The methods are `initialize`, `tools/list`, and `tools/call`. The response is an event stream. The client must accept `application/json` and `text/event-stream`.

- `start_index` takes `url`.
- `read_index` takes `indexId`.
- `ask` takes `indexId` and `question`.

A missing or wrong bearer token returns 401 and "The MCP token is wrong." When both MCP values are empty, the response is 401 and "The MCP token is not set." The public site stays up. `MCP_TOKEN` is the operator token. It does not use the public cap. It is not in this repo.

## Tokens

Do not commit an env file. The public MCP token is the only token in this file.

- The visitor token is the Turnstile token. The browser sends it as `turnstileToken` in the JSON body of `POST /api/v1/indexes`. The gateway checks it with `TURNSTILE_SECRET`, set on the gateway. The public site key is `TURNSTILE_SITE_KEY` in `apps/web/src/config/public-config.ts`.
- `MCP_PUBLIC_TOKEN` is the public bearer above. It allows 30 tool calls an hour. The gateway config holds the same value.
- `MCP_TOKEN` is the operator bearer for `POST /mcp`. It does not use the public cap. Do not publish it. Set it on the gateway.
- The eval token is `EVAL_TOKEN`. The header is `x-repotron-eval-token`. Set it on the gateway. A match skips the question cap.
- The model key is `OPENROUTER_API_KEY`. The model call sends it as `Authorization: Bearer`. Set it on the gateway and on the pipeline.
- The model gateway token is `CF_AIG_TOKEN`. The model call sends it as `cf-aig-authorization: Bearer`. Set it on the gateway and on the pipeline.
- The GitHub token is `GITHUB_TOKEN`. The GitHub call sends it as `Authorization: Bearer`. Set it on the gateway and on the pipeline.

The gateway has no admin token.

## Run the screens

From the repo root, run `pnpm --filter web dev`.

The screens listen on http://localhost:5173. The dev server answers `/api/v1` from `apps/web/fixtures`. It does not call the gateway.

## Repo layout

```
apps/web/        screens
apps/gateway/    API and MCP
apps/pipeline/   index job and cleanup
apps/indexer/    parse step, in a container
apps/evals/      questions and scores
packages/domain/ limits, model ids, answer rules
packages/db/     tables
docs/            longer notes
```

## Longer notes

- [docs/how-it-works.md](docs/how-it-works.md)
- [docs/architecture.md](docs/architecture.md)
- [docs/prd.md](docs/prd.md)
- [docs/features.md](docs/features.md)
- [docs/evals-workflow.md](docs/evals-workflow.md)
- [docs/phase-1-plan.md](docs/phase-1-plan.md)
- [docs/phase-1-ui-plan.md](docs/phase-1-ui-plan.md)
