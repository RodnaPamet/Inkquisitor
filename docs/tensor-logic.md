# Tensor Logic: what the engine takes from the paper, and what is ours

The pattern engine (`src/lib/tensor-logic/`, Phase 8.0) is built on Pedro Domingos's *Tensor Logic: The Language of AI*
(arXiv:2510.12269). This table maps each mechanic of the engine to the section of the paper that states it, with the
paper's sentence quoted, or marks it **ours, not the paper's**. A mechanic is built only once this table says where it
comes from (`docs/patterns/ROADMAP.md`, 8.0).

The paper read is **version 3**, submitted 16 October 2025, the latest when this table was written (27 December 2026).
Its PDF, as served by arxiv.org, has SHA-256 `597c71cac2b7c2aa93c90d39fcd4338574093f368b1065418738087e3d1f9a19`.
Versions 1 and 2 were submitted on 14 and 15 October 2025. The paper is a position paper: it publishes no implementation,
and no code was taken from anywhere for the engine (the community implementations studied are listed, with nothing
taken, in `docs/ROADMAP.md`, section 1.2).

The paper states no negation, no stratification, no witnesses, no proofs and no work bounds. The engine's four truth
values replace the paper's rule that an absent element is 0. Each of those is ours, and the table says so.

## The mechanics

