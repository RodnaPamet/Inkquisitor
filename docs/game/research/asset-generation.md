# Generating game assets: local models, cloud APIs, licences and marking duties

*Researched 2026-12-28 and checked again the same day (see Verification at the end). A dated record, not maintained.*

Scope: 3D, rigging, motion, 2D, audio and voice generation for a local desktop
application whose vendor and first user are in Bulgaria (EU). This is research,
not legal advice. "Opened" means the licence file or agreement text itself was
read (through a page reader), not a README claim or a badge.

## 1. The short answer

1. **Do not build on the Hunyuan models.** Hunyuan3D 2.0, 2.1 and HY-Motion 1.0 say their licence does not apply in the EU. The clause that forbids use
   outside the allowed territory names **outputs** too, so having a file made by somebody elsewhere does not obviously cure it. Tencent's newer hosted models
   (Hy3D 3.x) run under a service contract instead, a separate question (section 7).
2. **The usable local 3D model is TRELLIS.2 inside ComfyUI 0.34 or later.** The weights and code are MIT. The original code needs NVIDIA's non-commercial
   rasteriser; ComfyUI's own rewrite does not.
3. **The default ComfyUI template hides a trap.** It loads Pixal3D by default, and Pixal3D's camera step uses MoGe. MoGe's weights are now CC BY-NC-SA, while
   the repackaged copy is still labelled MIT. The TRELLIS.2 nodes themselves need no camera step: write our own
   workflow with only those nodes, and no MoGe file is needed at all.
4. **"The newest" is often the wrong pick.** Qwen-Image 2.1 is research-only (the older Qwen-Image-2512 is Apache-2.0). FLUX 3 Klein is free only under $5M
   revenue (FLUX.2 klein 4B is Apache-2.0). Chatterbox was retired in August 2026.
5. **Marking is now a legal duty for the vendor.** AI Act Article 50(2) applies. The Commission says 3D meshes need no mark. Finished images, audio, video and text do.
   The **textures inside** a generated model are images, and the guidelines do not say which side they fall on. Ask counsel; until then, mark them.
6. **Version one should be small:** import, blockout, free CC0 libraries, one local image workflow, one local mesh workflow, one paid 3D API, and a
   provenance ledger from day one.

## 2. Local 3D generation

