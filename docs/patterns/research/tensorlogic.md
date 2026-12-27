> **A research record of 27 December 2026, not maintained.** Written for the story patterns phase ([`../ROADMAP.md`](../ROADMAP.md)) by one of four research agents. It records what was found and how sure each finding is; where it differs from the build specification or `docs/ROADMAP.md`, those win.

# TensorLogic: a research report for the pattern library phase

## How this was researched, and what that limits

This session could not reach two primary sources directly. Fetching arxiv.org was refused by the network policy, and auto mode refused attaching the third-party GitHub repositories. So the paper's text below comes from three kinds of source: web-search extracts of the arXiv PDF and HTML and of the journal copy; Domingos's slides; and secondary write-ups. I read the package registries myself: PyPI's JSON API, crates.io, npm, and the tfjs-core tarball. Each claim is tagged:

- **[P]** the paper's own text, confirmed by an extract quoting it
- **[Sl]** Domingos's slides
- **[S]** a secondary source
- **[R]** my recollection of the paper, not re-checked this session
- **[X]** my extrapolation

Before anything rests on the exact wording, the owner should allow arxiv.org (or read the PDF) and check it.

**The paper.** Pedro Domingos, *Tensor Logic: The Language of AI*, arXiv:2510.12269, cs.AI.
- v1 was submitted on 14 October 2025, followed by v2 and v3. v1 promises "sound reasoning in embedding space"; v3 hedges this to "reliable and transparent reasoning in embedding space" [P].
- It was submitted to the journal *Neurosymbolic Artificial Intelligence* (tracking #916-1934). The open reviews from April and May 2026 include one recommending rejection [S].
- It is a position paper with no experiments [S].
- The section layout is, as I recall it [R]: Background (logic programming, tensor algebra); Tensor logic (representation, inference, learning); Implementing AI paradigms; Reasoning in embedding space; Scaling up; Discussion.

Sources:
- https://arxiv.org/abs/2510.12269 · https://arxiv.org/pdf/2510.12269 · https://arxiv.org/html/2510.12269v1 · https://arxiv.org/html/2510.12269v2
- https://neurosymbolic-ai-journal.com/paper/tensor-logic-language-ai · https://neurosymbolic-ai-journal.com/system/files/nai-paper-916.pdf
- Slides: https://homes.cs.washington.edu/~pedrod/tls.pdf, and the DaSSWeb slides of 23 September 2025 at https://sigarra.up.pt/fep/pt/noticias_geral.noticias_cont?p_id=F1898412102/DaSSWeb-23Sept2025_PedroDomingos_Tensor_Logic_Slides.pdf

## 1. The formalism

**The one construct.** The sole construct is the tensor equation, "based on the observation that logical rules and Einstein summation are essentially the same operation" [P, abstract].
- Its left side is the tensor being computed. Its right side is a series of tensor joins, then a projection, then optionally an elementwise nonlinearity [P/S; the activeloop package's README states it this way].
- Tensor elements default to 0, and equations with the same left side are summed [P, §Tensor logic].

**Relations are Boolean tensors.** A relation is a Boolean tensor, and a sparse Boolean tensor can be written as a set of facts. Boolean tensors are written with parentheses, real tensors with square brackets [P, §Representation].

**A rule is an einsum plus a step.** The paper's example:

`Aunt(x,z) ← Sister(x,y), Parent(y,z)` becomes `A[x,z] = H(S[x,y] P[y,z])`

- The einsum over y is the database join of Sister and Parent.
- H is the Heaviside step: 1 if x > 0, else 0. It is needed because a given (x,z) "may have more than one matching y, leading to a result greater than 1"; the step brings that back to 1 [P].

**Join and projection.**
- A tensor join multiplies tensors on their shared indices.
- A tensor projection sums out every index that is not in the left side.
- "If the tensors are Boolean and the projection is followed by a step function, tensor projection reduces to database projection." The graphical-model table in the paper maps pointwise product to join and marginalisation to projection [P].

**Real-valued facts.** The same equation over real tensors gives neural networks:
- perceptrons and MLPs, e.g. `Y = step(W[i] X[i])` [R]
- CNNs, and transformers written as Query / Key / softmax / Attn equations [R]
- kernel machines and graphical models [P, abstract and §Implementing AI paradigms]

The paper states that "a Datalog program is a valid tensor logic program" [P, §Symbolic AI].

**Other syntax.**
- index functions: `X[i,t+1] = W[i,j] X[j,t]`
- a virtual index `*t`: "no memory is allocated for it, and successive values … are written to the same location"
- slices such as `X[4:8]`, normalisation, alternate projection operators (`max=`, `avg=`), and procedural attachment [P/Sl]

**Recursion, fixpoints, chaining.** Recursive equations are allowed (the Ancestor example). Inference generalises two classic strategies [P, §Inference]:
- **Forward chaining** treats the program as linear code and executes the equations repeatedly until a fixpoint.
- **Backward chaining** treats each equation as a function that a query calls for its subqueries.
- Loopy belief propagation is forward chaining on the program for the model. Sampling is backward chaining with selective projection.

Turing-completeness is argued from RNNs (Siegelmann and Sontag, 1995): RNNs can be written in tensor logic, so tensor logic is Turing-complete, whereas Datalog is not [P/Sl].

**Negation.** I found no treatment of negation in any passage I could reach.
- An open review notes that planning "usually needs negation as failure", and that the paper confines reasoning and planning to function-free domains [S].
- A commentary notes that safety conditions, termination and fixpoint guarantees for recursive equations with nonlinearities are left open [S].
- Encoding `¬R` as `1 − R` under stratification is my extrapolation [X].

**Learning.** "Univariate nonlinearity aside, the derivative of the LHS of a tensor equation with respect to a tensor on the RHS is just the product of the other tensors on the RHS." So the gradient of a tensor logic program is itself a tensor logic program [P, §Learning]. Two more learning ideas [P/Sl]:
- **Backpropagation through structure:** backpropagation for programs whose structure varies from one example to the next.
- **Predicate invention:** learned Tucker factors are thresholded to Booleans and become new predicates.

**Scaling.** The paper gives two routes [P/S, §Scaling up]:
- keep the sparse work in a database engine and send the dense work to GPUs; or
- turn sparse tensors into dense ones by a Tucker decomposition, which it calls "exponentially more efficient", adding that even a random decomposition suffices.

## 2. Reasoning in embedding space

**Objects and sets.**
- Objects have embeddings stored as a matrix `Emb[x,d]`; multiplying by a one-hot vector retrieves one [P].
- A set is the superposition of its members' embeddings, `S[d] = V(x) Emb[x,d]`. Membership is tested by a dot product, whose error falls as the dimension grows, "like a Bloom filter" [P/S].
- An error standard deviation of √(N/D) is quoted by a summary [S]. I did not see it in the paper's own extracts.

**Relations.** A relation is embedded as `EmbR[i,j] = R(x,y) Emb[x,i] Emb[y,j]`.
- This is "the superposition of the embeddings of the tuples … where the embedding of a tuple is the tensor product of the embeddings of its arguments", a tensor product representation in Smolensky's sense (1990) [P].
- The slides write it `EmbRel[i,j] = Rel(x,y) Emb[i,x] Emb[j,y]` and call it a Tucker decomposition [Sl].
- A query is `D[A,B] = EmbR[i,j] Emb[A,i] Emb[B,j]`, which is about 1 if (A,B) is in R and about 0 otherwise [P].
- "All reasoning can be done in embedding space", because the einsum's factors commute and associate [Sl]. Chaining a rule through embedded relations brings in the Gram matrix `Emb·Embᵀ` between the factors [R/P].

**Temperature.** Each equation gets a sigmoid with temperature, σ(x,T) = 1/(1+e^(−x/T)) [P/S].
- "Setting its temperature parameter T to 0 effectively reduces the Gram matrix to the identity matrix", which makes the reasoning purely deductive.
- "Increasing the temperature makes reasoning increasingly analogical, with examples that are less and less similar borrowing inferences from each other" [P].
- On hallucination, the paper says this "contrasts with LLMs, which may hallucinate even at T = 0" [P, quoted in the tensor-logic-cpp README; it matches my recollection of the embedding-space section].

**The claims, and the push-back.**
- v1's "sound" became v3's "reliable and transparent" [P].
- A reviewer objects that "approximately correct is hardly the same as … sound reasoning" [S]. Another notes that σ is discontinuous at x = 0 as T → 0 [S].
- There are no benchmarks, no runtime figures and no guidance on the dimension beyond setting it "appropriately" [S].
- My reading [X]: with random embeddings, T = 0 is deductive only up to Bloom-style false positives. The product should therefore do exact (T = 0) work symbolically on the sparse facts, and use embeddings only for T > 0 analogy.

## 3. Implementations as of 27 December 2026

**There is no official implementation by Domingos, and no JavaScript or TypeScript one.** npm searches for "tensorlogic", "tensor-logic" and "tensor logic" return nothing relevant.

| Implementation | Language | Licence | Maturity and maintainer |
|---|---|---|---|
| activeloopai/tensorlogic (PyPI `tensorlogic`) | Python; NumPy, optional Torch/JAX | Apache-2.0 | 0.0.4. Four releases between 22 Oct and 1 Nov 2025, none since. "Alpha", self-described "vibe coded". Davit Buniatyan (Activeloop). Forward chaining to a fixpoint and backward query evaluation; gradients only through Torch or JAX. |
| cool-japan/tensorlogic (crates.io `tensorlogic`, PyPI `pytensorlogic`) | Rust (about 17 crates) with PyO3 bindings | Apache-2.0 | 0.1.2, 31 Aug 2026; first release 3 Nov 2025 (0.0.1 was MIT or Apache-2.0). The meta crate has 415 downloads. COOLJAPAN OÜ. Compiles logic expressions (predicates, quantifiers) into einsum graphs. The PyPI classifier says "Production/Stable" while the readme says "Alpha". Whether it follows Domingos's semantics is not verified. |
| Kocoro-lab/tensorlogic | Python; PyTorch, NumPy | not confirmed | RESCAL predicate invention, a transformer module [S] |
| SirSail/tensor-logic-ai-pytorch | Python; PyTorch | MIT | Demonstration, explicitly not a production library [S] |
| harshaljanjani/tensor-logic-cpp | C++ | Apache-2.0 | Sparse Boolean relations, a REPL [S] |
| zekebass/tensor-logic | Julia | not confirmed | Sparse Boolean relations, forward and backward chaining, a `.tl` parser; written December 2025 with Claude Opus 4.5 [S] |
| sshah100-clt/tensor_logic_implementation | not confirmed | not confirmed | Shah and Zadrozny (UNC Charlotte), arXiv:2601.17188, 23 Jan 2026, which claims "the first open-source implementation" with reproducible traces. A biblical genealogy (1,972 people, 1,727 parent–child edges) reaches its fixpoint in 74 iterations with 33,945 ancestor facts. Superposition tested on FB15k-237; MRR 0.3068 / 0.3346 per a summary [S]. |
| jwalin-shah/tensor-logic, monetic-labs/an-tensor-compiler | unclear | unclear | Sources disagree about what they are [S] |

**Similar names, different systems.** These are not Domingos's tensor logic:
- William Cohen's *TensorLog* (2016), a differentiable deductive database. A reviewer raises the name clash [S].
- *Logic Tensor Networks*: PyPI `ltn` 2.1 (last release March 2023) and `LTNtorch` 1.0.2 (MIT, October 2024).

**JavaScript building blocks.**
- `@tensorflow/tfjs-core` 4.22.0, last published 8 January 2025. Its `einsum` documents three limits (dist/ops/einsum.d.ts, lines 80–85): it "does not support >2 input tensors", "does not support duplicate axes" (`ii->`), and has no `...`.
- `onnxruntime-node` 1.31.1 (MIT) has an Einsum operator but runs inference only.
- Several TypeScript Datalog engines offer semi-naive evaluation with stratified negation (`@dxos/datalog`, `@quokkaquery/datalog`). That is the symbolic half of tensor logic in all but name.

## 4. TypeScript in Node, or a Python sidecar

**The subset narrative patterns need [X].**
- Boolean (T = 0) evaluation of relations with at most four arguments, over a few domains: entities, story steps and predicate types.
- Join, projection and step; recursion to a fixpoint; stratified `1 − R` for constraints.
- Witness extraction (the join before projection).
- Optionally, dense similarity over a few hundred to a few thousand entities with D = 64–256.

**TypeScript-native [X].**
- Store facts sparse (coordinate lists of integer ids) and join with hash joins.
- Planning an einsum is planning a join order. A greedy smallest-intermediate-first order, like opt_einsum's greedy path, is enough at this scale.
- Repeated indices (diagonals, for "the same entity in two roles") must be supported, which tf.einsum cannot do.
- The dense stage is small. A Gram matrix of 2,000 by 2,000 in Float32 is 16 MB, and N²D at D = 128 is about 5×10⁸ multiply-adds: fine in a worker job, not on a request thread.
- An embedded relation with two arguments is D², but one with three is D³ (2 M floats at D = 128). Bound the arity allowed in embedding space.
- **The real risk is join blow-up.** Count the rows each join produces, refuse past a cap, and read one past the cap so a truncation is known, as the repository already does.
- **Termination is guaranteed for Boolean recursion:** it is monotone over a finite domain. Real-valued recursion with nonlinearities has no such guarantee, so refuse it.
- **Determinism:**
  - Boolean arithmetic is exact.
  - Floating-point sums depend on order, so fix the order (sorted keys), accumulate in Float64 and never reduce in parallel.
  - Make random embeddings from a seeded generator.
  - Pin an engine version, as PORTER2_VERSION does.
- About 1,500 to 2,500 lines of TypeScript, auditable, with its work counted rather than timed.

**Python sidecar.** PyTorch gives einsum, opt_einsum path planning, autograd, optimisers and `torch.sparse`.
- That only pays if embeddings or rules are to be learned by gradient descent.
- It costs a new image (built for amd64 and arm64, Trivy-gated), memory inside the Mac Mini's 12 GB, the in-deployment service rule, and new CI gates.
- There is still no mature tensor logic library to depend on.
- The paper's gradient rule makes hand-written reverse mode easy for small fixed equations [P], so even modest learning can stay in TypeScript.

**My recommendation [X].** Take the formalism, not a dependency: tensor equations, join/projection/step, witnesses, and temperature as an analogy setting.
- Build T = 0 matching, composition, constraints and fixed-embedding T > 0 analogy in TypeScript.
- Defer learned embeddings and rule learning. A sidecar is a later decision, and the owner's.

**Known limits and criticisms**, all [S] unless marked:
- a position paper, with no benchmarks
- function-free Datalog domains
- negation unspecified
- vague guidance on the dimension; Tucker densification grows quickly with rank
- in backward chaining a missing subquery reads 0, which is not failure semantics
- one review recommends rejection
- "sound" was walked back to "reliable" [P]

## 5. Narrative patterns as tensor logic: everything here is [X], built on the [P] mechanics above

**Indices.** e = entities (characters, places, objects); s = story steps, the order the dissection records; p = predicate types; roles are index variables.

**Facts.** One Boolean tensor per relation: `Guides(g,t)`, `Instructs(g,t)`, `DescendsInto(t,r,s)`, `ReturnsFrom(t,r,s)`, `ReturnsTo(t,h,s)`, `RealmOfDead(r)`, `Wants(x,k)`, `Helps(x,y)`, `Opposes(x,y)`, `Tests(x,y,s)`, `Recognises(x,y,s)`, `Deceives(x,y,s)`, `OwesHospitality(h,g)`, and `Before(s,s′)` derived from the order. For T > 0 work, the facts are also reified as one tensor, `F(p,x,y,s)`.

**A pattern is a rule.** Its head names the roles; its body is a conjunction of relations over them.

### Example 1: a guide leads the traveller through a realm of the dead (T = 0)

`Katabasis(g,t,r) ← Guides(g,t), DescendsInto(t,r,s), RealmOfDead(r), ReturnsFrom(t,r,s′), Before(s,s′)`

As a tensor equation:

`Kat[g,t,r] = H(Guides[g,t] Desc[t,r,s] RoD[r] Ret[t,r,q] Bef[s,q])`, which is einsum `gt,trs,r,trq,sq->gtr`, followed by H.

**The Inferno.** The facts:
- `Guides(Virgil, Dante)` (Cantos I–II)
- `DescendsInto(Dante, Hell, s=III)`, the gate
- `RealmOfDead(Hell)`
- `ReturnsFrom(Dante, Hell, s=XXXIV)`: "e quindi uscimmo a riveder le stelle"
- `Before(III, XXXIV)`

The sum over s and q has exactly one nonzero term, so `Kat[Virgil, Dante, Hell] = 1`. Keeping s and q in the head (`KatW[g,t,r,s,q]`, no projection) gives the witnesses: the cantos that ground the match, which are the citations rule 2 asks for.

**The Odyssey, honestly, at T = 0.**
- In Book 10, Circe *instructs* Odysseus to consult Tiresias; she does not go with him.
- In Book 11 he stays at the edge of Hades and calls the shades up: a nekyia. The book's last part, where he seems to see within, is the passage scholars argue over.
- `Guides` and `DescendsInto` are therefore 0, and `Kat = 0`. The katabasis pattern correctly declines to match a nekyia.
- In Book 24, Hermes leads the suitors' shades down: `Guides(Hermes, shades)` and `DescendsInto(shades, Hades)` hold, but there is no `ReturnsFrom`, so again 0. That atom is what separates a katabasis from a psychopomp's escort.

### Example 2: analogical transfer (T > 0)

Make each pattern atom a one-hot vector over predicate types, `q_Guides[p]`, and soften it through a Gram matrix over predicate embeddings: `q̃[p] = G_P[p,p′] q_Guides[p′]`. This applies the paper's Gram-matrix idea to the predicate index rather than the object index, which is my own extension.

Say cos(Instructs, Guides) = 0.6 and cos(SummonsAtEdge, DescendsInto) = 0.7.
- The single witness (Circe, Odysseus, Hades, Book 11, return to Aeaea in Book 12) scores 0.6 × 0.7 × 1 × 1 × 1 = 0.42.
- Under σ((x − θ)/T), where the threshold θ is my parametrisation, T → 0 gives 0: no deductive match.
- At T > 0 it is a graded analogical match. It must be reported with its two substitutions (Instructs↦Guides, SummonsAtEdge↦DescendsInto) and offered as a proposal for the author to decide, never stored as a fact.

The texts invite exactly this transfer. Dante compares his descent with Aeneas's: "Io non Enëa, io non Paulo sono" (Inferno II.32). Homer appears in Limbo (IV.88), and Ulysses in the eighth bolgia (XXVI).

### Example 3: composing patterns from two stories into a new structure

Homecoming, from Odyssey Books 19–23:

`Home(t,y,h) ← ReturnsTo(t,h,s1), Tests(y,t,s2), Recognises(y,t,s3), Before(s1,s2), Before(s2,s3)`

Penelope tests Odysseus with the bed and recognises him in Book 23.

Composition is rule unfolding over the two rules, never a join of the two stories' fact tensors. The steps become template slots with the template's own ordering:

`Arc[g,t,r,y,h] = H(KatOut[g,t,r,s] HomeIn[t,y,h,q] Bef[s,q])`, einsum `gtrs,tyhq,sq->gtryh`

The traveller t is unified across the two patterns. The stored template records where each part came from: katabasis from the Inferno, homecoming from the Odyssey. Matching `Arc` against an author's bible, through a role-assignment tensor the author confirms, yields the atoms the bible already satisfies and the ones still open. Each open atom becomes a question (rule 5).

### Example 4: consistency constraints, which must come to zero

- **Distinct roles:** `Bad1[x] = H(KatOut[x,x,r,s])`, einsum `xxrs->x`. This needs repeated axes.
- **Time:** `Bad2 = H(Desc[t,r,s] Ret[t,r,q] Bef[q,s])`, a return before the descent.
- **Stratified negation:** `Bad3[c,s] = H(DiedAt[c,s0] Bef[s0,s] Acts[c,s] (1 − InRealmOfDead[c,s]))`, the dead acting among the living. Elpenor passes, because he speaks in Hades.

A nonzero result is reported with its witnesses. A zero over an empty population reads "not assessed" (rule 6).

**Recursion** covers closures such as `Ally(x,z) ← Ally(x,y), Ally(y,z)`, chains of hospitality owed, and guide hand-offs (Virgil to Beatrice in Purgatorio XXX), all by forward chaining to a fixpoint.

**What tensor logic does not do.** It does not dissect. Extracting these facts from the two texts is a model step, like fact extraction in 4.0. It needs quoted spans, an evaluation set and a cost budget (rule 9), run over public-domain translations, for example Longfellow's *Divine Comedy* (1867) and Butler's *Odyssey* (1900). Tensor logic reasons over what extraction yields.

## Other sources cited

- Shah and Zadrozny: https://arxiv.org/abs/2601.17188 and https://arxiv.org/html/2601.17188
- Secondary write-ups: https://agihunt.info/papers/2510.12269 · https://www.emergentmind.com/papers/2510.12269 · https://www.alphaxiv.org/overview/2510.12269v3 · https://signals.aktagon.com/articles/2026/09/tensor-logic-a-unified-language-for-neural-and-symbolic-ai/
- Registries: https://pypi.org/project/tensorlogic/ · https://pypi.org/project/pytensorlogic/ · https://crates.io/crates/tensorlogic
- Repositories: https://github.com/activeloopai/tensorlogic · https://github.com/cool-japan/tensorlogic · https://github.com/Kocoro-lab/tensorlogic · https://github.com/SirSail/tensor-logic-ai-pytorch · https://github.com/harshaljanjani/tensor-logic-cpp · https://github.com/zekebass/tensor-logic
- tfjs-core 4.22.0 from npm, dist/ops/einsum.d.ts, lines 80–85.

**Blocked in this session:** arxiv.org (network policy) and attaching third-party GitHub repositories (auto mode). Neither was worked around.
