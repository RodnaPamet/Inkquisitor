# The model layer: one seam, more than one provider, the user's own key, and a tool-use loop

*Researched 2026-12-28. Checked and corrected the same day by a second reader: see "Verification" at the end. A dated record, not maintained.*

Read at commit `059862f`. Code facts name their file. Web facts name their URL. Nothing was built or run, and no model
was called. The hosted provider's own models are not named here: they are "the fast, balanced and deep tier models".
Open-weight models are named, because choosing one is the subject. The shell and the data layer belong to other tracks
(`local-auth-saas.md`, `local-data-layer.md`, `local-jobs-services.md`); this report assumes Electron, a bundled
PostgreSQL and BullMQ on PostgreSQL, as they recommend.

## The answer in twelve lines

1. Add no AI framework. Not Mastra, not the Vercel AI SDK, not LiteLLM.
2. Keep `callStructured` as the policy: guard, ceiling, one repair, one ledger row. Put a small provider interface under it.
3. Rule 3 becomes "one file per provider loads that provider". Everything above the interface stays as it is.
4. Two adapters first: the hosted one we have, moved unchanged, and one for a local runtime on loopback.
5. An evaluation record vouches for a prompt ON A MODEL. Today no record names its model. Fix that before a second provider exists.
6. A local model is refused, feature by feature, until a record for it passes. The prompt sets already exist to test it.
7. The user brings an API key. The product may not offer the user's chat-subscription login.
8. The key lives in the OS keychain and is read per call. Never in the database, an env file, a log or the window.
9. "Offline" can mean "no author text leaves this computer". It cannot mean "the same product without a network".
10. The app needs its first client-side tool loop. Build it on our run rows. Suspending means the job ends and a row waits.
11. A tool call that was cut off mid-way is UNKNOWN. It is never run again by itself.
12. Depend on the official MCP client, version 2, and set its version negotiation. Its default speaks only the 2025 protocol.
    Do not use MCP sampling: it is deprecated.

## 1. What the code does today

| Fact | Where | What it means here |
|---|---|---|
| One file imports the model SDK; ESLint and a guard hold it | `src/lib/ai/client.ts`, `local/anthropic-client-single-seam` | The seam to widen, in one place |
| Every request passes an allowlist: body members, content blocks, tool types | `client.ts`, `inspectRequest` | Custom tools already pass. An image in a tool result does not, so a viewport screenshot cannot be sent today. A `cache_control` mark on a block passes, and one is already sent on the system prompt |
| Forced tool choice is never sent | `client.ts` | Good: local runtimes often lack it, and new hosted models reject it |
| One streamed call: guard, reserve worst case, send, validate, one repair, settle one row | `src/lib/ai/call-structured.ts` | This is the policy layer. Keep it |
| One loop exists, for web tools the PROVIDER runs | `src/lib/ai/server-tool-loop.ts` | Its check is a tripwire, not a gate. A loop where WE run the tool can be a real gate |
| Tiers name a purpose, not a model | `src/lib/ai/tiers.ts` | Right shape. The model-id pattern refuses `name:tag` and `org/name`, so local ids need a wider one. The same pattern is in three more places: `src/env-schema.ts`, the fallback in `call-structured.ts` (it logs `unknown-model`) and the database CHECK `AiCallLog_model_shape`. Widen all four or a local call loses its name in the ledger |
| An unknown model is priced at the dearest rates | `src/lib/ai/pricing.ts` | A local model would burn the ceiling. It needs an explicit zero row |
| Production will not start without a key unless `AI_DISABLED=1`; the key is read once | `src/lib/ai/config.ts` | A desktop user adds the key later. Same finding as `local-auth-saas.md` |
| The ledger row has a model, no provider | `prisma/schema/ai.prisma` | Add `provider` in a forward migration. The same migration widens the model CHECK, and the output-mode and error-code CHECKs if the local adapter adds any |
| A record names `evals-run:<run id>` as its generator, never a model | `src/lib/enrichment/evals/evaluation-record.json` | **It does not say what it vouches for.** With one provider that was tolerable |
| Model and price tables were read on 2026-11-19 | `model-capabilities.ts`, `pricing.ts` | The current deep and balanced models are missing; the current fast one is there. Some older rows say "no structured output" where the provider now says yes |