| Project | Licence | Opened | EU | GPU memory | Class |
|---|---|---|---|---|---|
| [Hunyuan3D 2.1](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1) (June 2025, 4.9k stars) | Tencent community licence | [yes](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE) | **Excluded**, with UK and South Korea | 10 GB shape, 21 GB texture, 29 GB both ([README](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/README.md)) | AVOID |
| [Hunyuan3D 2.0](https://github.com/Tencent-Hunyuan/Hunyuan3D-2) | same family | [yes](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2/main/LICENSE) | **Excluded** | not checked | AVOID |
| Hunyuan3D / Hy3D 3.x (3.6 on 27 Nov 2026) | hosted only, no weights ([report](https://www.i-scoop.eu/tencent-hy3d-3-6/)) | no | a service contract, not the community licence; terms not read | none | AVOID in v1 |
| [Hunyuan3D-Buffalo 1.0](https://github.com/Tencent-Hunyuan/Hunyuan3D-Buffalo1.0), [WorldClaw](https://github.com/Tencent-Hunyuan/Hunyuan3D-WorldClaw) | none shown; no code in either repository | none exists | n/a | n/a | INSPIRE |
| [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) (Dec 2025, 14.1k stars) | MIT | [yes](https://raw.githubusercontent.com/microsoft/TRELLIS.2/main/LICENSE) | fine | 24 GB upstream, tested on Linux only | PROCESS, through ComfyUI |
| [TRELLIS](https://github.com/microsoft/TRELLIS) (v1) | MIT, two submodules with their own licences | README | fine | 16 GB | AVOID (superseded) |
| [Pixal3D](https://github.com/TencentARC/Pixal3D) (May 2026, 2.9k stars) | MIT, no territory clause | [yes](https://raw.githubusercontent.com/TencentARC/Pixal3D/master/LICENSE) | fine, **but MoGe weights are NC** | no figure; `--low_vram` mode | AVOID until MoGe is replaced |
| [Direct3D-V3](https://github.com/DreamTechAI/Direct3D-V3) (Nov 2026, 336 stars) | MIT source; the page states **no licence for its own weights** | [yes](https://raw.githubusercontent.com/DreamTechAI/Direct3D-V3/main/LICENSE) | fine | none published | INSPIRE until the weights licence is confirmed; then PROCESS with `--no-enhance` |
| [Hi3D v1.0](https://github.com/hi3d-official/Hi3Dv1.0) (Oct 2026) | own licence | [yes](https://raw.githubusercontent.com/hi3d-official/Hi3Dv1.0/main/LICENSE) | worldwide grant | none published | AVOID (see below) |
| [TripoSG](https://github.com/VAST-AI-Research/TripoSG) (2.1k stars; one licence-note commit on 24 Dec 2026, before that April 2025) | MIT, code and weights | [yes](https://raw.githubusercontent.com/VAST-AI-Research/TripoSG/main/LICENSE) | fine | 8 GB | PROCESS, reserve (shape only). Its demo cut-out uses RMBG-1.4, which is non-commercial: feed it an already cut-out image |
| [TripoSR](https://github.com/VAST-AI-Research/TripoSR) (2024) | MIT | [yes](https://raw.githubusercontent.com/VAST-AI-Research/TripoSR/main/LICENSE) | fine | not checked | PROCESS, reserve (old quality) |
| [TripoSplat](https://github.com/VAST-AI-Research/TripoSplat) (2026, 1.6k stars) | MIT, code and weights | README | fine | none published | INSPIRE (splats, not game meshes) |
| [Stable Fast 3D](https://github.com/Stability-AI/stable-fast-3d) | Stability community licence | [yes](https://stability.ai/community-license-agreement) | worldwide; free under $1M | about 6 GB; CPU and experimental Mac | PROCESS, low-memory option |
| [SPAR3D](https://huggingface.co/stabilityai/stable-point-aware-3d) (Jan 2025) | same | same | same | none published | PROCESS, reserve |
| [Step1X-3D](https://github.com/stepfun-ai/Step1X-3D) (last news June 2025) | Apache-2.0 claimed | no | fine | 27 to 29 GB | AVOID (reuses Hunyuan3D 2.0 texture code) |
| [PartCrafter](https://github.com/wgsxm/PartCrafter) (2.6k stars) | MIT claimed | no | fine | 8 GB | INSPIRE (its cut-out step uses a Bria model) |
| [SAM 3D Objects](https://github.com/facebookresearch/sam-3d-objects) (Nov 2025) | SAM License | [yes](https://raw.githubusercontent.com/facebookresearch/sam-3d-objects/main/LICENSE) | worldwide, no revenue line | none published | AVOID in v1 (gated, asks legal name and birth date) |

Notes that change decisions:

- **Hunyuan.** "THIS LICENSE AGREEMENT DOES NOT APPLY IN THE EUROPEAN UNION, UNITED KINGDOM AND SOUTH KOREA." Section 5(c) covers "Output or results". Over
  1 million monthly users also needs a separate grant. Source: the [licence](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE).
  AMD's own [ComfyUI guide](https://rocm.docs.amd.com/projects/comfyui/en/docs-26.04/how-to/hunyuan3d-workflow.html)
  and most tutorials use Hunyuan3D, so a builder will meet it as "the default".
- **Hi3D v1.0** is a geometry refiner, not a full generator. It needs "Powered by Hi3D 1.0" shown in the product, and a new licence at 200,000 monthly users or
  $1M a **month**. Its licence carves out third-party parts and names **Hunyuan3D-2mini** as one of them. That brings the EU problem back.
- **Direct3D-V3** runs a Qwen-Image-2.1-Turbo step by default. That model is research-only. `--no-enhance` skips it. Its own texture baking uses nvdiffrast.
  ComfyUI has native nodes for it. An open [issue](https://github.com/Comfy-Org/ComfyUI/issues/18424) of 13 December reports a 128 GB Mac running out of
  memory at every stage (about 93 GB at the smallest).
- **UltraTex** (texturing in ComfyUI) carries the FLUX non-commercial licence ([docs](https://docs.comfy.org/tutorials/3d/ultratex.md)). AVOID.

### Code and helper weights with other licences

| Part | Licence | What it means |
|---|---|---|
| [nvdiffrast](https://raw.githubusercontent.com/NVlabs/nvdiffrast/main/LICENSE.txt) (opened) | NVIDIA Source Code License: "may be used or intended for use non-commercially" | AVOID. It is in upstream TRELLIS.2 and Direct3D-V3 texturing. |
| nvdiffrec | own NVIDIA licence ([TRELLIS.2 page](https://github.com/microsoft/TRELLIS.2)) | AVOID. |
| [kaolin](https://github.com/NVIDIAGameWorks/kaolin) 0.18.0 (install from NVIDIA's own index; the PyPI page holds only an old 0.1) | Apache-2.0; `kaolin/non_commercial/` is separate. FlexiCubes moved to Apache-2.0 in 0.18.0 | Usable from 0.18.0. Older pins are not. |
| [DINOv3](https://raw.githubusercontent.com/facebookresearch/dinov3/main/LICENSE.md) (opened) | Meta licence, worldwide, no revenue line. Bans military, weapons and reverse engineering of the model. | Allowed. TRELLIS.2 needs it. Pass on the licence text. Never point the reverse-engineering tool at it. [Comfy's TRELLIS.2 bundle](https://huggingface.co/Comfy-Org/TRELLIS.2) ships it under a plain MIT label: record the Meta licence. |
| [BiRefNet](https://huggingface.co/ZhengPeng7/BiRefNet) | MIT | Use for background removal. |
| [Bria RMBG 2.0](https://huggingface.co/briaai/RMBG-2.0) | CC BY-NC 4.0 | AVOID. |
| [MoGe 2 weights](https://huggingface.co/microsoft/moge-2-vitl-normal) | CC BY-NC-SA 4.0, all MoGe versions (code MIT). The [author's old page](https://huggingface.co/Ruicheng/moge-2-vitl) says the weights licence "has been updated" to it | AVOID. [Comfy's copy](https://huggingface.co/Comfy-Org/MoGe) still says MIT. [Pixal3D's NOTICE](https://raw.githubusercontent.com/TencentARC/Pixal3D/master/NOTICE) says MIT too. |

The MoGe case is the lesson: **a repackaged file's label is not evidence.** Record
the licence of the original weights, with a date and a file hash.

## 3. ComfyUI: how to use it

[ComfyUI](https://github.com/Comfy-Org/ComfyUI) is GPL-3.0
([LICENSE opened](https://raw.githubusercontent.com/Comfy-Org/ComfyUI/master/LICENSE)),
about 154k stars. The latest release is v0.50.0 of 23 December, one or two weeks after the last
([releases](https://github.com/Comfy-Org/ComfyUI/releases)). It is the right local
runner: **PROCESS, over loopback HTTP, installed by the user.**

- **Licence boundary.** Talk to it over HTTP only. Import none of its Python, ship none of its files, and write no "custom node" as part of our product (a node
  runs inside its process). Our workflow JSON files are our own work: author them, do not copy a template.
- **Official MCP server.** [comfy-mcp](https://github.com/Comfy-Org/comfy-mcp) 0.14.0 (23 December 2026, beta) drives a local ComfyUI. It is **AGPL-3.0 or a paid
  licence** ([opened](https://raw.githubusercontent.com/Comfy-Org/comfy-mcp/main/LICENSE)) and sits on `comfy-cli`, GPL-3.0. Class: PROCESS only, and not
  needed: its 44 tools include model downloads and running any workflow, which is wider than our allowlist. Do not bundle it.
- **API.** `POST /prompt`, `GET /history/{id}`, `GET /view`, `GET /object_info`, `GET /system_stats`, `POST /interrupt`, `POST /free` (unloads models), and `/ws`
  for progress ([routes](https://docs.comfy.org/development/comfyui-server/comms_routes)). That is enough. Write a small client; no package is needed.
- **TRELLIS.2 arrived natively in 0.34.0** (post of 31 August 2026). "No nvdiffrast, no nvdiffrec", with remesh, decimate, UV and normal-bake nodes
  ([blog](https://blog.comfy.org/p/trellis2-and-pixal3d-are-now-native)). In the
  [0.50.0 source](https://raw.githubusercontent.com/Comfy-Org/ComfyUI/v0.50.0/comfy_extras/nodes_trellis2.py) `Trellis2Conditioning` takes only the vision model
  and the image. The field-of-view input that MoGe feeds belongs to the Pixal3D nodes.
- **Memory.** No official figure for native TRELLIS.2. Community reports run from 6 GB to 16 GB and are not benchmarks
  ([guide](https://book.st-hakky.com/en/data-science/trellis2-native-vs-legacy-vram-guide)). Plan for 16 GB and measure.
- **Platforms.** NVIDIA; AMD on Linux and on Windows (RDNA 2 and later); Intel Arc; Apple Silicon through Metal. No Intel Macs
  ([requirements](https://docs.comfy.org/installation/system_requirements.md)). "ComfyUI runs" does not mean "TRELLIS.2 runs". I found no confirmation of the
  native nodes on AMD or Mac; a reader comment under the blog post says they do not run on a Mac.
- **Offline.** `--offline`, or `--disable-partner-nodes`, turns off the paid API nodes ([README](https://raw.githubusercontent.com/Comfy-Org/ComfyUI/master/README.md)).

**Security is the real cost.** ComfyUI has no sign-in, and 2026 was a bad year:

| Issue | Effect | Fixed |
|---|---|---|
| [CVE-2026-68771](https://www.incibe.es/en/incibe-cert/early-warning/vulnerabilities/cve-2026-68771), CVSS 9.8 | upload a pickle through `/upload/image`, queue a workflow, run any code | 0.26.0, read from the source: [0.25.0](https://raw.githubusercontent.com/Comfy-Org/ComfyUI/v0.25.0/comfy_extras/nodes_dataset.py) still has the unsafe load. The notices name only 0.23.0 |
| [CVE-2026-92816](https://osv.dev/vulnerability/CVE-2026-92816) | dataset save nodes write outside the output folder | 0.30.0 |
| [CVE-2026-56670 to 56673](https://db.gcve.eu/vuln/va-26-238-01) | two stored script injections, two path traversals | 0.28.0 |
| [CVE-2026-6589](https://www.incibe.es/en/incibe-cert/early-warning/vulnerabilities/cve-2026-6589) | **a web page in the user's browser** can reach the local server | 0.13.1, per third-party trackers |
| CVE-2025-67303 in ComfyUI-Manager, used by a [cryptomining botnet](https://labs.cloudsecurityalliance.org/research/csa-research-note-ai-workload-exposure-cryptomining-20260408/) | remote install of hostile nodes | Manager 3.38 |

**Loopback alone is not a wall.** Any web page the user opens can try to talk to a local port. ComfyUI's
[origin check](https://raw.githubusercontent.com/Comfy-Org/ComfyUI/master/server.py) refuses cross-site browser requests, but its own comment calls it a stopgap, and
from reading it, a rebound DNS name would pass (an inference, not tested). Any local program can call it too. Tell the user so, and stop ComfyUI when no job needs it.

So: refuse any address but loopback, refuse versions under 0.34.0, send only
our own workflows with a fixed list of node types, never install a custom node, and
accept only `.safetensors` weights by hash.

Alternatives:

| Tool | Licence | Class |
|---|---|---|
| [InvokeAI](https://github.com/invoke-ai/InvokeAI) 7.0.1 (19 Dec 2026, 29.5k stars) | Apache-2.0 | PROCESS alternative for 2D; no reason to support two |
| [SwarmUI](https://github.com/mcmonkeyprojects/SwarmUI) 0.9.8 Beta (4.9k stars) | MIT, a layer over ComfyUI | AVOID, adds a layer |
| [diffusers](https://pypi.org/project/diffusers/) 0.43.0 (Nov 2026) | Apache-2.0 | DEPEND later, only if we ship a Python sidecar |

## 4. Rigging and motion

| Project | Licence | Opened | Needs | Class |
|---|---|---|---|---|
| [UniRig](https://github.com/VAST-AI-Research/UniRig) (3.0k stars) | MIT | [yes](https://raw.githubusercontent.com/VAST-AI-Research/UniRig/main/LICENSE) | CUDA, 8 GB; FBX and GLB out | PROCESS, **first choice**, later phase. **Never PORT:** its `src/model/michelangelo` files carry a [GPL-3.0 header](https://raw.githubusercontent.com/VAST-AI-Research/UniRig/main/src/model/michelangelo/get_model.py) inside the MIT repository |
| [SkinTokens / TokenRig](https://github.com/VAST-AI-Research/SkinTokens) (2026, 961 stars) | MIT | [yes](https://raw.githubusercontent.com/VAST-AI-Research/SkinTokens/main/LICENSE) | NVIDIA, 14 GB; GLB out | **AVOID until counsel answers** (training data, below). Never PORT |
| [Puppeteer](https://github.com/Seed3D/Puppeteer) (Sept 2025) | Apache-2.0 on page | no | CUDA 11.8, old torch | INSPIRE |
| [MagicArticulate](https://github.com/Seed3D/MagicArticulate) | Apache-2.0 on page | no | 4.6 GB | INSPIRE, replaced by Puppeteer |
| [Make-It-Animatable](https://github.com/jasongzy/Make-It-Animatable) | MIT code, trained on Mixamo files; v2 uses a **Hunyuan3D 2.1** backbone | no | CUDA | AVOID |
| [RigAnything](https://raw.githubusercontent.com/Isabella98Liu/RigAnything/main/LICENSE.md) | Adobe Research License, non-commercial | yes | | AVOID |
| [HY-Motion 1.0](https://raw.githubusercontent.com/Tencent-Hunyuan/HY-Motion-1.0/master/License.txt) | Tencent, **EU excluded** | yes | 24 to 26 GB | AVOID |
| [MDM](https://github.com/GuyTevet/motion-diffusion-model) family | MIT code; depends on SMPL and separately licensed data | README | | AVOID |
| [Kimodo](https://github.com/nv-tlabs/kimodo) (Mar 2026, v1.2 Oct 2026, 4.9k stars) | Apache-2.0 code; SOMA weights [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/) (opened): worldwide, commercial, no claim on outputs, but **revocable**, and it ends by itself if a safety guardrail is bypassed | weights licence yes | 17 GB, or under 3 GB with the text encoder on CPU | PROCESS, experimental, later |

- **SkinTokens' training data is a problem.** Its [model card](https://huggingface.co/VAST-AI/SkinTokens) says 10 % came from ModelsResource and 20 % from VRoid Hub.
  The Models Resource is a sister of [The Spriters Resource](https://www.spriters-resource.com/page/about), a network that archives material extracted from commercial
  games, for personal and non-commercial work. A game-making product should not build on that by default. It also carries a `michelangelo` folder with **no**
  licence notice, while [Michelangelo](https://raw.githubusercontent.com/NeuralCarver/Michelangelo/main/LICENSE) is GPL-3.0. UniRig's released weights are trained on
  [Articulation-XL 2.0](https://huggingface.co/datasets/Seed3D/Articulation-XL2.0) alone (labelled CC BY 4.0, filtered from Objaverse-XL).
- **AMASS** forbids commercial use and forbids training models with it ([licence](https://amass.is.tue.mpg.de/license.html)). Any motion model trained
  on it is tainted whatever its code says. **SMPL-Body** alone is [CC BY 4.0](https://smpl.is.tue.mpg.de/bodylicense.html).
- **Kimodo's SMPL-X variant** is under NVIDIA's R&D licence. Never use that one. Clips are [at most 10 seconds](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2) at 30 fps. The page documents NPZ out, not FBX, so
  a retarget step is ours to build.
- **BONES-SEED** (the public mocap set behind Kimodo's SEED variants; the RP variants use a private set) is free only under $1M revenue and forbids training a motion generator
  ([licence](https://bones.studio/info/seed-license)). Do not import it.
- **The boring route wins first:** a standard template skeleton (Rigify in Blender, Humanoid in Unity, the engine's own skeleton in Unreal) and retargeting.

## 5. Images and textures

| Model | Licence | Opened | Memory | Class |
|---|---|---|---|---|
| [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | Apache-2.0 | [yes](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/raw/main/LICENSE.md) | about 13 GB | **first choice**: text to image and multi-reference edit |
| [Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) (6B, Nov 2025) | Apache-2.0 | [yes](https://raw.githubusercontent.com/Tongyi-MAI/Z-Image/main/LICENSE) | fits 16 GB | second choice |
| [Qwen-Image-2512](https://huggingface.co/Qwen/Qwen-Image-2512) (20B) | Apache-2.0 on card | no | large | reserve |
| [Qwen-Image-2.1](https://huggingface.co/Qwen/Qwen-Image-2.1) | Qwen Research License | [yes](https://huggingface.co/Qwen/Qwen-Image-2.1/raw/main/LICENSE) | | AVOID: "You shall not use the Materials for any commercial purpose" without a separate licence |
| [FLUX 3 Image Klein](https://huggingface.co/black-forest-labs/flux-3-image-klein) (Nov 2026) | FLUX Kommunity License 1.0, free under $5M revenue with affiliates | gated, card only | 8 GB with INT8 ([post](https://bfl.ai/blog/flux-3-image-klein)) | not in v1; user's own choice later |
| FLUX.2 klein 9B, FLUX dev models | non-commercial | card | | AVOID |
| [SDXL](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/raw/main/LICENSE.md) | OpenRAIL++-M; use limits must be passed on; no claim on outputs | yes | small | low-memory fallback |
| SD 3.5 | Stability community licence, free under $1M | [yes](https://stability.ai/community-license-agreement) | | reserve |

**CC0 libraries beat generation for tiling surfaces.** [Poly Haven](https://polyhaven.com/license)
is CC0 for textures, HDRIs and models, commercial use and redistribution included.
Its [API terms](https://github.com/Poly-Haven/Public-API/blob/master/ToS.md) allow commercial use with no key and no fee. They ask two things: a user-agent naming our
software on every call, and a visible source credit where the app shows content from the live API. Files once downloaded carry no duty.

## 6. Audio and voice

| Model | Licence | Notes | Class |
|---|---|---|---|
| [Stable Audio 3 Small SFX](https://huggingface.co/stabilityai/stable-audio-3-small-sfx) (May 2026) | Stability community licence + Gemma terms for its text encoder | Licensed AudioSparx and Freesound CC data, disclosed (some Freesound clips are CC Sampling+). Download is gated behind a Hugging Face login. Runs on a laptop. Free under $1M, but a commercial user **must register** and a distributor shows "Powered by Stability AI". Google [may restrict](https://gemma.ai/resources/terms/) use "(remotely or otherwise)". | PROCESS, best local sound effects |
| [Stable Audio 3 Medium](https://huggingface.co/stabilityai/stable-audio-3-medium) | same | music and sound | PROCESS, later |
| [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) (16.9k stars) | MIT ([opened](https://raw.githubusercontent.com/ace-step/ACE-Step-1.5/main/LICENSE)) | From under 6 GB; Mac, AMD, Intel; own REST API. Training data not described. | PROCESS, later, with a warning |
| [YuE2](https://github.com/multimodal-art-projection/YuE) (Sept 2026) | weights CC BY-NC plus a creator permission; companies must ask | 24 GB | AVOID |
| [MusicGen / AudioGen](https://github.com/facebookresearch/audiocraft) | weights CC BY-NC 4.0 | | AVOID |
| [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache-2.0; 8 languages, 54 voices | Its setup installs `espeak-ng`: keep that outside our package | PROCESS, scratch voices |
| [Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice) | Apache-2.0 on card; 10 languages, **no Bulgarian** | | PROCESS, reserve |
| [Chatterbox](https://github.com/resemble-ai/chatterbox) (29.4k stars) | MIT; watermarks every output | **Retired August 2026**, no updates | AVOID |
| [F5-TTS](https://github.com/SWivid/F5-TTS), [OmniVoice](https://huggingface.co/k2-fsa/OmniVoice) | weights CC BY-NC (code MIT, Apache-2.0) | OmniVoice claims 600+ languages | AVOID |
| [Orpheus](https://github.com/canopyai/Orpheus-TTS) | Apache-2.0 over a Llama base | last news May 2025 | AVOID, stale |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) 1.9.2 | GPL-3.0 | | PROCESS only, reserve |

**Bulgarian.** One candidate exists: [BgTTS-38M V2](https://huggingface.co/didodo11/BgTTS-38M-V2) (2026), Apache-2.0 on its card, runs on an ordinary processor. It is one
person's release and does not name its training data, so it is a trial, not a dependency. Meta's [Bulgarian voice](https://huggingface.co/facebook/mms-tts-bul) is
CC BY-NC. [omnivoice-bg](https://huggingface.co/preslaff/omnivoice-bg) is labelled Apache-2.0 but is tuned from OmniVoice, whose weights are CC BY-NC: AVOID.

## 7. Cloud APIs with the user's own key

| Service | Who owns the output | Watch for |
|---|---|---|
| [Meshy](https://www.meshy.ai/terms-of-use) | Paid: the customer, as far as law allows. **Free: Meshy owns it**, CC BY 4.0 to you. | [API needs Pro](https://docs.meshy.ai/en/api/pricing). Trains on non-enterprise content unless you opt out by email. Files deleted after 3 days (14 on Studio). "Competitive products" are barred: ask Meshy whether an app that also generates locally is one. The page is dated 1 January 2027, so these are the coming terms. |
| Tripo | Per search extracts of its help page: free, Tripo keeps rights; paid, the user owns | [Terms](https://www.tripo3d.ai/terms) refused my reader |
| [Rodin / Hyper3D](https://hyper3d.ai/legal/terms) | "will not limit your use of such Output"; export depends on plan | No promise of copyright |
| [ElevenLabs, EU terms](https://elevenlabs.io/terms-of-use-eu) | "you retain all rights in and to your Output" | Free is non-commercial. [Music](https://elevenlabs.io/music-terms) up to Enterprise Lite excludes "Studio Games": only a game under $500k lifetime revenue from a firm under $1M game revenue qualifies. |
| [fal](https://fal.ai/terms) | Claims no rights; does not expressly assign them | Each model's own terms still apply; outputs may not build a competing product |
| [Replicate](https://replicate.com/terms) | "all right, title and interest, if any", subject to the model's terms | You alone comply with model licences |
| Scenario | not verified | terms page not found |

- An aggregator does not launder a licence. The **open** Hunyuan3D models (2.0, 2.1, Omni) run by fal or Replicate keep their EU exclusion: the licence covers output
  "via a Hosted Service". Tencent's **own** hosted 3.x is different: a [report](https://www.i-scoop.eu/tencent-hy3d-3-6/) says it is sold under Tencent Cloud's
  terms. Block all of them by default, and say which reason applies.
- Meshy is the best first API: plain REST, bearer key, `Retry-After`, published prices (5 to 35 credits a model by version and texture, rigging 5), and a published
  OpenAPI file. **Build on API v2 only** (`https://api.meshy.ai/openapi/v2/`): v1 [stops working on 15 March 2027](https://docs.meshy.ai/en/api/changelog). `meshy-6`
  retires on 28 January 2027, so keep the model name in data, not code.
- Meshy's [webhooks](https://docs.meshy.ai/en/api/webhooks) need a public HTTPS address, so a desktop app cannot receive them. Poll, or read the v2 event stream
  (`/openapi/v2/tasks/{id}/stream`).
- Meshy also has an official [MCP server](https://github.com/meshy-dev/meshy-mcp-server) (MIT, 0.7.0). The local package stops on 15 March 2027 and the hosted one
  replaces it. Plain `fetch` stays the better choice: our cost and consent steps must sit in front of every call.
- SDK licences: `@fal-ai/client` 1.11.0 MIT, `replicate` 1.4.0 Apache-2.0, `@elevenlabs/elevenlabs-js` 2.86.0 MIT (npm registry, today). For Meshy, plain
  `fetch` is enough.
- Every prompt or concept image sent is the author's text leaving the machine. Show it, ask, and log it.

## 8. Law, stores and provenance

**Who owns a generated asset?** Probably nobody, unless a person shaped it.

- US: "the mere provision of prompts" is not authorship; human arrangement and modification can be ([Copyright Office](https://www.copyright.gov/newsnet/2025/1060.html)).
- EU: no specific rule; courts ask for human creativity ([Parliament briefing](https://www.europarl.europa.eu/thinktank/en/document/EPRS_BRI(2025)782585)).
  A Munich court refused protection to three AI logos in February 2026, on a
  [secondary account](https://legalblogs.wolterskluwer.com/copyright-blog/the-prompter-as-copyright-author-lessons-from-munich/).
- So a rival may be free to copy a raw generated mesh. Keep the record of human edits: that record is the claim. Never tell the user "you own the copyright".

**AI Act Article 50.** In force since 2 August 2026. Older systems had until
2 December 2026 for marking ([law-firm summary](https://www.lewissilkin.com/insights/2026/07/27/the-digital-omnibus-on-ai-enters-into-force-today-102nedo)).
A product launched now has no grace. Fines reach EUR 15 million or 3 % of turnover
([memo](https://www.paulweiss.com/insights/client-memos/eu-finalises-transparency-rules-for-ai-generated-content)).
From the [Commission guidelines of 20 July 2026](https://www.dirittobancario.it/wp-content/uploads/2026/07/Guidelines-European-Commission-20-July-2026.pdf), published in the
[Official Journal](https://eur-lex.europa.eu/eli/C/2026/6005) on 12 November 2026 as C/2026/6005. They are guidance, not binding law:

| Point | What it says | For us |
|---|---|---|
| 10 to 11 | Whoever offers a generative application under its own name is the **provider**, free or paid | Inkquisitor is the provider for generation it offers, even on a local or third-party model. Confirm with counsel for BYOK. |
| 23 | Open-source release does not remove Article 50 | No escape there |
| 61 | "a points cloud a 3D mesh are not required to be marked" | Meshes: no duty. The point calls them artefacts "used to generate" 3-D images. It does not mention the texture maps inside the file, and the same point calls the "individual AI-generated asset" the thing to mark. Counsel's question |
| 64 | A rendered frame is out of scope | Engine screenshots are fine |
| 68 | Source code, configuration and closed-loop production outputs are out, "for example for film, animation, games", but the **final** text, audio, image or video must be marked | Generated scripts: no. Single words, UI labels and icon-scale graphics: also out. Finished textures, concept art, sound, voice: yes |
| 72, 74 | One or several techniques; an upstream model's marks may be relied on, responsibility stays with the provider | Do not assume a local model marks anything |
| 75 to 76 | Detection must be available too, by public standard, ideally local | Ship a "check this file" command |
| 88 | Live, throwaway content in games **may** be exempt, only when it is not recorded, marking is not technically feasible, **and** the player is told | For runtime characters later |
| Deep-fake examples | Fictional forests and castles in games, and AI voices for fictional characters, are not deep fakes | A real person's face or voice is |

The voluntary [Code of Practice](https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content)
(10 June 2026) asks for at least two layers, such as signed metadata plus a hidden
watermark, and a detector that works with other providers' by [2 February 2027](https://www.paulweiss.com/insights/client-memos/eu-finalises-transparency-rules-for-ai-generated-content).
Text under about 200 tokens needs no watermark. The guidelines themselves (point 72) accept one technique if it is good enough. **This also reaches the text Inkquisitor drafts today** (submission
materials). That is outside this track; put it to counsel.

**Tools for marking:**

| Tool | Licence | Covers | Class |
|---|---|---|---|
| [`@contentauth/c2pa-node`](https://github.com/contentauth/c2pa-js) 0.12.5 (18 Dec 2026) | MIT ([opened](https://raw.githubusercontent.com/contentauth/c2pa-js/main/LICENSE)); Node 22 or later, its README asks for the patched 24.22.1 on the 24 line | signed metadata for PNG, JPEG, WebP, WAV, MP3, FLAC, MP4 and more. **Not GLB, glTF, FBX, OGG, TGA, EXR or DDS** ([formats](https://raw.githubusercontent.com/contentauth/c2pa-rs/main/docs/supported-formats.md)) | DEPEND |
| [TrustMark](https://github.com/adobe/trustmark) 0.9.2 (Sept 2026) | MIT, code and weights ([opened](https://raw.githubusercontent.com/adobe/trustmark/main/LICENSE)) | hidden image watermark | DEPEND, **through c2pa-node**, which has TrustMark encode and decode built in. No Python needed |
| [AudioSeal](https://github.com/facebookresearch/audioseal) 0.2.1 (Nov 2026) | MIT, code and weights ([opened](https://raw.githubusercontent.com/facebookresearch/audioseal/main/LICENSE)) | hidden audio watermark, mono, built around 16 kHz speech; test it on 44.1 kHz effects | DEPEND (Python) |

**Packaging hazard.** On install, `c2pa-node` runs a script that downloads a native program from GitHub with **no checksum**, and TrustMark fetches its models on
first use. For a signed desktop app, vendor both, pin their hashes, set `C2PA_LIBRARY_PATH`, and turn the script off. This repository's lock check already refuses
a new install script until it is reviewed. TrustMark's `encode()` returns raw pixels without transparency or metadata, so watermark first, put the alpha
channel back, then sign.

Engines re-encode textures and audio on import, which strips metadata. Keep the
marked original and the ledger row; do not promise that marks survive the build.
A local signing certificate will read as "unknown signer": that is honest.

**Steam.** The [content survey](https://partner.steamgames.com/doc/gettingstarted/contentsurvey)
now says "Efficiency gains through the use of these tools is not the focus of this
section." It covers AI content that ships and that players consume: art, sound,
narrative, localisation. *Pre-generated* content is described and reviewed like any
other. *Live-generated* content also needs the guardrails described. This wording
dates from [January 2026](https://www.pcgamer.com/software/ai/steam-updates-ai-disclosure-form-to-specify-that-its-focused-on-ai-generated-content-that-is-consumed-by-players-not-efficiency-tools-used-behind-the-scenes/).
**Unity Asset Store** needs AI content marked, with a two-strike rule
([policy](https://unity.com/legal/asset-store-content-transparency)). Fab asks for a
label too ([report](https://80.lv/articles/epic-games-adresses-ai-generated-content-plaguing-fab)).

## 9. What this means for the roadmap

### Version one

| Need | Ship | Not in v1 |
|---|---|---|
| Any asset | Import a file; attach it to a bible entry; validate it | |
| Level blockout | Blender primitives sized from the bible, built by our own scripts | Generated levels or worlds |
| Surfaces, skies | Poly Haven (CC0), chosen by the author | Local PBR texture models |
| Concept art | ComfyUI + FLUX.2 klein 4B, one workflow | FLUX 3, Qwen 2.1, LoRA training |
| Prop mesh | ComfyUI + TRELLIS.2, one workflow; Meshy with the user's paid key | Hunyuan, Pixal3D, Hi3D, a second vendor |
| Rig | Template skeleton and retarget | AI rigging (UniRig, later, opt-in) |
| Motion | User's own or engine library clips | Text to motion (Kimodo, later) |
| Sound | Import; then Stable Audio 3 Small SFX as an opt-in | Music generation |
| Voice | Kokoro as scratch, marked "placeholder" | Voice cloning; Bulgarian until a voice is tested |

### Subphases to write

1. **Asset ledger first.** One row per file: origin (IMPORTED, LIBRARY, GENERATED, EDITED), tool, model id, weights hash, licence id and date read, prompt and
   input hashes, cost, the bible version it came from, the author's acceptance, and later human edits. Nothing enters the engine project without a row.
2. **Model licence registry as reviewed data.** A dated JSON file like the existing trim-size and store-limit tables: SPDX or licence name, source URL, EU allowed,
   revenue line, commercial use, output terms, attribution, `reviewedAt`, `reviewedBy`. A model not in it, or marked EU-excluded or NC, is refused by
   name. A guard test plants Hunyuan, MoGe and nvdiffrast and expects a refusal.
3. **ComfyUI adapter.** Loopback only, version floor, node allowlist, our own workflow files, output copied out and re-validated, `/free` before Blender or an
   Unreal build starts. Tests run against a fake server.
4. **One cloud adapter (Meshy, API v2, by polling).** Key in the operating system's keychain, "at most" cost confirmed first, download at once, refuse free-plan output for shipping.
5. **Marking.** C2PA plus watermark for generated images and audio, a note in glTF `extras` for meshes, and a local "check this file" command.
   Watermark the loose texture files before they are packed into a model (a GLB cannot carry C2PA).
6. **Disclosure export.** Text for Steam's survey, the asset-store labels and a credits page, made from the ledger. Same idea as the existing AI-use record.
7. **Hardening.** Hostile GLB, PNG and WAV files; a hostile ComfyUI on the port; disk-full; a killed job; licence registry against files on disk.

Rules to carry over: generation starts only when the author asks; the result is a
proposal until accepted; author text goes to a third party only after it is shown;
"not assessed" when no asset was checked.

### What to drop or change in the reference roadmap

| Reference roadmap says | Change |
|---|---|
| Local 3D "completely offline" for users with strong GPUs | Keep for props only, on NVIDIA with about 16 GB. AMD and Mac: "not verified" until tested. |
| Phase 2 exit: a **rigged character** and prop pack, end to end | Change to one prop, one library surface and one template-rigged humanoid. Generated topology is not animation-ready. |
| "Automated retopology, UV unwrapping, LOD generation, and auto-rigging" | Split. Decimate, UV and LOD are tools; retopology for deformation stays an artist's job. |
| Write straight to `/Assets/Raw/` | Write to a staging folder. Unity imports anything under `Assets` at once. Move on approval. |
| ComfyUI is a plain optional integration | It needs a version floor, loopback rule and node allowlist. |
| Says nothing on model licences, EU, marking or store disclosure | Add as gates, not notes. |
| "Resource Guard pauses ComfyUI" | Good. Use `POST /free` and `/interrupt`, not killing the process. |

Also avoid `pymeshlab` as a linked library: it is GPL3 on PyPI. `trimesh` 5.2.6 and
`@gltf-transform/core` 4.5.1 are MIT.

## 10. Questions for the owner

1. Is generation in version one at all, or does version one stop at import, blockout and CC0 libraries, with generation in the next phase?
2. May the product offer models with revenue lines ($1M Stability, $5M FLUX 3), if it asks the user to confirm they are under the line?
3. Which paid 3D service does the owner hold an account with? I propose Meshy.
4. Does Inkquisitor sign the Code of Practice, or document its own measures?
5. Will the vendor obtain a recognised C2PA signing certificate, or sign locally?
6. Is a model with undisclosed training data (ACE-Step) acceptable, with a warning?

## 11. Could not verify

- GPU memory for native TRELLIS.2 in ComfyUI, and whether it works on AMD or Mac.
- Whether ComfyUI's **shipped** two-model template still loads MoGe with the switch on TRELLIS.2. It does not matter if we write our own workflow.
- Whether texture maps inside a generated GLB must be marked. The guidelines do not say. Counsel's question.
- ModelsResource's own terms (its site refused my reader), and which of its models SkinTokens used.
- Whether the Direct3D-V3 weights have a licence (the model page asked for a login).
- Whether MoGe weights fetched while labelled MIT stay MIT. Counsel's question.
- The FLUX Kommunity License text (gated); terms above are from the card and post.
- Tripo's terms (refused), Scenario's terms (not found), ElevenLabs' sound-effect terms for games (not found), Mixamo's FAQ (refused).
- LICENSE files not opened: Step1X-3D, PartCrafter, Puppeteer, MagicArticulate, Make-It-Animatable, MDM, TripoSplat, Qwen-Image-2512, Kokoro, Qwen3-TTS, BiRefNet,
  kaolin's NVIDIA file, InvokeAI, SwarmUI. Open each before use.
- Regulation (EU) 2026/1744 (the omnibus) was read only through law-firm summaries.
- Which Llama licence Kimodo's text encoder brings with it.
- Training data of TRELLIS.2 and the image models. A permissive licence on weights is not a promise about what they were trained on.

## Verification

Checked on 2026-12-28 by a second reader who tried to refute the report.

**Opened again and confirmed:** the licence files of Hunyuan3D 2.0 and 2.1, HY-Motion, TRELLIS.2, Pixal3D, Direct3D-V3 (source), TripoSG, UniRig, SkinTokens,
Kimodo (code), NVIDIA Open Model License, nvdiffrast, DINOv3, Hi3D, FLUX.2 klein 4B, Qwen-Image-2.1, ACE-Step 1.5, ComfyUI, Stability, AMASS and BONES-SEED.
Opened for the first time: c2pa-js, TrustMark, AudioSeal, comfy-mcp, meshy-mcp-server and Michelangelo. Package versions were read from npm and PyPI.
The guidelines were read point by point in the PDF text, and points 23, 61, 64 and 68 were found again in the Official Journal version.

**Changed:**

| Was | Now |
|---|---|
| SkinTokens first choice for rigging, UniRig in reserve | Swapped. SkinTokens' card says 10 % of its training data came from ModelsResource, an archive of game models |
| UniRig and SkinTokens plainly MIT | UniRig has GPL-3.0 files inside it. SkinTokens has the same-named folder with no notice. Never PORT either |
| Whether TRELLIS.2 avoids MoGe: unknown | Settled from the source: its nodes take no camera input |
| Fixed version of CVE-2026-68771: unknown | 0.26.0, by comparing the tagged source |
| Loopback treated as enough | Not enough: browser and local-program risk added, and CVE-2026-6589 |
| Meshy with webhooks, no version | API v2 only, polling. v1 ends 15 March 2027 |
| Hidden watermark needs ONNX or Python | c2pa-node does TrustMark itself; its unchecked download is a new hazard |
| Every Hunyuan service has the same licence problem | Open 2.x models yes; Tencent's own hosted 3.x is a service contract |
| "Meshes: no duty" | Still true for meshes; textures inside them flagged as open |
| Point 88 "exempt if the player is told" | Three conditions, not one |
| Direct3D-V3 "MIT" | Source only; weights licence not stated |
| No Bulgarian voice | One unproven candidate, and one mislabelled to avoid |
| Official Journal text did not load | It loads; dated 12 November 2026 |

**Added because the report missed it:** ComfyUI's official MCP server (AGPL), Meshy's official MCP server, Poly Haven's API terms, and the DINOv3 file shipped under
an MIT label.

**Not re-checked:** star counts of minor projects, SwarmUI, InvokeAI beyond its release page, Puppeteer, MagicArticulate, Make-It-Animatable, MDM, Step1X-3D,
PartCrafter, SAM 3D Objects, TripoSplat, TripoSR, SPAR3D, SDXL, YuE2, F5-TTS, MusicGen, Orpheus, the US and Munich copyright sources, and the
January 2026 date of Steam's wording.