| Mechanic | Paper (section: sentence) | Ours |
|---|---|---|
| An input relation is a sparse Boolean tensor, stored as its tuples. | §3.1: "The answer to the first question is that a relation is a compact representation of a sparse Boolean tensor." | Columns are `Int32Array`s of ids assigned by sorted stable key. |
| A rule is an einsum over its body atoms followed by a step: `H[i…] = step(Σ over the non-head indices of the product of the body atoms)`. | §3.1: "The answer to the second question is that a Datalog rule is an einsum over Boolean tensors, with a step function applied elementwise to the result." | |
| The indices summed over are those not in the head (projection onto the head). | §3.1: "…a tensor equation is more general than the original Einstein notation: the summed-over indices are those that do not appear in the LHS, and thus a repeated index may or may not be summed over." §3.1: "If the tensors are Boolean and the projection is followed by a step function, tensor projection reduces to database projection." | |
| A body is a conjunction of atoms joined on shared variables. | §2.1: "…where the arrow means “if”, commas denote conjunction…" §2.1: "For example, the rule Ancestor(x, z) ← Ancestor(x, y), Parent(y, z) joins the relations Ancestor(x, y) and Parent(y, z) on y and projects the result onto {x, z}…" | Composing two patterns (8.3) is the conjunction of their bodies with role variables unified, never unfolding. |
| Equations with one head are summed (a head with several rules is their union, after the step). | §3.1: "Tensor elements are 0 by default, and equations with the same LHS are implicitly summed." | |
| Arity at most 2 for every input relation, by reifying occurrences (`Occ[o,code]`, `Arg_<slot>[o,e]`). | §5: "Relations of arbitrary arity can be reduced to sets of (relation, argument, value) triples." | The reification scheme (an occurrence id with one argument relation per slot) and the cap of 4 on a derived head (`ARITY_TOO_LARGE`) are ours. |
| Rules are given as strict JSON, checked by a schema. | — | **Ours.** The paper gives a text syntax and accepts Datalog's (§3.1: "Tensor logic accepts Datalog syntax; denoting a tensor with parentheses instead of square brackets implies that it’s Boolean."). The engine parses no text. |
| Recursion over Boolean heads, evaluated to a fixpoint. | §3.2: "The tensor equations are executed in turn, each one computing the tensor elements for which the necessary inputs are available; this is repeated until no new elements can be computed or a stopping criterion is satisfied." §2.1: "The result is called the deductive closure or fixpoint of the program…" | |
| Evaluation is forward chaining, stratum by stratum. | §3.2: "In forward chaining, a tensor logic program is treated as linear code." | The order of strata and the semi-naive rounds within one are ours. Backward chaining (§3.2) is not built. |
| Recursion over a real-valued head is refused (`REAL_RECURSION_REFUSED`). | — | **Ours.** The paper allows real-valued recursion (its recurrent network, §3.1). The engine is Boolean only (D52). |
| Transitive closure is a built-in, breadth-first from bound sources. | — | **Ours**, as `src/lib/reasoning/reach.ts` walks layers. |
| A fixpoint stops after at most the domain size's rounds, and never more than `TL_FIXPOINT_ROUNDS_MAX`. | §3.2 allows "a stopping criterion" (quoted above). | **Ours**: the two bounds and the truncation they mark. |
| Negation, written only as `1 − R`, compiled to an auxiliary head in a lower stratum followed by one negated atom. | — | **Ours.** The paper states no negation. |
| Stratification is checked, and an unstratified program is refused (`UNSTRATIFIED_NEGATION`). | — | **Ours.** |
| Safety: every variable is bound by a positive atom (`UNSAFE_VARIABLE`). | — | **Ours** (Datalog's usual rule; the paper does not state it). |
| BEFORE, AFTER, DISTINCT, SAME and INSIDE are built-in comparisons over ranks and frames, evaluated once both arguments are bound, and never counted as derived tuples. | — | **Ours.** (The paper's index functions and conditionals, §3.1 and §4.1, are syntactic sugar for other purposes, not these.) |
| The reference evaluator: the exhaustive einsum over a small domain, then the step. It is the oracle every other evaluation is tested against. | §3.1, the rule as an einsum and a step (quoted above), read literally. | The exhaustive evaluation, exported for tests only, is ours. |
| Production evaluation: variables eliminated as soon as no remaining atom needs them; semi-join (Yannakakis) reduction of α-acyclic bodies; sort-merge joins over integer columns. | §6: "…operations on sparse (sub)tensors are implemented using a database query engine, by treating (sub)tensors as relations. The full panoply of query optimization can then be applied to combining these sparse (sub)tensors." | **Ours**: the contraction order, its tie-break, the semi-joins and the joins. |
| A cyclic body runs under its cap, with the reason `CYCLIC_RULE`. | — | **Ours.** |
| A witness: the binding of the summed-over variables that makes a head tuple true. | §3.1: "If x is z’s aunt, y is the sibling of x who is also a parent of z." §5: "The inferred tensors can be extracted at any point during inference." | **Ours**: the lexicographically least binding kept as a running minimum, found by backtracking; up to 8 more on request; for a recursive head, recorded in the round the tuple is first derived, so it is a finite proof tree; named by stable keys. |
| Support: the sum before the step, how many bindings make the tuple true. | §3.1: "The step function is necessary because in general for a given (x, z) pair there may be more than one y for which Sxy = Pyz = 1, leading to a result greater than 1." | **Ours**: support saturates at `TL_SUPPORT_MAX` ("at least N"), and a recursive head has none. |
| An absent element is 0. | §3.1: "Tensor elements are 0 by default…" §3.2: "In the latter case (sub)query elements are assigned 0 by default." | **Ours, departing from the paper.** An absent tuple is FALSE only when every relation its derivation reads is closed and untruncated; NOT_FOUND over extracted relations whose coverage is complete; UNKNOWN otherwise. A dissection is never a closed world (hazard 12). |
| Four truth values: TRUE (with a witness), FALSE, NOT_FOUND, UNKNOWN. | — | **Ours.** |
| A negated atom over an extracted relation never makes a TRUE. | — | **Ours.** |
| Compile refusals by code: `UNKNOWN_RELATION`, `ARITY_TOO_LARGE`, `RULE_TOO_LARGE`, `PROGRAM_TOO_LARGE`, `DOMAIN_MISMATCH`, `UNSTRATIFIED_NEGATION`, `UNSAFE_VARIABLE`, `REAL_RECURSION_REFUSED`. | — | **Ours.** |
| Bounds: every input read one past its cap; caps on join rows, derived tuples, work, fixpoint rounds and typed-array bytes; truncation marked per head, with its reason. | — | **Ours.** |
| A work unit is one index probe or one emitted tuple, counted exactly. | — | **Ours.** |
| An empty domain answers `EMPTY_POPULATION`, never "nothing holds". | — | **Ours** (rule 6). |
| Yielding: the event loop is given back every `TL_YIELD_EVERY_WORK` units. | — | **Ours.** |
| Determinism: integer arithmetic on the Boolean path, ids by sorted key, sorted output, no random numbers, no parallel reduction, no transcendental function in any decision. | — | **Ours.** |
| `TENSOR_LOGIC_VERSION`, recorded on every stored result, with its import closure's hash pinned by a test. | — | **Ours.** |
| The paper's worked examples, used as tests: the Aunt rule and the Ancestor rules. | §3.1: "For example, consider the rule Aunt(x, z) ← Sister(x, y), Parent(y, z)." §2.1: "For example, the rule Ancestor(x, y) ← Parent(x, y) says that parents are ancestors, and the rule Ancestor(x, z) ← Ancestor(x, y), Parent(y, z) says that x is z’s ancestor if x is y’s ancestor and y is z’s parent." | |

## What the paper describes and the engine does not build

- **Learning** (§3.3): gradients, losses, the Tucker decomposition as predicate invention. The engine learns nothing
  (D52).
- **Reasoning in embedding space** (§5): embedded objects, relations and rules, the Gram matrix of similarities, and the
  temperature of its sigmoid. The paper says "setting its temperature parameter T to 0 effectively reduces the Gram
  matrix to the identity matrix, making the program’s reasoning purely deductive"; the engine is that deductive case
  only, with no embeddings.
- **Real-valued tensors and nonlinearities** (§3.1, §4): neural networks, attention, kernel machines, graphical models.
- **Backward chaining** (§3.2) and **GPU execution** (§6).
- **Reading files into tensors** (§3.1).

## Credit

Tensor logic, its rule-as-einsum reading and its examples are Domingos's: Pedro Domingos, *Tensor Logic: The Language of
AI*, arXiv:2510.12269v3, 16 October 2025. The product's own wording never names the engine; this page and the engine's
header credit the paper.