The SDK in `package.json` is 1.11.0. The registry has 1.25.0, published 2026-12-22 (`npm view`). Bump it and add the rows
before any game work. The bump is not quite free of behaviour: the newer SDK ends a stream that is silent for five minutes, and
the newest models can stop with `schema_enforcement_failed`, which our code does not know. Today that ends as a failed call
with no output. That is safe, but the provider advises to discard the answer and try again a limited number of times.

The current deep tier model requires 30-day retention unless the organisation qualifies otherwise. The current balanced and
fast ones are not on that list ([retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)). A request from an
organisation whose setting does not meet it gets a 400. The deep model we run today is the previous one, and it is NOT on
the list. So nothing breaks until we move, and the new row must not be marked zero-retention eligible. A user with an ordinary
key and standard retention already qualifies. This touches decision D5.

## 2. Frameworks

| Name | Licence (file opened?) | Version, date | Class | Why |
|---|---|---|---|---|
| [Vercel AI SDK](https://github.com/vercel/ai) | Apache-2.0 ([yes](https://github.com/vercel/ai/blob/main/LICENSE)) | `ai` 7.1.21, 2026-12-27; 28.8k stars | INSPIRE | Good provider interface. As a router it goes round our guard, ledger and records |
| [Mastra](https://github.com/mastra-ai/mastra) | Apache-2.0 EXCEPT `ee/` folders ([yes](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md)) | `@mastra/core` 1.91.0, 2026-12-18; 30.4k stars | AVOID | Mixed licence inside one package, 2026 supply-chain attack, second state store |
| [LiteLLM](https://github.com/BerriAI/litellm) | MIT except `enterprise/` ([yes](https://github.com/BerriAI/litellm/blob/main/LICENSE)) | not recorded | AVOID | A Python proxy that holds every key, poisoned twice in 2026 |
| [OpenAI Agents SDK, JS](https://github.com/openai/openai-agents-js) | MIT (yes, in the npm package) | 0.25.0, 2026-12-21 | INSPIRE | Approval interruptions as a pattern |
| [DBOS Transact](https://github.com/dbos-inc/dbos-transact-ts) | MIT (yes, in the npm package) | 5.9.0, 2026-12-18 | INSPIRE | Durable steps in PostgreSQL. Closest to what we need, but our claim pattern already does it |
| [pi-ai](https://www.npmjs.com/package/@earendil-works/pi-ai) | MIT ([yes](https://github.com/earendil-works/pi/blob/main/LICENSE), but no licence file in the package) | 1.12.0 | INSPIRE | A small many-provider client to read |

**Vercel AI SDK.** Version 7 needs Node 22 and is ESM only
([migration guide](https://ai-sdk.dev/docs/migration-guides/migration-guide-7-0)). Structured output is
`Output.object` and can be combined with tools ([docs](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data)).
A plain string model id goes to Vercel's own gateway by default
([docs](https://ai-sdk.dev/docs/ai-sdk-core/provider-management)): one careless line would send author text to a new
sub-processor. Its durable `WorkflowAgent` needs Vercel's `workflow` package and retries failed tool calls three times by
default ([docs](https://ai-sdk.dev/docs/agents/workflow-agent)). That default is wrong for a tool that edits a scene.
Its MCP page is worth copying as advice: treat annotations as untrusted, and fingerprint tool definitions so a change
after approval is caught ([docs](https://ai-sdk.dev/docs/ai-sdk-core/mcp-tools)).

**Mastra.** The reference roadmap says "Apache 2.0". That is only partly true.

- Folders named `ee/` are under a commercial licence. The 1.91.0 npm package was opened: it ships
  `auth/ee`, `agent-builder/ee`, `identity/ee` and `vault/ee`, while its metadata says Apache-2.0.
- That licence allows production use only with a written agreement and a key, and forbids redistribution
  ([ee/LICENSE](https://github.com/mastra-ai/mastra/blob/main/ee/LICENSE)). A desktop installer redistributes. No Elastic licence was seen.
- On 2026-06-17 an attacker republished about 140 `@mastra` packages (reports range from 80 to 144) with a credential-stealing install script
  ([Snyk](https://snyk.io/blog/a-forgotten-contributor-account-compromised-the-entire-mastra-npm-package-scope/),
  [Microsoft](https://microsoft.com/en-us/security/blog/2026/06/17/postinstall-payload-inside-mastra-npm-supply-chain-compromise)). It was cleaned up.
- `@mastra/core` unpacks to 48 MB and depends on an analytics client, `posthog-node` (`npm view`).
- Its suspend and resume stores a snapshot in whichever store is configured
  ([docs](https://mastra.ai/docs/workflows/suspend-and-resume)). The page says nothing about code that changed between the two.
  **We do not need its LibSQL store.** Our database, claims, heartbeats and stop reasons already do this job.

**LiteLLM.** Malicious releases on 24 March (1.82.7, 1.82.8) and 21 October 2026 (1.107.0), as reported by Mend and
BleepingComputer. News reports quote the project: 1.107.0 was the only bad release in October. A process that holds every provider key is the worst place for that.

## 3. Local runtimes

| Runtime | Licence (file opened?) | Class | Structured output | Notes |
|---|---|---|---|---|
| [Ollama](https://github.com/ollama/ollama) | MIT ([yes](https://github.com/ollama/ollama/blob/main/LICENSE)) | PROCESS | `format` takes a JSON schema ([docs](https://docs.ollama.com/capabilities/structured-outputs)) | v0.40.26, 2026-12-24; 191.7k stars; Windows, macOS, Linux. Nearly weekly releases |
| [llama.cpp server](https://github.com/ggml-org/llama.cpp) | MIT ([yes](https://github.com/ggml-org/llama.cpp/blob/master/LICENSE)) | PROCESS | Schema turned into a grammar ([docs](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md)) | The one we could bundle later. All platforms |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat/structured-output) | Proprietary ([terms](https://lmstudio.ai/app-terms), read) | PROCESS | `response_format` JSON schema | The user installs it. The terms forbid distribution and allow internal business use. Warns about models under 7B |
| [vLLM](https://github.com/vllm-project/vllm) | Apache-2.0 ([yes](https://github.com/vllm-project/vllm/blob/main/LICENSE)) | PROCESS | Strongest: several grammar engines ([docs](https://docs.vllm.ai/en/latest/features/structured_outputs.html)) | For a studio's Linux server, not a desktop. "Does not support Windows natively", WSL only ([install](https://docs.vllm.ai/en/latest/getting_started/installation/gpu.html)) |
| [node-llama-cpp](https://www.npmjs.com/package/node-llama-cpp) | MIT (yes, in the npm package) | INSPIRE | Grammar in process | Version 3.22.5. A model crash would take our process with it |

**Five traps.**

1. **Ollama's default context is 4k tokens under 24 GiB of video memory**, and 32k from 24 to 48
   ([docs](https://docs.ollama.com/context-length)). Our prompts are longer. The OpenAI-compatible route cannot set it
   per request ([docs](https://docs.ollama.com/api/openai-compatibility)). Worse, **an oversized prompt is cut in silence.** The source
   shows two request fields, `truncate` and `shift`, both ON when absent
   ([types](https://github.com/ollama/ollama/blob/main/api/types.go), [prompt](https://github.com/ollama/ollama/blob/main/server/prompt.go)). The oldest
   messages go first; the system message and the last one stay. In a tool loop the model would forget what it already did. So
   call the native route, always send `num_ctx`, `truncate: false` and `shift: false`, count the prompt ourselves, and
   refuse one that does not fit. The chat docs do not mention these two fields, so a test must hold them.
2. **"Local" Ollama also serves cloud models.** Tags ending in `-cloud`, and tags that are just `cloud`
   (`gemma4:cloud`), run on its servers. A name check alone is weak. Also read `remote_host` and `remote_model`, which the runtime
   reports for such a model, and refuse any model that has them. Tell the user about `OLLAMA_NO_CLOUD=1`
   ([FAQ](https://docs.ollama.com/faq)). Its cloud does not support structured output either.
3. **A grammar is not the schema.** llama.cpp supports a subset and skips the rest silently: `anyOf` mixed with
   properties, unique items, nested references. Our schema writer emits references and `anyOf`. Each adapter needs its own
   schema dialect, and Zod stays the judge.
4. **Security.** A heap leak reachable without a login, CVE-2026-7482, is reported fixed in Ollama 0.17.1. Red Hat's
   page only links that release ([Red Hat](https://access.redhat.com/security/cve/CVE-2026-7482)). Two Windows updater flaws, CVE-2026-42248 and
   -42249, were confirmed for 0.12.10 to 0.17.5. No advisory names a fixed version. The source on `main` now checks the
   signature and the file name, so they look fixed; the first fixed release is UNVERIFIED. Ollama binds to 127.0.0.1 by default. Set
   the minimum version to the one we test, not to 0.17.x. Warn when it listens wider, and never change its settings ourselves.
5. **On a Mac it writes conversations to disk.** Since 0.40.22 the MLX runtime pages idle conversations to a disk cache, for up to
   24 hours and up to a tenth of the disk. That is author text in a derived form, outside our encryption. `OLLAMA_KV_CACHE_DISK_SIZE=0` turns it
   off and `OLLAMA_KV_CACHE_DIR` moves it ([FAQ source](https://github.com/ollama/ollama/blob/main/docs/faq.mdx)). Both are the user's settings. Show them in the setup screen.

Do not point the hosted SDK at Ollama's look-alike of the hosted API. It has no tool choice, no caching and no
documented schema output ([docs](https://docs.ollama.com/api/anthropic-compatibility)).

## 4. Open-weight models for 12 to 24 GB of video memory

Sizes are the default downloads in Ollama's library. Add room for context: several GB at 32k tokens.

| Model | Licence | Size | Fits | Note |
|---|---|---|---|---|
| [gpt-oss-20b](https://huggingface.co/openai/gpt-oss-20b) | Apache-2.0 (file read) | [14 GB](https://ollama.com/library/gpt-oss/tags) | 16 GB | Built for tools and structured output. 128k context. Oldest here |
| [Gemma 4 12B](https://ollama.com/library/gemma4/tags) | Apache-2.0, read on the 26B card | 7.2–8 GB | 12 GB | The realistic floor |
| [Gemma 4 26B A4B](https://huggingface.co/google/gemma-4-26B-A4B-it) | Apache-2.0 (card) | 16–19 GB | 24 GB | 3.8B active, so quick. Native function calling |
| [Ministral 3 14B](https://huggingface.co/mistralai/Ministral-3-14B-Instruct-2512) | Apache-2.0 (card) | about 24 GB at 8 bit, less quantised | 12–16 GB quantised | Native function calling and JSON |
| [Qwen3.8 27B](https://huggingface.co/Qwen/Qwen3.8-27B) | Apache-2.0 (file read) | [18–19 GB](https://ollama.com/library/qwen3.8) | 24 GB | First candidate to test. The far larger Qwen3.8-Max has its [own licence](https://huggingface.co/Qwen/Qwen3.8-2.4T-A95B/blob/main/LICENSE): model hosts and AI assistants above $50 million need a separate one |
| [Muse Glimmer 1.5 30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B) | Apache-2.0 (file read) plus a usage policy | [19 GB](https://ollama.com/library/muse-glimmer-1.5/tags) | 24 GB | Second candidate. The policy was read: no regional exclusion, but it says not to present output as human-written and lists violent and military uses. Counsel should read it for a fiction and game tool |
| [Qwen4 35B A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) | Apache-2.0 (card) | [37 GB at 4 bit](https://ollama.com/library/qwen4) | Not by download size | The name misleads: 57B parameters with its extra tables. The makers say those 20B need no video memory, and one packager runs it with them on disk. Whether Ollama does is UNVERIFIED. Worth one test |
| [GLM-4.7-flash](https://ollama.com/library/glm-4.7-flash) | MIT ([card](https://huggingface.co/zai-org/GLM-4.7-Flash)) | 19 GB | 24 GB | About 30B, 3B active. No licence file seen |
| [DeepSeek V4.1 Flash](https://ollama.com/library/deepseek-v4.1-flash) | MIT ([card](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash)) | 511 GB | **No** | "Flash" is 763B parameters |
| [Mistral NemoChonk Nano 95B, preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) | Modified MIT with limits | 95B | **No** | Size rules it out. The licence bars companies above $1 billion and hosting it as a service, so it is not an open licence |

**Are they good enough? Nobody can say yet.** No independent score was found for these models on tool calling. The
usual leaderboard was judged "Flawed" by an outside review in September 2026
([Epoch AI](https://epoch.ai/benchmarks/berkeley-function-calling-leaderboard/review): 24 of 50 sampled tasks had faults). What research does say:

- Output falls apart as a schema grows, for frontier models too: no valid output on a 369-field schema
  ([ExtractBench](https://arxiv.org/abs/2602.12247)). Keep local schemas small.
- A grammar makes output valid, not true. Engines differ by a factor of two in the schemas they support
  ([JSONSchemaBench](https://arxiv.org/abs/2501.10868)).

Our own evaluation sets are the honest test, and they exist. Expect short extraction and rewording to pass first. Expect the stress
test, materials and long tool loops to fail first. That is a guess until the sets are run.

**One card, two hungry programs.** A 19 GB model and an open Unreal project do not share 24 GB. The reference roadmap's
Resource Guard is right. Ollama unloads a model on `keep_alive: 0`. The guard must check first that no call is running.

## 5. Hosted providers, keys and the subscription question

- **No subscription login.** The provider does not let third-party products offer its chat login or limits, products
  on its agent SDK included, unless approved ([agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)). A product may not collect
  or pass on those credentials ([legal page](https://code.claude.com/docs/en/legal-and-compliance)).
- **The agent SDK is not open source.** Its licence file says "All rights reserved", under commercial terms
  ([file](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/LICENSE.md)). AVOID it inside the product. It also
  brings its own file and shell tools, which is the opposite of a reviewed tool list.
- **What is allowed.** A user may sign in to the unmodified Claude Code program with their own plan, even when another
  product starts it, under conditions on that legal page. The cleaner direction is the reverse: Inkquisitor offers an MCP
  server, and the user's own agent connects to it. No credential passes through us.
- **Good news for users.** Some paid plans include monthly API credit the user can claim, $100 or $200 for single users
  on the two dearest plans ([page](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers)). The common cheaper paid plan gets none. It can be claimed
  after seven days, for one API organisation, and unused credit expires each month. It works with an ordinary API key.
- **OpenRouter: not now.** It adds a company to the sub-processor list, and each upstream has its own retention
  ([docs](https://openrouter.ai/docs/guides/privacy/provider-logging)). EU-only routing needs a Business or Enterprise plan. It may change the host behind a model, so
  a record would vouch for nothing. If wanted later: one pinned upstream, no fallbacks, zero retention on.

**Key storage.** Use Electron's asynchronous `safeStorage`. The synchronous calls go in Electron 46
([docs](https://www.electronjs.org/docs/latest/api/safe-storage)). Without Electron, use
[@napi-rs/keyring](https://github.com/Brooooooklyn/keyring-node), MIT ([file](https://github.com/Brooooooklyn/keyring-node/blob/main/LICENSE)), 2.1.3.
`keytar` is dead: its repository has been archived since December 2022, and GitHub's fork of it is deprecated on npm.

| Rule | Why |
|---|---|
| Linux with no secret store: refuse, or wrap under a passphrase the user types | Electron falls back to a fixed password there. That is plain text |
| On Linux require the Secret Service in keyring (`linux: { store: 'secret-service' }`) | It falls back in silence to the kernel store, which is lost at reboot |
| Say that on Windows any program of the same user can read it | The docs say so |
| The window sends a key once and never gets it back. Show the last four characters | A script flaw in the window must not leak it |
| Fetch per call, in the process that calls. The worker asks the main process | `config.ts` reads the environment once today |
| Never export it, back it up, log it or put it in a job payload | Same rules as today's secrets |

**Price and caching.** The deep tier is $4 in and $20 out per million tokens, the balanced tier $2 and $10, the fast tier $0.10 and
$0.50 for prompts up to 100k ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)). A cache read costs about a twentieth of input on the
deep and balanced tiers. A five-minute cache write costs 1.25 times and pays back after one read. An hour costs 2 times and
pays back after two. A tool loop re-sends its whole history each step, so caching is not optional there. Order: tools, system,
messages. Freeze the tool list and only append.

Our allowlist already lets a cache mark through on a block, so the loop needs no new line for that. Only the automatic, top-level
form is refused. A request takes four marks at most, and a mark looks back twenty blocks
([docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). A loop that waits for people wants the one-hour cache, but
`pricing.ts` has no price for that write and the worst case assumes the five-minute one. **Add the price first, or the ledger and
the ceiling count too little.**

## 6. The provider interface

Rule 3 today: "One file loads the model SDK (`clientForRun`)." Proposed text:

> One file per provider loads that provider's SDK or speaks to its address. They live in `src/lib/ai/providers/` and nowhere
> else. Only `providerForRun` hands one out. Every call still passes `callStructured` or `runToolLoop`.

| Member | Hosted adapter | Local adapter |
|---|---|---|
| `id` | `anthropic` | `ollama-local`, later `llamacpp-local`, `lmstudio-local` |
| Transport | The SDK, as now | Plain `fetch`, no SDK. Loopback only, no redirects, bounded reads. Take the dial from `src/lib/ai/in-deployment-service.ts`, not its address rule: that one also admits private networks |
| `inspectRequest` | The allowlist, unchanged | Its own allowlist. Refuses cloud tags |
| `capabilities(model)` | The table in `model-capabilities.ts` | Asked of the runtime, then narrowed by our table. Unknown means less |
| `schemaFor(zod)` | As now | References inlined, unions limited, small |
| `sampling` | None: new models reject it | Temperature 0 |
| `countBound(text)` | As now | One token a byte, or the runtime's own count |
| `price` | The table | Zero money. A wall-clock limit instead |
| `retention` | `zdr`, or standard | `none: stays on this computer` |
| `classifyError` | As now | Out of memory, model not installed, runtime not running, context too small |

The tier table becomes one map per provider. A user picks a provider per tier, never per prompt. A run keeps the
provider and model it started with. On the current deep model, reasoning blocks are bound to a model, an account and a conversation.
Change the model or the account and they are dropped, so the run loses its reasoning. Change the system prompt, a tool or an earlier message and
the request is refused with a 400 ([guide](https://platform.claude.com/docs/en/models/opus-5-6/migration-guide)). Never fall back from local to hosted by yourself: that would send text the user meant to keep.

## 7. Evaluation records with more than one model

D11 says production mounts nothing without a real model's record. Keep that. Change what a record says.

**Key of a record:** prompt hash, pack and set hashes, frame hash OF THAT ADAPTER, provider id, model id. A local one adds
the weights' digest, the quantisation, the runtime version and the context length. The same name with other weights is another model.

| Level | Made by | Effect |
|---|---|---|
| VOUCHED | Our Evals run, committed by a reviewed pull request | Feature on |
| SELF-TESTED | The shipped sets, run on the user's own machine; the record stays there | Feature on with a visible label, if the owner agrees |
| NOT VOUCHED | No record, or a failing one | Refused by name, as today |

- **Cost.** Records multiply: 39 record files exist now, times each model we vouch for. So vouch for one or two local models, not for
  "any model". The hosted runs cost money; a local run costs hours.
- **Runtime drift.** Ollama ships almost weekly, with tool-calling fixes in most releases. A record for one runtime version should
  hold for a range we tested. Outside the range the app says so and offers the self-test.
- **The pass bar does not move for local models.** A lower bar would lower the product silently.
- **Existing records** come from nine Evals runs. The workflow sets no model, so each run used the tier defaults of its commit. That gives every record a provider and a model. Do that first.
- The injection corpus runs per provider too. A weaker model obeys planted text more easily.

## 8. What "offline" may promise

| Works with no network and no model | Works with a vouched local model | Never offline |
|---|---|---|
| Bible, story maps, word search, manuscript, versions | Question wording (packs' own examples stand in without one) | Web research |
| Prose checks, rule-based continuity checks | Enrichment, fact extraction | Hosted models |
| Questions code words itself: ladder, relations, sources, continuity | Rephrase, order tie-break, rounds summary | Downloads: weights, engines, add-ons |
| Exports, readiness, imports | Stress test and materials: only if their records pass | Vendor sign-in for the DCC tools and engines |
| Vectors, with the in-app model `local-jobs-services.md` proposes | Tool loops: the last thing to expect | Update checks |

Say: "In offline mode no text leaves this computer. Features that need a model use yours, and those it has not been tested
for are off." Enforce it in code: one switch, refused at `providerForRun`, at research and at every other outbound door, with a test that
counts sockets. Do not say "100 % offline" or "the same results". The local runtime is another program: we can vouch for what we send it, not for what it does.

## 9. The tool-use loop

**None exists today**, and the hosted SDK's own tool runner is not the answer: it is beta, and its page says to write the loop by hand
when people approve calls ([docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-runner)). Build `runToolLoop` beside `runServerToolLoop`, on the pattern research and the stress test already use.

**Rows** (names are proposals): `AgentRun`, `AgentStep` (one model request, one `AiCallLog` row), `AgentToolCall`, `ToolApproval`.
All workspace-scoped with row-level security. Arguments and results are encrypted, like other author text.

**States.** Run: QUEUED, RUNNING, WAITING_APPROVAL, WAITING_TOOL, STOPPED (resumable, with a reason), DONE, FAILED. Tool
call: PROPOSED, APPROVED, REFUSED, INTENDED, EXECUTED, FAILED, UNKNOWN.

**One step.**

1. Claim the run. Check the kill switch, offline mode, budgets and the ceiling.
2. Send the stored history. Settle the ledger row. Store the answer whole.
3. For each tool call: is the tool in our registry, do its arguments pass OUR schema, are its paths inside the project?
4. Read-only: run it. Otherwise: write WAITING_APPROVAL and **end the job**. Nothing waits in memory, so a closed laptop costs nothing.
5. The user's decision queues a new job. It re-checks everything and takes a snapshot of the project before the first write.
6. Write INTENDED, commit, run the tool, write the result. If the process died between, the call is UNKNOWN. Read the scene to
   see what happened, or ask. Never run it again unasked.
7. Send all results of one answer back in one message. Repeat.

| Control | Rule |
|---|---|
| Budgets | The user confirms an "at most" in money. Also caps on requests, tool calls, tokens, minutes and failures in a row (compile repair: 5, as the reference says) |
| Risk class | Ours, per tool: READ, WRITE_REVERSIBLE, DESTRUCTIVE, RUN_CODE. Never the server's own label: the MCP spec calls those untrusted |
| Approval | Bound to a hash of tool, arguments, server and target file. It expires. A changed scene voids it. DESTRUCTIVE and RUN_CODE are always asked |
| Tool list | Pinned by hash at approval of the server. A changed description stops the run |
| Results | Untrusted text: bounded, guard-scanned, fenced. A mesh name can carry an instruction |
| Bible | No tool writes it. A result becomes a proposal the author accepts (rule 1) |
| History | Append only. New hosted models refuse an edited history |
| Schema stop | Run tools only when the stop reason is `tool_use`. On `schema_enforcement_failed` discard the answer, run none of its calls and keep it out of the history |
| Arguments | Hosted: mark each tool `strict: true`, which passes our allowlist. Our own schema check still decides, on every provider |
| Slow tools | The hosted API can keep going while a render runs ("[async tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/async-tools)", generally available). Optional and hosted only. WAITING_TOOL must work without it |
| Evaluation | A set on a fake Blender and a fake engine: right tool, right order, stops when told, refuses planted text |

**Suspending across an update.** Store a loop version on the run. After an update that changes the tools or the frame, a waiting run stops
as VERSION_CHANGED and offers a restart from the current scene. Mastra's page is silent here; ours should not be.

## 10. MCP

| Point | Fact |
|---|---|
| Current spec | [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog). Stateless: no handshake, no session id |
| Elicitation | Kept. A server answers "input required" and the client calls again with the answer. Map it to WAITING_APPROVAL |
| Tasks | Left the core. Now an [extension](https://modelcontextprotocol.io/extensions/tasks/overview) with a durable task id. Fits WAITING_TOOL for renders and builds |
| Sampling, roots, logging | Deprecated. The changelog says to call a model provider directly |
| HTTP+SSE transport | Deprecated. The reference roadmap's transport choice needs this correction |
| TypeScript SDK | v2 is the stable line: `@modelcontextprotocol/client` and `/server` 2.6.0, 2026-12-17. Tasks support there is experimental, may change in a minor release, and works only on the 2026-07-28 protocol ([releases](https://github.com/modelcontextprotocol/typescript-sdk/releases)) |
| v1 | `@modelcontextprotocol/sdk` 1.32.3, same day. Fixes promised for at least six months after 2026-07-27, so perhaps only until the end of January 2027. Do not start on it |
| Licence | Moving from MIT to Apache-2.0; both apply, by contribution ([file](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/LICENSE)). Credit both in NOTICE |

Expect most DCC servers to speak an older revision. The client can handle both, but **not by default.** Version 2 of the SDK starts with the old
2025 handshake unless told otherwise, and then never offers tasks. Set `versionNegotiation: { mode: 'auto' }`: it probes, then falls back
([docs](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/protocol-versions.md)). On stdio the probe starts a second, short-lived copy of the server. That is
a hazard for a server that launches Blender or binds a port when it starts. For those, name the mode by hand: `legacy`, or a pinned version.

A connection that breaks loses the request in flight; the new spec has no resume for it. That is one more road to UNKNOWN. Servers should
now list tools in a fixed order, which helps the hash and the cache.

Prove all this against each server we choose. Do not use the hosted
provider's own MCP connector: it is not eligible for zero retention (same retention page) and cannot reach this computer.

## What this means for the roadmap

1. **Model subphase A, before anything else:** SDK bump, current model rows, prices (the one-hour cache write too), the new
   stop reason, and provider plus model on every record. Keep the present deep model until the owner decides on retention.
2. **B: the provider interface.** Move the hosted client behind it with every test unchanged. Amend rule 3, its ESLint rule and the two
   guards that name the host and `clientForRun` (`model-provider-host-single-seam`, `model-calls-pass-the-ledger`), and re-read the
   client-reachability guard. Add `provider` to the ledger and widen its model CHECK.
3. **C: keys and first run.** Keychain, "test this key", start with no key, a ceiling field in Settings, keep the calls-a-minute guard.
4. **D: one local runtime (Ollama), two vouched models.** Run every evaluation set. Publish the table of what passed. Ship only those features.
5. **E: offline mode.** One switch, refused at every outbound door, tested by counting sockets.
6. **F: the tool loop on a fake tool server.** Rows, states, budgets, approvals, crash and sleep tests. No Blender yet.
7. **G: the MCP client.** Then one DCC, read-only. Then writes, with snapshots.
8. **H, hardening:** injection through tool results, a killed process at every state, an approval replayed, a server that changes its tools, a key
   in every log sink, out of memory in the middle of a call.
9. A, B and F need no engine and no local model, so they can start now.
10. Delete Mastra, LibSQL and "Vercel AI SDK as router" from the reference stack. Keep its keychain, retry cap, snapshots, Resource Guard and confirmations.

**Owner decisions needed:** D5 for a user's own key (whose contract is it?), D11 for self-tested local models, which provider comes second, moving
the deep tier to a model that needs 30-day retention, which risk classes may run unasked, and whether we offer an MCP server to the user's own agent.

## Could not verify

- How any open-weight model does on OUR prompts. Nothing was run.
- Real memory use with context on 12, 16 and 24 GB cards. Sizes above are download sizes; the "fits" column is a judgement.
- Licences marked "card" were read on the model page, not in a licence file: Gemma 4, Ministral 3, Qwen4, GLM-4.7-Flash, DeepSeek V4.1 Flash.
- Whether Ollama's schema output works together with tools. Both fields fit in one request; what the runtime does with them was not tested.
- Which Ollama release first fixed the two Windows updater flaws. They look fixed on `main`.
- Whether Qwen4 35B can keep its extra tables out of video memory in Ollama.
- That the v2 MCP client talks to real DCC servers on older revisions. The fallback is documented, not tried.
- How large the hosted cost of a real Blender or engine loop is. Measure it on the fake server first.
- The LiteLLM incidents were read in news reports, not in an advisory from the project.

## Verification

*2026-12-28. A second reader tried to refute this report from primary sources and our own code. Nothing was run.*

**Held up.** Every version and date checked on npm. The licence files of the AI SDK, Mastra (and its `ee/` licence), LiteLLM, Ollama,
llama.cpp, vLLM, the MCP SDK, keyring-node and the agent SDK. The terms on subscription login. Hosted prices and the retention list. The code
facts in section 1, apart from those below. The main advice stands: no framework, one seam, two adapters, records per model, our own loop.

**Changed.**

| Was | Now |
|---|---|
| The v2 MCP client handles old and new servers | Only with `versionNegotiation` set. The default is the 2025 handshake, without tasks |
| Our allowlist has no cache member | Marks on blocks already pass and one is already sent. What is missing is the one-hour price |
| An oversized Ollama prompt: unknown | Cut in silence, oldest first. Send `truncate: false` and `shift: false` |
| Refuse `-cloud` tags | `cloud` tags too, and any model that reports a remote host |
| Not mentioned | Ollama on a Mac keeps idle conversations on disk for up to 24 hours |
| The model-id pattern is in `tiers.ts` | In four places, one of them a database CHECK |
| Reuse `in-deployment-service.ts` for loopback | Its address rule also admits private networks. Take the dial only |
| The current generation is missing from our tables | The deep and balanced models are; the fast one is there |
| 37 record files; rule 3 has two guards | 39 record files; an ESLint rule and two guards, and a third to re-read |
| Changing model or account breaks a run's history | It drops the reasoning. Editing the earlier conversation is what gets a 400 |
| Paid plans include API credit | Only the two dearest single-user plans and teams, with limits |
| Licences of GLM and DeepSeek unknown, Muse policy unread, Qwen4 a flat "no" | MIT by their cards; read; not by download size, worth one test |
| vLLM on Windows: page does not say | It does: not natively |
| "Mistral 5 Nano" | The repository is called NemoChonk Nano |

**Not checked again.** The Microsoft post on the Mastra attack, the AI SDK's structured-output page, star counts for most rows, Ministral's
quantised size, and whether every quoted price also holds on resold platforms.
