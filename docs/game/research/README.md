# Research behind the game and desktop roadmap

*Made on 2026-12-28. A dated record, not maintained. The plan drawn from it is [`../ROADMAP.md`](../ROADMAP.md); where the two disagree, the plan wins.*

Each report was written by one researcher and then attacked by a second one, who opened the sources again. The last section of each says what held up and what changed. A licence verdict rests on the licence file itself where the report says "opened". Facts about versions, prices and terms move: check them again before building on them.

Nothing here is legal advice. **[COUNSEL]** marks a question for a lawyer.

| Read this | For |
|---|---|
| **The plan's bones** | |
| [decision-ledger-and-phase-order](decision-ledger-and-phase-order.md) | Every decision, question and dependency; why the order is what it is |
| [game-spec-and-bridge-contract](game-spec-and-bridge-contract.md) | The spec, the layout file, the kinds and relations, the adapter's interface, the tables |
| [reference-roadmap-audit](reference-roadmap-audit.md) | The owner's reference roadmap, claim by claim |
| [test-ci-gates](test-ci-gates.md) | What CI can and cannot prove, and which guards do not look yet |
| **The local application** | |
| [desktop-shell](desktop-shell.md), [desktop-transport-spike](desktop-transport-spike.md) | Which shell; how the window reaches the server (run on Linux) |
| [local-data-layer](local-data-layer.md), [postgres18-bullmq-proof](postgres18-bullmq-proof.md) | The bundled database; the whole suite on PostgreSQL 18 and the queue with no Redis (run on Linux) |
| [local-jobs-services](local-jobs-services.md) | Embeddings, exports, scanning and schedules without servers |
| [local-auth-saas](local-auth-saas.md) | What the local edition keeps, switches off and replaces |
| [local-first-apps](local-first-apps.md) | Apps to copy from, apps only to read, and how to find the artist's tools |
| [model-layer](model-layer.md) | More than one provider, the author's own key, the tool loop, "offline" |
| **The game side** | |
| [game-dimension-fit](game-dimension-fit.md) | Every file of this code base that a new kind touches |
| [narrative-game-tools](narrative-game-tools.md) | Dialogue, quests, economy, and checking a branching story |
| [agent-game-studios](agent-game-studios.md) | What agents can and cannot build, with the numbers |
| [playtest-vcs](playtest-vcs.md) | Play testing, and why the checkpoint is our own |
| **The tools** | |
| [mcp-router-security](mcp-router-security.md) | The tool protocol, the routers, and the security model |
| [blender](blender.md), [blender-runner-proof](blender-runner-proof.md) | Blender; the runner tried for real |
| [unreal](unreal.md), [unity](unity.md), [maya](maya.md) | The other three: routes, licences, what to trust |
| [asset-pipeline](asset-pipeline.md), [asset-generation](asset-generation.md) | Checking and preparing models; making them, and on what licence |
| **Studying games** | |
| [rea](rea.md), [rea-live-run](rea-live-run.md) | `morluto/rea` read, then run in a sandbox |
| [game-re-tools](game-re-tools.md) | Readers for each engine |
| [game-dissection](game-dissection.md) | From evidence to a design model |
| [re-law](re-law.md), [re-rights-lanes-settlement](re-rights-lanes-settlement.md) | The law, and the one rule table the product follows |

One more report, on selling the desktop product (licence, payment, EU product law, stores), was given to the owner and is not in this public folder. Two of the files above mention it by name.
