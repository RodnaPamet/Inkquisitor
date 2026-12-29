# REA (morluto/rea): what it does, what it does not, and how to embed it

*Researched and independently re-checked 2026-12-28 (see "Verification" at the end). A dated record, not maintained.*

## In short

- REA is an MIT-licensed reverse-engineering tool server. It runs on the user's machine and speaks MCP. Version read: `rea-agents` 7.2.0.
- It reads **code and container facts** out of a shipped program. It does not read "game design". Turning facts into mechanics, loops and economy is our own step, and the author's decision.
- For games it is good at Unity IL2CPP metadata, Unity Mono (.NET), web and Electron games, and old-console headers. It is thin on Godot (file list only) and does not decode Unity's serialized data. It **cannot open an Unreal package at all**. Other permissive tools fill these gaps: see `game-re-tools.md`.
- It offers 288 tools. Many run programs, attach debuggers, drive devices or drive a desktop. Its own hints cannot be used to filter them. We need our own list of allowed names.
- Run it as a **separate child process**, pinned, as an optional download. The npm tarball is self-contained: check its hash, unpack it, run it. No `npm install` is needed. Do not import it, do not port its readers, and do not run `rea setup`.

How this was read: the npm tarball was unpacked and read as text. A scratch install was made with lifecycle scripts off, to measure size. No REA code was run. "Package" below means a path inside `rea-agents@7.2.0` ([npm](https://www.npmjs.com/package/rea-agents/v/7.2.0)).

## 1. Project facts

| Fact | Value | Source |
|---|---|---|
| Licence | MIT, copyright 2026 morluto. File opened in the package and on GitHub | [LICENSE](https://github.com/morluto/rea/blob/main/LICENSE) |
| Latest version | 7.2.0, published 2026-12-17 | [npm registry](https://registry.npmjs.org/rea-agents) |
| First version | 0.2.1, published 2026-07-12 | same |
| Cadence | 39 npm versions, from 0.2.1 to 7.2.0, in about five months: seven new majors after 0.x. 4.0.0, 5.0.0 and 6.0.0 came out on 5, 7 and 8 October | same |
| Maintainers on npm | one account | same |
| Build provenance | `npm audit signatures` passed. The attestation names `morluto/rea`, workflow `release.yml`, branch `release/7.2.0`, on a GitHub-hosted runner, for this exact tarball | [attestation](https://registry.npmjs.org/-/npm/v1/attestations/rea-agents@7.2.0) |
| Integrity of 7.2.0 | `sha512-cI5q3PhNHIhvpKtY3tqkIDcdfo79S2gcM3xtzzkkz1YYqEyfk7uvu20niLCqvMqyS4Eel03cEfxzg3xj8Ku4pg==`. We downloaded the tarball and the hash matched | npm registry `dist` |
| Downloads | 1,245,318 in the 30 days to 2026-12-27 | [npm downloads](https://api.npmjs.org/downloads/point/last-month/rea-agents) |
| GitHub stars | the page showed 513.9k stars and 121.8k forks. That is not plausible for a repository this young. Do not use it as evidence of quality | [repo](https://github.com/morluto/rea) |
| Stability promise | none found in the parts read. Security fixes go to the latest release only | [SECURITY.md](https://github.com/morluto/rea/blob/main/SECURITY.md) |
| Known advisories | `npm audit` reported none on 2026-12-28 | scratch install |

**The docs on `main` run ahead of the release.** The target page on `main` lists Ren'Py `.rpa`, Minecraft region files and LuaJIT 2.x ([supported targets](https://github.com/morluto/rea/blob/main/docs/reference/supported-targets.md)). The changelog files Ren'Py and Minecraft under "Unreleased" ([changelog](https://github.com/morluto/rea/blob/main/CHANGELOG.md)). None of the three is in the 7.2.0 package. Plan from the pinned package, never from the web docs.

## 2. Install footprint, Node and operating systems

| Item | Value | Source |
|---|---|---|
| Tarball / unpacked | about 51 MB / 209,872,602 bytes, 11,551 files | npm registry `dist` |
| Size trend | Unpacked: 5.9 MB in 6.0.0, 49 MB in 6.8.0, 190 MB in 6.9.0, 202 MB in 7.0.0, 210 MB in 7.2.0. The jump is at 6.9.0 (10,585 files), when dependencies were bundled | npm registry `dist` |
| Installed, Linux x64 | `npm install`: 243 MB with optional packages (Frida included), 201 MB with `--omit=optional`. Plain unpack of the tarball: 234 MB, no Frida | scratch install |
| Node | `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1`. Refuses to start on any other version | package `package.json`, `scripts/lib/runtime-admission.mjs` |
| Bun | CI tests only Node | [installation](https://github.com/morluto/rea/blob/main/docs/getting-started/installation.md) |
| Install scripts | none run by REA itself. The optional `frida` package has one | package `package.json` |
| Systems | Windows, macOS, Linux. On Alpine (musl) the project tried start-up and ELF inspection only, on Node 26 | [supported targets](https://github.com/morluto/rea/blob/main/docs/reference/supported-targets.md) |
| Windows helper | On Windows, JavaScript/Electron analysis and SQLite reading need the bundled `rea-windows-x64.node`. **It is not code-signed**, and REA's own error text says Smart App Control or App Control can block it | package `dist/process/PrivateRuntimeRoot.js`, `dist/windows/WindowsNativeLoader.js`, PE header |
| Windows on ARM | that helper loads only in x64 Node. Ship x64 Node there | supported targets |
| macOS 12 to 13.4 | must use Node 22 | installation page |

- The reference roadmap suggests a Bun/Node sidecar. **Run REA on Node, not Bun**: the code knows about Bun, but the project's CI never tests it. Our repo allows Node 24.0 and up; REA needs 24.22.1 and up.
- **Simplest install: use the tarball itself.** It carries all 133 runtime packages of its own lock file, and Frida is not among them. Check the hash, unpack, run `scripts/rea.mjs` with our Node. This needs no npm. (We checked the files; we did not start it.)
- `npm install --omit=optional` is also safe for us. It drops Frida and the platform builds of `node-pty` and `@napi-rs/lzma`. Those serve only terminal capture (denied) and `.deb` files. **LZMA Unity bundles are decoded by `lzma-purejs`, plain JavaScript that is always bundled** (package `dist/compression/LzmaUnityBlock.js`; `@napi-rs/lzma` is loaded only by `dist/deb/xzDecoder.js`). An earlier draft of this report said the opposite.
- **REA reads a settings file even with a clean environment**: `$XDG_CONFIG_HOME/rea/rea.json`, else `~/.config/rea/rea.json` (package `dist/main.js`, `dist/application/UserConfigurationLocation.js`). It can name helper programs, and a broken file stops the server. Point `XDG_CONFIG_HOME` at our own empty folder.

## 3. Transport and session model

**stdio** (the default, `rea mcp`)
- One process serves one client. When stdin closes, it waits up to 30 seconds for running calls. SIGINT and SIGTERM stop it at once (package `dist/main.js`).
- The client must accept messages of 10 MiB. `REA_MCP_MAX_RESPONSE_BYTES` can only raise that ([contracts](https://github.com/morluto/rea/blob/main/docs/reference/mcp-contracts.md)).
- Default budgets: initialise 15 s, `tools/list` 5 s, first catalogue 20 s.

**HTTP** (`rea mcp --http`)
- Streamable HTTP at `/mcp`, on 127.0.0.1 and a free port by default. One live session at a time: a new client replaces the old one.
- **No TLS and no client authentication**, and the session id is not an isolation boundary, by the project's own words ([SECURITY.md](https://github.com/morluto/rea/blob/main/SECURITY.md)). Do not use it.

**Session**
- One target is open at a time. Evidence and Unknowns live in memory for that connection.
- The static readers we want take a `path` and need no open target. `open_binary` binds an analysis engine and may start one, such as Ghidra. Version one can leave it out; only `extract_artifact` and the G tools need it.
- `close_binary` drops the engine and keeps the evidence. `reset_investigation` drops everything. Export and import of a bundle file carry evidence to a new session.
- A result over 32 KiB comes back as a summary. `inspect_analysis_view` pages the rest (`REA_AGENT_RESULT_BUDGET_BYTES`).
- An error carries `retry_class`: `same_call`, `change_first`, `never` or `unknown_outcome` ([contracts](https://github.com/morluto/rea/blob/main/docs/reference/mcp-contracts.md)).
- `binary_session` takes `expected_package_version` and `expected_catalog_digest`. The digest for the **full** 7.2.0 catalogue is `a50c4c865b64c20086b3d8fbd7386d051bf2c4946c003bc17ac488365febfc38` (package `dist/mcp-catalog.json`).
- **Do not combine that digest with `REA_MCP_TOOL_FAMILIES`.** With families narrowed, the server computes a different digest over the narrowed set (package `dist/contracts/catalog/catalogIdentity.js`), so the full digest would never match. Record the digest of our own configuration once, in the hardening subphase, and pin that.
- A mismatch is **not an error**. The call succeeds, and the reply says so in `server_identity.alignment` (`state`, `reasons`). Our code must read it.
- Six prompts: `investigate_feature`, `compare_application_versions`, `verify_reconstruction`, `trace_crash`, `audit_residual_unknowns`, `prepare_bounded_process_capture`.

## 4. Effects, annotations and trust

- Each tool declares effects: changes target, changes session, writes files, starts a process, uses the network, changes UI, may discard data, runs foreign code, changes a device (package `dist/contracts/toolEffects.js`). They become the MCP hints.
- **Only 9 of 288 tools say `readOnlyHint: true`**, because storing evidence counts as changing the session. 42 say `destructiveHint: true`; `open_binary` and `close_binary` are among them. Hints cannot be our filter.
- `REA_MCP_TOOL_FAMILIES` limits which families are offered, and tools outside them are disabled in the server. It is too coarse: `native` mixes safe PE readers with an unrestricted GDB console. `session` mixes evidence tools with running a command.
- REA leaves permission to the host. It "is not a general-purpose sandbox", and it has the full rights of the account that runs it ([SECURITY.md](https://github.com/morluto/rea/blob/main/SECURITY.md)). It will read any path it is given.
- Results that carry target content are marked `_meta.provenance.untrusted_content`. A game's strings can hold a prompt injection. Our guard and fence must cover them.

## 5. The complete MCP tool catalogue (7.2.0)

Every tool in `dist/mcp-catalog.json`, with REA's own description shortened by script. The letter is **our** proposed verdict:

- **A** (36): static; a model may reach it, but only through our own wrappers.
- **G** (32): the same, and only when the user has installed Ghidra. Second release.
- **H** (11): our app code calls it. Never the model.
- **N** (110): not needed for games. Off.
- **X** (99): denied. It runs, attaches, captures, drives a device or desktop, edits a database, or writes files from foreign input.

| Family | Tool | Tool | Tool | Tool |
|---|---|---|---|---|
| **direct (43)** | `annotate_native_function` X Atomically rename one function, set its prototype and/or… | `define_native_data_types` X Add caller-authored C struct, union, enum and typedef… | `inspect_native_load_image` N Inspect provider source digests, loaded mappings,… | `inspect_native_data_type` N Inspect one recovered or caller-defined type by exact… |
|  | `inspect_native_instruction` N Inspect bytes, mnemonic, operand tokens, flow and typed… | `resolve_native_call_targets` N Resolve one explicit static call site using typed provider… | `search_instructions` G Find analyzed instructions by mnemonic, operand text and… | `address_name` G Resolve the primary analyzed name at a code or data address |
|  | `comment` N Read the regular analysis comment at an explicit address, or… | `current_address` N Return Hopper's current cursor address for the selected… | `current_procedure` N Return the analyzed procedure containing Hopper's current… | `current_document` N Return the document currently selected by REA's Hopper bridge |
|  | `goto_address` X Move Hopper's GUI cursor to a mapped address | `inline_comment` N Read the inline instruction comment at an explicit address,… | `list_bookmarks` N List every bookmark in the selected Hopper document | `list_documents` N List provider program or document identities |
|  | `list_names` G List every analyzed memory and external symbol | `list_procedures` G List every analyzed procedure | `list_segments` G List segments or memory blocks using exclusive end addresses | `list_strings` G List every provider-reported string object or candidate, or… |
|  | `next_address` N Return the next analyzed object address after an explicit… | `prev_address` N Return the previous analyzed object start before an explicit… | `procedure_address` G Resolve an unambiguous procedure symbol name or… | `procedure_assembly` G Return assembly for one analyzed procedure identified by… |
|  | `procedure_callees` G Return the provider's resolved direct callees for one… | `procedure_callers` G Return the provider's resolved direct callers for one… | `procedure_info` G Return provider metadata for one procedure identified by… | `read_function_instructions` G Return every raw instruction for one analyzed procedure |
|  | `search_bytes` G Find masked byte signatures in initialized analyzed memory | `read_bytes` G Read analyzed bytes from one provider-normalized virtual… | `address_to_file_offset` N Map one provider-normalized virtual address to its original… | `procedure_references` G Return incoming or outgoing reference edges for one procedure |
|  | `procedure_pseudo_code` G Decompile one analyzed procedure by symbol or… | `resolve_containing_procedure` G Resolve an arbitrary address, including an interior… | `search_procedures` G Find analyzed procedures by literal name | `search_strings` G Find provider-reported strings by literal text |
|  | `set_address_name` X Assign an analyst name to one mapped hexadecimal address and… | `set_addresses_names` X Assign analyst names to multiple mapped addresses in one call | `set_bookmark` X Create or update a bookmark at a mapped hexadecimal address… | `set_comment` X Write a regular analysis comment at a hexadecimal address |
|  | `set_inline_comment` X Write an inline instruction comment at a hexadecimal address | `unset_bookmark` X Remove the bookmark at a mapped hexadecimal address | `xrefs` G Return analyzed references to a code or data address |  |
| **enhanced (16)** | `inspect_native_dispatch_metadata` N Read Objective-C and Swift dispatch metadata from the… | `get_objc_classes` N Find Objective-C class labels, optionally by literal substring | `get_objc_protocols` N Discover and deduplicate Objective-C and Swift protocol labels | `batch_decompile` G Decompile an explicit list of procedure symbols/addresses in… |
|  | `decompile_all` X Export pseudocode for all or selected analyzed functions to a… | `get_call_graph` G Traverse the provider-observed caller or callee graph from… | `analyze_swift_types` N Classify analyzed Swift procedure names into classes,… | `find_xrefs_to_name` G Find references to an analyzed symbol name |
|  | `binary_overview` G Summarize the bound document, complete provider-inventory… | `analyze_function` G Inspect one native function by symbol or provider-returned… | `inspect_native_api` N Inspect recovered parameter/return boundary types and… | `inspect_procedure_hardware_instructions` N Extract and classify non-MMIO architectural hardware… |
|  | `trace_feature` G Search procedure/string inventories for the complete literal… | `trace_call_path` G Resolve start and optional goal symbols or addresses, then… | `trace_native_ui_action` N Trace one unique compiled UI action, object ID, native symbol… | `trace_native_values` G Trace static value dependencies across resolved calls from… |
| **native (51)** | `observe_native_ui` X Observe one already-running native app window by PID/window… | `capture_native_ui_scenario` X Interact with one exact native app window on macOS | `sample_windows_process` X Sample one already-running Windows process read-only by PID,… | `observe_native_calls` X Launch the active Mach-O under LLDB and record selected… |
|  | `inspect_macho` N Inspect Mach-O slices, load commands, linkage, build… | `inspect_signature` N Inspect the selected Mach-O slice's signing identity, hashes,… | `inspect_plist` N Parse Info.plist from an open binary or bundle | `list_architectures` N List thin/universal Mach-O slices |
|  | `demangle_swift` N Demangle an ordered list of single-line Swift symbols | `inspect_with_objdump` X Inspect a local artifact | `execute_rizin_command` X Run one caller-selected Rizin command on a local artifact | `list_cutter_sessions` X Find live REA bridge sessions in Cutter |
|  | `cutter_command` X Run one arbitrary Rizin command in a selected Cutter session | `start_gdb_session` X Start a persistent caller-supplied GDB session | `gdb_console` X Run one unrestricted command in a persistent GDB session | `gdb_session_status` X Return the observed lifecycle state and bounded recent MI… |
|  | `close_gdb_session` X Close the owned GDB process after verifying the inferior state | `start_rizin_debug_session` X Start a persistent Rizin debugger for one selected… | `rizin_debug_command` X Run one unrestricted command in a persistent Rizin debugger | `rizin_debug_session_status` X Return observed lifecycle state and bounded recent NUL-framed… |
|  | `close_rizin_debug_session` X Close the REA-owned Rizin debugger after verifying no… | `inspect_devicetree` N Inspect an explicit local flattened devicetree blob | `inspect_pe_load_config` N Inspect PE32/PE32+ TLS callbacks and sized load configuration | `inspect_pe_overlay` A Report the overlay appended after a PE32/PE32+ image |
|  | `inspect_binary_hardening` N Inspect static hardening declarations in a local ELF, PE or… | `inspect_native_initializers` N List declared initializer/finalizer functions in a local… | `inspect_elf_notes` N Inspect one explicit local ELF32/ELF64 image's PT_NOTE… | `inspect_dwarf_units` N Inspect DWARF 2 |
|  | `identify_native_toolchain` N Identify whether a local ELF, PE or Mach-O image was built by… | `inspect_elf_debug_link` N Inspect one explicit local ELF32/ELF64 image for separate… | `inspect_elf_unwind_ranges` N Inspect ELF32/64 | `inspect_pe_unwind_ranges` N Inspect the x64 PE exception directory |
|  | `inspect_macho_function_starts` N Decode LC_FUNCTION_STARTS and LC_DATA_IN_CODE for one thin… | `inspect_apple_ips` N Inspect a local Apple | `inspect_kernel_module` N Inspect an uncompressed local ELF32/64 ET_REL Linux kernel… | `inspect_elf_dependencies` N Inspect one explicit local ELF32/ELF64 ET_EXEC or ET_DYN… |
|  | `inspect_kernel_build_config` N Inspect a local Linux kernel image | `inspect_byte_entropy` A Inspect Shannon byte entropy for one explicit local file… | `inspect_file_strings` A List printable strings in one explicit local file offline, in… | `inspect_pe_certificates` N Inspect a local PE32/PE32+ certificate directory |
|  | `inspect_pe_imports` A Inspect local PE32/PE32+ standard and delay-load imports | `inspect_windows_shortcut` N Inspect a local Windows Shell Link | `inspect_uniffi_library` N Recover the interface a Rust library exposes | `inspect_pe_resources` A Inspect a local PE32/PE32+ resource tree |
|  | `inspect_native_exports` A Inspect PE/ELF exports | `inspect_binary_layout` N Inspect static ELF section/segment, symbol, relocation,… | `inspect_recorded_crash` N Inspect a saved Linux ELF64 little-endian amd64/AArch64 core | `inspect_esp_nvs` N Decode an ESP-IDF v1/v2 Non-Volatile Storage |
|  | `inspect_firmware_architecture_candidates` N Propose ranked CPU family, word-size, byte-order, and… | `inspect_firmware_vector_table` N Decode an ARM M-profile | `inspect_firmware_mmio` N Find the MMIO peripheral addresses a raw firmware image… |  |
| **artifact (34)** | `audit_release_exposure` N Report what static analysis of a shipped application artifact… | `inspect_labview_artifact` N Inspect the RSRC container of a local LabVIEW artifact | `inspect_artifact` A Inventory an archive, app package, directory, firmware… | `extract_artifact` H Write all or selected regular files from the active supported… |
|  | `decode_interface_builder` N Decode compiled storyboard and nib archives inside the active… | `inspect_keyed_archive` N Inspect one Foundation keyed archive plist in the active… | `inspect_asset_catalog` N Inspect compiled Assets | `trace_dylib_resolution` N Trace how dyld would resolve each Mach-O dylib load for the… |
|  | `inspect_desktop_application` A Identify runtime candidates and next probes in a local… | `inspect_evm_interface` N Infer interface candidates from explicit local flat EVM… | `inspect_go_binary` N Read embedded Go compiler, module, dependency/replacement and… | `inspect_il2cpp_metadata` A Inspect Unity IL2CPP metadata versions 24/27/29/31/39,… |
|  | `inspect_model_artifact` N Inspect GGUF v2/v3, safetensors, PyTorch checkpoint | `inspect_gpu_code_objects` N Inspect CUDA/HIP code objects in local ELF/PE, fatbins,… | `inspect_rust_binary` N Read the embedded cargo-auditable crate dependencies of a… | `inspect_python_pyc` A Inspect local CPython 3 |
|  | `inspect_deb_package` N Inspect a local Debian | `inspect_nuget_nupkg` N Inspect a local NuGet | `inspect_python_wheel` N Inspect a local Python wheel | `inspect_vsix_package` N Inspect a local VS Code |
|  | `inspect_baml` N Inspect a local WPF BAML document | `inspect_oci_image_layout` N Inspect a local OCI image-layout directory | `inspect_yara_matches` N Scan one local file | `inspect_erlang_beam` N Inspect an Erlang BEAM IFF file |
|  | `inspect_v8_code_cache` A Inspect a local bytenode | `inspect_maven_gradle_metadata` N Inspect a local Maven pom | `inspect_wasm_artifact` A Validate and inspect local WASM | `compare_wasm_interfaces` A Compare typed core WASM import/export names, kinds and exact… |
|  | `inspect_apk_signature` N Inspect declared APK v1/v2/v3/v3 | `inspect_sqlite_database` A Inspect a local SQLite snapshot and sibling WAL | `inspect_packet_fields` X Find protocols or field definitions registered in installed… | `inspect_packet_capture` X Extract caller-selected TShark fields from a saved packet… |
|  | `inspect_signal_decoders` X List installed sigrok decoder IDs/names, or supply an exact… | `decode_signal_recording` X Decode a saved logic/signal recording |  |  |
| **managed (9)** | `recover_protobuf_descriptors` A Recover the protobuf FileDescriptorProtos a managed assembly… | `inventory_managed_features` A List a managed assembly's feature surface from its metadata… | `inspect_managed_artifact` A Inspect PE/CLI identity, classification and metadata… | `inspect_managed_members` A Inspect PE/CLI types, members, signatures, CIL… |
|  | `inspect_managed_native_boundaries` A Inspect PE/CLI ModuleRef, ImplMap/PInvoke declarations, CLI… | `compare_managed_members` A Compare two authenticated inspect_managed_members Evidence… | `verify_managed_native_boundaries` N Verify managed P/Invoke/native-boundary declarations against… | `import_managed_reconstruction` N Import decompiler-produced managed reconstruction against… |
|  | `project_managed_application_graph` N Project authenticated managed artifact, member, and… |  |  |  |
| **firmware (2)** | `inspect_firmware_regions` N Inspect signature candidates in a local firmware file | `extract_firmware` X Extract selected local firmware bytes |  |  |
| **uefi (3)** | `inspect_uefi_firmware` N Map PI firmware volumes, FFS files, section chains, AMD PSP… | `extract_uefi_firmware` X Extract FFS bodies and section payloads from a local UEFI… | `inspect_uefi_nvram` N Map AMI NVAR chains and TianoCore EDK2 / OVMF… |  |
| **android (6)** | `inspect_android_jni_bindings` N Link an APK's DEX native declarations to Java_* exports and… | `inspect_android_package` N Inspect APK package/SDK/permission declarations, decoded… | `search_android_classes` N Search top-level decompiler class-name rows in an explicit… | `inspect_android_class` N Inspect one exact Android class's methods, fields, inner… |
|  | `inspect_android_method` N Decompile one Android method, | `trace_android_references` N Trace incoming static using nodes to an exact Android class… |  |  |
| **pcap (2)** | `inspect_pcap_client` X Inspect the caller-selected tshark and capinfos binaries | `inspect_pcap_capture` X Summarize a saved pcap/pcapng snapshot |  |  |
| **flutter (2)** | `identify_flutter_build` N Identify a Flutter app's build facts by pure parsing | `inspect_dart_aot` N Inspect one APK ABI's Dart AOT snapshot |  |  |
| **frida (9)** | `list_frida_devices` X List Frida devices currently available to this host,… | `list_frida_processes` X List processes observed on a selected Frida device or… | `start_frida_session` X Attach Frida to one selected process or spawn one selected… | `load_frida_script` X Load caller-supplied JavaScript into a Frida session |
|  | `resume_frida_session` X Resume the process created by a paused Frida spawn session | `unload_frida_script` X Unload one caller-selected Frida script from a live session | `frida_session_status` X Read observed Frida session state on each call | `close_frida_session` X Unload session scripts and attempt to detach REA's Frida… |
|  | `instrument_with_frida` X Run caller-authored Frida JavaScript against a selected… |  |  |  |
| **apktool (2)** | `inspect_apktool_client` N Inspect the caller-selected apktool launcher | `decode_android_resources` X Decode APK resources |  |  |
| **jeb (4)** | `inspect_jeb_client` X Inspect the running JEB client serving MCP | `open_jeb_project` X Open or create a JEB project from an artifact file or existing | `list_jeb_units` X List project units by stable unit path and type, | `decompile_jeb_item` X Decompile one type or method to engine pseudo-code using its… |
| **adb (24)** | `inspect_adb_client` X Inspect the caller-selected adb client | `list_adb_devices` X List attached devices exactly | `inspect_adb_device` X Inspect one device's build identity | `list_adb_packages` X List installed packages on one device |
|  | `pull_adb_package` X Pull one installed package's complete APK set | `read_adb_logcat` X Read a bounded dump of the device log | `inspect_adb_package` X Inspect installed-package versions, install times, installer,… | `pull_adb_file` X Pull one absolute device path |
|  | `push_adb_file` X Push one local file to an absolute device path | `capture_adb_screen` X Capture one frame of the device screen | `list_adb_processes` X List running processes exactly | `list_adb_directory` X List the immediate children of one absolute device directory,… |
|  | `list_adb_features` X List the device's declared hardware and software features | `list_adb_services` X List the device's binder services | `inspect_adb_display` X Read physical and override size/density from `wm size` and… | `inspect_adb_window` X Report the window manager's focus declarations |
|  | `read_adb_setting` X Read one settings value | `collect_adb_bugreport` X Collect one device-generated bugreport archive | `resolve_adb_packages` X Find installed packages by case-insensitive package-name… | `install_adb_package` X Install one local APK on the device |
|  | `uninstall_adb_package` X Request package removal for user 0 | `start_adb_app` X Start one installed app's resolved launcher activity | `start_adb_activity` X Start an intent | `stop_adb_app` X Force-stop every process of one package |
| **browser (12)** | `list_browser_targets` X List pages exposed by one loopback Chrome DevTools Protocol… | `inspect_web_page` X Passively inspect one selected page target | `analyze_web_bundle` N Recover a static chunk graph, route/endpoint candidates,… | `observe_web_session` X Arm a CDP observation window of the requested duration while… |
|  | `discover_webmcp_tools` X Passively inventory every page-registered WebMCP tool and its… | `compare_web_captures` N Compare two passive page inspections or two recorded browser… | `capture_web_screenshot` X Capture the current visible viewport of one configured page | `compare_web_screenshots` N Compare two self-verifying PNG screenshot artifacts |
|  | `capture_browser_scenario` X Drive a browser scenario when passive observation cannot… | `observe_web_execution` X Instrument one selected CDP page for a finite, externally… | `inspect_web_event_listeners` X Inspect listeners registered directly on the first… | `inspect_web_network_capture` N Inspect a saved local HAR 1 |
| **electron (6)** | `list_electron_targets` X List every Electron file | `inspect_electron_page` X Passively inspect one Electron file page by supplying its… | `analyze_javascript_application` A Build a static application graph from a local ASAR or… | `reconcile_javascript_runtime` N Reconcile verified static JavaScript application graphs |
|  | `capture_electron_scenario` X Launch and exercise an owned Electron app when passive… | `inspect_electron_fuses` A Inspect packaged Electron fuse bytes in one local macOS app… |  |  |
| **javascript-runtime (2)** | `list_javascript_runtime_targets` X List every eligible Node/Electron V8 Inspector target from an… | `observe_javascript_runtime` X Passively observe loaded-script and execution-context… |  |  |
| **application (36)** | `inspect_analysis_settings` H Inspect REA's editable runtime admission sizes, deadlines and… | `update_analysis_settings` H Atomically set or reset editable runtime defaults for new work | `inspect_analysis_view` A Read summaries, selected facts, or pages from completed… | `inspect_api_contract` N Inspect declared APIs in local OpenAPI JSON or GraphQL SDL |
|  | `inspect_evtx_archive` N Inventory the records of one local Windows Event Log | `inspect_ntfs_journal` N Inspect USN V2/V3/V4 records from a local acquired NTFS… | `inspect_playwright_trace` N Inspect a local Playwright v10 trace ZIP offline, | `search_guidance` A Find installed REA workflow guidance by query words |
|  | `guided_workflows` A List or render REA's existing guided workflows | `read_guidance_section` A Retrieve a section selected by search_guidance from the… | `trace_application_feature` A Trace a typed literal seed | `trace_javascript_semantics` A Trace static JavaScript data-flow, direct call/return, and… |
|  | `compare_application_versions` A Compare two authenticated JavaScript Application Graph… | `compare_static_and_observed_endpoints` N Compare static JavaScript endpoints | `compare_source_to_bundle` N Map committed historical source to an authenticated… | `compare_javascript_export_shapes` A Compare static return-property shapes for one exact… |
|  | `build_reconstruction_obligation_ledger` N Build a deterministic reconstruction-obligation ledger from… | `evaluate_reconstruction_coverage` N Check evidence-backed reconstruction coverage for one named… | `project_android_application_graph` N Build a static Android application inventory from the… | `project_apple_application_graph` N Build a static Apple application inventory from the… |
|  | `project_harmony_application_graph` N Build a static HarmonyOS inventory from the authenticated… | `trace_web_source_location` N Map one generated position in an exported script | `trace_web_module_imports` N Resolve native ES imports/re-exports from one script in a… | `export_web_scripts` X Export JavaScript bytes already retained in one… |
|  | `export_environment_bundle` X Write an agent environment bundle from… | `recover_javascript_sources` X Recover readable modules from local UTF-8 JavaScript bundles… | `start_build_computer` X Start a local agentenv computer, installing/downloading app… | `act_on_build_computer` X Act on a running build computer |
|  | `start_build_capture` X Launch the app under capture on a request-built computer | `mark_build_checkpoint` X Checkpoint the running capture under a unique name | `stop_build_capture` X Close the captured app and finish its capture | `export_build_environment` X Export the stopped capture and given tasks |
|  | `check_build_task` X Evaluate saved-state task checks or run a screen_judge | `record_build_consent` X Record a consent the person gave, in their own words, after… | `close_build_computer` X Tear down a build computer and discard its state, cancelling… | `measure_build_task` X Measure how hard an exported bundle's task is for a model |
| **session (25)** | `close_binary` H Release the active engine and owned resources while retaining… | `reset_investigation` H Discard retained Evidence and Unknown revision history,… | `binary_session` H Inspect current target, provider capabilities, analysis and… | `open_binary` H Open a validated local artifact or analysis database and bind… |
|  | `open_bundle_resources` N Open a local app bundle for read-only plist, Interface… | `export_evidence_bundle` H Atomically write the session's deterministic Evidence bundle… | `import_evidence_bundle` H Read the JSON bundle at the supplied local path, validate… | `capture_process_scenario` X Run a caller-selected command under a PTY |
|  | `compare_process_captures` N Compare compatible process captures, inline or by retained id | `compare_artifacts` A Compare complete artifact inventories by occurrence path,… | `cluster_artifacts` A Cluster two or more labelled artifact inventories by exact… | `compare_functions` G Compare two explicit analyze_function Evidence records or… |
|  | `compare_bundles` A Compare two canonical Evidence bundles by exact record… | `find_changed_behavior` N Aggregate validated process, artifact, and function… | `build_call_path` G Build the shortest direct-callee paths from complete… | `correlate_static_and_runtime` N Evaluate every explicit caller-declared hypothesis between… |
|  | `verify_reconstruction` N Verify a finite typed behavioral, structural, and visual… | `list_unknowns` A List tracked questions' current revisions in deterministic ID… | `record_unknown` H Create one deterministic residual unknown and immutable… | `update_unknown` H Append a full-state revision to one tracked question, |
|  | `verify_unknown_resolution` A Check a tracked question's current resolution against bundled… | `get_evidence_bundle` A Read retained Evidence and tracked questions | `get_navigation_context` N Return the selected document, current address, and… | `inspect_address_context` G Inspect one explicit reproducible address for its analyzed… |
|  | `match_native_functions` G Pair two retained list_procedures inventories by unique exact… |  |  |  |

The tool list alone is about 555 KB of JSON (the catalogue file is 1.0 MB). Never hand it to a model.

Notes on the A list: `inspect_wasm_artifact` works only if WABT is installed. `inspect_artifact`, `analyze_javascript_application`, `inspect_sqlite_database` and `compare_artifacts` start helper processes of REA's own, or may do so, so the sandbox must allow our Node to start itself and to write a temp folder.

## 6. Evidence, bundles and Unknowns

This is the best idea in REA, and close to our own rule that a claim cites its source. Schemas: package `dist/domain/evidence.js`, `evidenceBundle.js`, `residualUnknown.js`.

**Evidence record** (format revision 2, strict)

| Field | Meaning |
|---|---|
| `evidence_id` | `ev_` plus SHA-256 of the record's canonical content |
| `evidence_format` | the number 2 |
| `subject` | `identity` (file with hash, directory, URL, process, session or unknown), `name`, `local_path` |
| `provider` | id, name and version of what produced it |
| `analysis_profile` | the versioned settings used, or null |
| `predicate_type`, `operation`, `parameters` | what was asked |
| `caller_input_path(s)`, `provider_selection` | how it was called. Outside the id |
| `raw_result`, `normalized_result` | the answer |
| `confidence` | `observed`, `derived` or `inferred` |
| `authority` | `shipped-artifact`, `controlled-replay`, `historical-reference`, `external-service` or `analyst-inference` |
| `environment` | platform, architecture and isolation, or null |
| `limitations` | plain sentences saying what was not checked |
| `relationship_coverage` | how complete a relation set is, or null |
| `locations` | address, address range, member path, file offset or offset range |
| `evidence_links` | other `ev_` ids it rests on |

**Bundle**: `evidence_format`, `artifacts`, `providers`, `environments`, `scenarios`, `captures`, `unknowns`, `records`. It is sorted, and a duplicate or non-canonical file is refused. **An older format is refused with no migration**; the user must run the analysis again.

**Unknown record** (append-only revisions)

| Field | Meaning |
|---|---|
| `unknown_id`, `revision`, `previous_revision_digest`, `revision_digest` | identity and history chain |
| `scope_digest`, `domain`, `comparison_conclusion_scope`, `question` | what is not known, and where |
| `status` | `open`, `investigating`, `blocked`, `contradicted` or `resolved` |
| `severity` | `low`, `medium`, `high` or `critical` |
| `supporting_evidence_ids`, `contradicting_evidence_ids`, `mutation_evidence_ids` | the evidence each way, and for the edit |
| `required_authority`, `required_confidence`, `required_environment` | what would settle it |
| `recommended_probes` | operation and reason |
| `relationships` | links to other unknowns |
| `resolution` | `verified` (needs evidence), `withdrawn` or `out-of-scope`, with a reason |

**Privacy**: `local_path` holds the user's absolute path. Remove it before anything is shared or sent to a model.

## 7. CLI

- 231 commands (package `dist/recordedCliCommandRegistrations.js`). Most are a tool name with hyphens, such as `inspect-il2cpp-metadata`. A few differ: `inspect`, `analyze`, `decompile`, `function`, `trace`, `compare`, `evidence-export`, `evidence-import`, `capture-process`, `environment-*`, plus `setup`, `config`, `doctor`, `update`, `uninstall`.
- `--json` gives JSON. `--detail complete` turns off the summary. `--evidence_output <path>` writes a bundle.
- Exit status: 0 for success and 1 for failure in the code read. `audit-release-exposure` also uses 3. A broken pipe gives 141.
- Good for one-shot calls and for making test fixtures. Poor for an investigation, since each call starts cold.

## 8. Limits and environment variables

| Limit (default) | Value |
|---|---|
| IL2CPP metadata file / output / native binary | 256 MiB / 64 MiB / 1 GiB |
| UnityFS block decode / directory buffers | 64 MiB / 16 MiB ([unityfs](https://github.com/morluto/rea/blob/main/docs/unityfs.md)). An LZMA bundle is often one block, so **a bundle over 64 MiB unpacked lists its files but their bytes cannot be read** |
| Members per container | 100,000 |
| Input elements per call | 1,024 |
| User regular expression | 5 s, 128 MiB worker heap |
| Ghidra start / Hopper start | 330 s / 120 s |

Many can be changed with `update_analysis_settings`, and the change is lost on restart.

| Group | Variables (package `dist/config/environment.js`) |
|---|---|
| Server | `REA_MCP_TOOL_FAMILIES`, `REA_MCP_TOOL_CATALOG_PROFILE`, `REA_MCP_OUTPUT_SCHEMA_PROFILE`, `REA_MCP_MAX_RESPONSE_BYTES`, `REA_MCP_MAX_INPUT_ELEMENTS`, `REA_MCP_INITIALIZE_BUDGET_MS`, `REA_MCP_TOOLS_LIST_BUDGET_MS`, `REA_MCP_FIRST_CATALOG_BUDGET_MS`, `REA_AGENT_RESULT_BUDGET_BYTES`, `REA_ARTIFACT_MEMBER_COUNT`, `REA_LOG_LEVEL` |
| HTTP | `MCP_HOST`, `MCP_PORT`, `MCP_ALLOWED_HOSTS` |
| Engines | `REA_ANALYSIS_PROVIDER`, `GHIDRA_INSTALL_DIR`, `JAVA_HOME`, `REA_GHIDRA_*`, `HOPPER_LAUNCHER_PATH`, `REA_IDA_MCP_CONFIG`, `REA_KUNA_COMMAND`, `REA_JEB_MCP_URL` |
| Helpers | `REA_ILSPY_CMD_PATH`, `REA_JADX_MCP_JAR`, `REA_WAKARU_COMMAND`, `REA_WABT_BIN_DIRECTORY`, `REA_APKTOOL_COMMAND`, `REA_ADB_PATH`, `REA_GDB_COMMAND`, `REA_RIZIN_COMMAND`, `REA_BINWALK_COMMAND`, `REA_YARA_COMMAND`, `REA_TSHARK_COMMAND`, `REA_SIGROK_COMMAND`, `REA_MITMDUMP_COMMAND`, `REA_BROWSER_EXECUTABLE` |
| Updates | `NO_UPDATE_NOTIFIER` |

## 9. Telemetry and network

- **No telemetry code was found** by searching the package (twice, by two readers). The project says it does not upload the app ([FAQ](https://rea.tools/faq/)). The FAQ says nothing about telemetry either way.
- The CLI asks the npm registry for a newer version, at most once a day. `NO_UPDATE_NOTIFIER=1` stops it. The MCP server was not seen to do this.
- Other network code belongs to tools we deny (browser, build computer) or to setup (a Hopper download, after approval).
- **What we send a model is our own egress.** A facts summary of a commercial game sent to a cloud model leaves the machine. Say so on screen.
- `rea setup` edits the config files of other agent programs in the user's home folder. Never run it.

## 10. Optional engines (none is bundled)

| Engine | Licence as REA records it | Use for us |
|---|---|---|
| Ghidra 12.2+ with a 64-bit JDK | Apache-2.0 | Optional later. The user installs it. Windows support is experimental; macOS needs a manual build of the decompiler ([installation](https://github.com/morluto/rea/blob/main/docs/getting-started/installation.md)) |
| ILSpy | MIT | Optional. Gives C# text for Unity Mono games |
| Kuna | Apache-2.0 | No native Windows build. Watch only |
| WABT | Apache-2.0 | Needed for `inspect_wasm_artifact` |
| Hopper, IDA Pro, JEB | proprietary | Avoid. JEB's terms limit sharing its output |
| Frida | LGPL-2.0 with wxWindows exception | Avoid. It injects code into a running game |
| GDB, Rizin/Cutter, Unicorn | GPL or LGPL family | Avoid. Debugging is out of scope |
| Binwalk, Unblob, YARA, TShark, sigrok, mitmproxy, Apktool, JADX, adb | mixed | Not needed |

## 11. Game relevance, precisely

| Target | What 7.2.0 gives | What it does not |
|---|---|---|
| Which engine is it? | `inspect_desktop_application` recognises Unity Mono, Unity IL2CPP, Unreal, Godot, GameMaker, Electron and .NET from folder layout and headers | A hint, often marked `inferred` |
| **Unity IL2CPP** | Metadata versions 24, 27, 29, 31 and 39: types, methods, fields, properties, events, parameters, string literals. Can link methods to addresses in a 64-bit binary | No method bodies. Version 108 gives header and strings only. For version 27, field, parameter and return type names are blank. The project checked 2019.4.41f2 (24), 2020.3.49f1 (27), 2022.3.30f1 (29), 2022.3.62f3 (31) and 6000.4.2f1 (39), not every release; Unity 2018 files are read only on `main`. Version 108 begins with Unity 6000.6. Type names need the native binary too. Encrypted metadata is refused ([il2cpp](https://github.com/morluto/rea/blob/main/docs/il2cpp-metadata.md)) |
| **Unity Mono / .NET** | Types, members, IL, enums, user strings, call edges, protobuf descriptors | C# source needs ILSpy |
| **UnityFS bundles** | Formats 6 to 8; none, LZ4, LZ4HC, LZMA. Member list and stored bytes | No format 9, no encryption, and **no object decoding**: no prefabs, scenes, textures, meshes or ScriptableObject data ([unityfs](https://github.com/morluto/rea/blob/main/docs/unityfs.md)) |
| **Godot PCK** | Formats 1 to 4, standalone or inside the executable. File list and stored bytes | No decryption, no `.tscn`/`.scn` decoding, no GDScript bytecode. Open request: [#3631](https://github.com/morluto/rea/issues/3631) |
| **Unreal** | A name-and-header hint only: `.pak`/`.utoc` under `Content/Paks` | **No file list, no `.pak`, `.utoc` or `.ucas` reading, no uasset, no Blueprint, no DataTable, no AES.** Open request [#3625](https://github.com/morluto/rea/issues/3625); an open pull request, [#4362](https://github.com/morluto/rea/pull/4362), would list `.pak` entries only (no extraction, no IoStore, no uasset) |
| **GameMaker** | Recognises `data.win` | Nothing inside it. [#3632](https://github.com/morluto/rea/issues/3632) is open |
| **Web, JS, Electron** | The strongest area: module graph, routes, feature traces, data flow, version compare. WASM interface with WABT | Minified names stay minified. It does not rebuild the source |
| **ROMs and console files** | NES, Game Boy, GBA, DS, N64, Mega Drive, PS-X EXE, Switch NSO/NRO: header facts and stored ranges. DS file list | Nothing is run or decrypted. N64 and PlayStation code is not decoded |
| **Lua 5.1 to 5.4 bytecode** | Function list with line ranges | No disassembly, no constants. LuaJIT is not recognised in 7.2.0 |
| **Ren'Py, RPG Maker, XNB, VPK, Wwise, FMOD** | No reader in 7.2.0. RPG Maker MV/MZ is JavaScript, so the JS tools may help (our inference) | Ren'Py `.rpa` is on `main`, unreleased |
| Asset headers | DDS, GLB, KTX/KTX2, Ogg Opus, XMA2, Bink 2: metadata | No picture, mesh or sound decoding |
| SQLite saves and tables | `inspect_sqlite_database` reads a copy | Custom save formats |

**What no REA tool can give**: the core loop, pacing, economy balance, level layout, difficulty curve, narrative structure or fun. Names such as `StaminaRegenRate` are clues. The number is often in serialized Unity data, which REA does not decode. A concept feature built on REA alone would be thin. It needs the author's own play notes beside it.

## 12. Ways to embed it

| Way | For | Against | Verdict |
|---|---|---|---|
| `npx -y rea-agents@7.2.0 mcp` | no installer work | needs npm and the network at run time; 200 MB on first use | development only |
| `import` in our process | no IPC | 200 MB, one shared crash and memory space, no OS sandbox, private API | no |
| CLI with `--json` | simple, stateless | cold start each time | fixtures, fallback |
| **Pinned install, stdio child, our MCP client** | isolation, kill switch, one session per investigation, clean licence line | we own an adapter | **yes** |
| HTTP server | many clients | no authentication | no |

Client library: `@modelcontextprotocol/client`, Apache-2.0 with some parts still MIT (LICENSE opened, as bundled at 2.4.0). npm showed 2.6.0 as latest on 2026-12-28 ([npm](https://www.npmjs.com/package/@modelcontextprotocol/client)).

## 13. Licences we inherit if we ship it

- If the user's machine downloads the official tarball, we hand over nothing ourselves. The points below matter if our installer or server carries it.
- Ship REA's `LICENSE`, `THIRD_PARTY_NOTICES.md`, the whole `licenses/` folder and `third_party/` unchanged.
- **One bundled npm package is copyleft: `openpgp` 6.3.3, LGPL-3.0+** (package `licenses/npm-dependencies.txt`). It is used only to check the Hopper download. Shipping it still brings LGPL duties.
- The Windows helper contains GCC runtime code (GPL-3.0 with the GCC Runtime Library Exception 3.1) and MinGW-w64 runtime code (its own notices). Frida is LGPL-2.0 with an exception; leave it out.
- The rest of the bundled packages declare MIT, ISC, BSD, zlib or Apache-2.0.
- Counsel should confirm the lighter duties of the download route.
- REA's IL2CPP code follows layouts from LibCpp2IL and names from Il2CppDumper in comments, but its third-party notices do not list either. One more reason not to port it.
- The project's disclaimer rules out bypassing DRM, licence checks and anti-cheat, making cheats, and copying protected code and assets ([DISCLAIMER](https://github.com/morluto/rea/blob/main/DISCLAIMER.md)). It does not change the MIT licence. We should hold our users to the same line.

## 14. Repositories and what we do with each

| Repo | Licence | File opened | Class | Use |
|---|---|---|---|---|
| [morluto/rea](https://github.com/morluto/rea) 7.2.0 | MIT | yes | PROCESS | the pinned child process, static tools only |
| morluto/rea, evidence and unknown schemas | MIT | yes | PORT | the shape of the two records, rewritten as our own Zod schemas; a carve-manifest row and a NOTICE line |
| morluto/rea, IL2CPP, UnityFS and PCK readers | MIT; LibCpp2IL is credited only in a code comment | yes | INSPIRE | about 5,800 lines of compiled, fast-moving parser code. Calling it is cheaper than owning it |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Apache-2.0 / MIT | yes | DEPEND | our client side of the pipe |
| [Ghidra](https://github.com/NationalSecurityAgency/ghidra) 12.2 (2026-10-22) | [Apache-2.0](https://raw.githubusercontent.com/NationalSecurityAgency/ghidra/master/LICENSE); some separate programs under its `GPL/` folder are GPL-3.0 | yes | PROCESS | optional, user-installed, later release |
| [ILSpy](https://github.com/icsharpcode/ILSpy) 11.3 (2026-12-12) | [MIT](https://raw.githubusercontent.com/icsharpcode/ILSpy/master/LICENSE) | yes | PROCESS | optional, user-installed `ilspycmd` (Windows, macOS, Linux) |
| [Frida](https://github.com/frida/frida) | LGPL-2.0+ with the wxWindows 3.1 exception ([COPYING](https://github.com/frida/frida/blob/main/COPYING)) | yes | AVOID | attaches to live games |
| Data-layer readers: CUE4Parse, UAssetAPI, repak (Unreal); AssetsTools.NET (Unity); gdsdecomp (Godot) | see `game-re-tools.md` | there | see there | they read what REA cannot. A concept feature needs them more than it needs Ghidra |

## 15. What this means for the roadmap

1. **Make REA an optional component, downloaded on request.** Fetch the one tarball for the exact version, check its sha512, unpack it. No npm, no install scripts, no Frida. Never `@latest`. Keep it out of the base installer.
2. **Ship our own Node, 24.22.1 or later, for it.** Do not run it on Bun or on whatever Node an app shell embeds. On Windows on ARM, ship x64 Node.
3. **One child process per investigation over stdio**, with a clean environment (`XDG_CONFIG_HOME` set to our own empty folder, `NO_UPDATE_NOTIFIER=1`, `REA_MCP_TOOL_FAMILIES=artifact,managed,native,electron,application,session`), no secrets in it, no network, and an OS sandbox that can read the chosen folder, write one scratch folder (also its temp folder), and start copies of itself. Test the sandbox on Windows early: REA uses its own Job Objects and folder permissions there.
4. **Check the pin.** The tarball hash is the real check; do it before unpacking and store a manifest of the files. At start, call `binary_session` with the expected version and the digest **recorded for our narrowed families** (not the full-catalogue digest), and read `server_identity.alignment`. Stop unless it says `aligned`.
5. **Allow by name, in our code.** Keep the A and H lists in one file. A test must fail when a REA update adds a tool that nobody has classified, and when a denied name can be reached. This is the only wall inside the kept families: `gdb_console` and `capture_process_scenario` stay live in the child.
6. **Never show REA's tools to a model.** Offer about ten operations of our own: identify the engine, list contents, list types, find strings, trace a feature, compare two versions, page a result, record an open question. Our code checks every path against the folder the author chose.
7. **Treat every result as hostile text**: bounded, scanned, fenced. Add a game-strings case to the injection corpus.
8. **Store evidence in our own shape.** Keep REA's bundle as an opaque file beside it. The next REA major may refuse the old bundle.
9. **Build the concept layer as ours.** Input: evidence, the author's play notes and public descriptions. Output: proposed mechanics, each citing an `ev_` id or a note, each marked observed or inferred, each accepted by the author. Reuse the enrichment review and the Phase 8 pattern vocabulary.
10. **Carry ideas, never expression.** No dialogue, story text, code or art from the target may enter the author's bible or an engine project. Keep `extract_artifact` off in the first release.
11. **Ask for a rights statement before each investigation**: own game, permission, or a stated lawful ground. Refuse encrypted targets and anti-cheat folders by name.
12. **Say the gaps out loud.** With REA alone, version one covers Unity code facts, web and Electron, and Godot file lists. It gives no Unity item stats and nothing from Unreal. For the author's own project, use the editor link. For shipped games, use the data readers in `game-re-tools.md`, under the same rules.
13. **Put REA updates in the hardening subphase.** Re-read the catalogue diff, re-run recorded fixtures (a tiny Unity Mono game, an IL2CPP game, a PCK and a web game, all built by us), then move the pin.
14. **Order**: static identify and inventory first, then Unity and JS facts, then the data readers of `game-re-tools.md`, then concepts, then optional Ghidra. Live capture is not on the plan.

## 16. Hazards

- **Churn.** Seven majors in five months, and one npm maintainer. Plan to stay on a pin for months, or to leave.
- **Fixes only in the latest version.** A long pin means unpatched bugs in parsers that read hostile files. The sandbox is not optional.
- **Law.** Game licences often forbid reverse engineering, and the law differs by country. EU software law has limited rights to observe and to decompile for interoperability. Whether "learn how a rival game works" fits them is a question for counsel. See `re-law.md`.
- **Reputation.** A story tool that opens commercial games can look like a ripping tool. Default to the author's own builds and to open games.
- **Contradiction with the reference roadmap.** It does not mention REA. It recommends a "Bun/Node" sidecar in Tauri and stresses a light app (about 100 MB of memory). REA needs Node and adds over 200 MB of disk.

## 17. Could not verify

- That any tool works as described. Nothing was run.
- The GitHub star count, and whether the npm downloads are people or automation.
- That the unpacked tarball starts without `npm install`. Its lock file says every runtime package is there.
- The digest for our narrowed families. It must be recorded from a real run.
- A stability or support promise: long pages (contracts, changelog, releases) were read only in part.
- Whether or when pull request #4362 (`.pak` listing) will be merged.
- The licence files of Kuna, WABT and the helper tools. The licences given are REA's own records.
- That no path in the package sends data. We searched and read; we did not watch traffic.
- Behaviour on Windows on ARM and on Alpine.
- Metadata for Unity releases other than the two the project names.
- The legal points in sections 13 and 16.

## Verification

*Second reader, 2026-12-28. The tarball was downloaded again and hashed, and its code was read. Nothing from REA was run.*

**Re-checked and held up**
- MIT licence (package and GitHub). Version 7.2.0, dates, Node range, download count, one npm maintainer, no `npm audit` findings.
- 288 tools, all named correctly in section 5, with the right family sizes. 9 read-only hints and 42 destructive hints. 231 CLI commands and six prompts. The verdict counts (36, 32, 11, 110, 99).
- Evidence and Unknown fields, the main limits, the environment variables, the update check, HTTP on 127.0.0.1 with no authentication.
- UnityFS 6 to 8, IL2CPP versions, Godot PCK 1 to 4, Unreal and GameMaker by name or header only, no LuaJIT, Ren'Py or Minecraft reader in 7.2.0.
- Issues #3625, #3631, #3632 and pull request #4362 are all still open.
- `openpgp` 6.3.3 is the one LGPL package in the tarball.
- This repository: Node `>=24.0.0 <25.0.0`; the enrichment review, the pattern vocabulary and the injection corpus exist.

**Changed**
- *LZMA*: the draft said leaving out optional packages breaks LZMA Unity bundles. Wrong. The decoder is `lzma-purejs`, which is always present.
- *Pin check*: the draft told us to narrow the tool families and also to check the full-catalogue digest. Those two can never agree. Fixed, and noted that a mismatch is a field in the reply, not an error.
- *Install*: the tarball needs no `npm install` and holds no Frida.
- *New hazards*: the settings file in the home folder, the unsigned Windows helper, the 64 MiB limit on LZMA bundles, blank type names for IL2CPP version 27.
- *Small facts*: 39 versions, not 38. The size jump was at 6.9.0, not 7.0.0. Five Unity releases were checked by the project, not two. Alpine was partly tried. Provenance was checked.
- *Missed alternatives*: permissive readers exist for Unreal, Unity and Godot data. They are in `game-re-tools.md`, and the plan now points to them.

**Not re-checked**
- The behaviour of any tool at run time, and the licences of Kuna, WABT and the other helper tools.
