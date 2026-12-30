# Changelog

## 0.5.10 (2026-12-30)

- Add a masked Gmail-specific proxy setting with HTTP(S) CONNECT authentication, environment fallback and explicit direct mode. Verify proxy authorization, tunnel behavior and credential masking without external email delivery.
- Ensure the stdio gateway also terminates servers that ignore stdin closure and SIGTERM; cover negotiation, message/cancellation forwarding and process cleanup in release checks.

- Adapt runtime feature and channel mounting to Cordis `ctx.use()` while retaining `ctx.plugin()` on older hosts. Verify DSH 0.4.1-alpha.1 session continuation after recall, preset context filtering, tool discovery and restrictions, MCP lifecycle, and mocked channel reply recovery; verify all ten local custom preset declarations in an isolated profile.

- Use the runtime-managed MCP host API when available, surface handshake/reconnection failures, bound initial startup to 30 seconds, and await confirmed cleanup before replacing components. Preserve the legacy mounting path on older hosts.
- Route managed stdio servers through an initialize-based compatibility gateway on the new MCP host API, preventing older FastMCP servers that ignore `server/discover` from hanging during negotiation. HTTP servers retain the host's negotiation.

- Extend the host loading policy to `>=0.4.0-rc.1 <0.5.0-0`, keeping the previous 0.2/0.3 coverage. Verify against an isolated official 0.4.0-rc.1 host; future 0.4 versions admitted by policy are not recorded as functionally verified.

- Suppress host PTC startup/reset notices (`ptc-mode`) for tool-free presets, before message admission and when building requests from existing history. Preserve literal user text and recovery notices for tool-enabled presets.

## 0.5.9 (2026-12-24)

- Bundle After Effects with Windows / AE 26.0 verification evidence, configurable transport and timeout, and silent automatic connection checks. Keep it disabled by default.

- Allow DSH `0.2.2-rc.5` and the 0.3 release line (`>=0.3.0-rc.1 <0.4.0-0`) so same-line host updates do not disable the plugin and its own updater. Keep verified runtime evidence separate from the loading policy; reject 0.4 prereleases and later versions. Verify the policy with the official gate.
- Forward MCP execution cancellation signals through local-component workers, including timeout and disposal cancellation, to support the current DSH MCP client.

- Git self-update no longer refuses to run because of untracked files. Notes, `tmp/` directories, local samples and caches are left alone by `git pull --ff-only` and by the rollback, so only tracked edits (staged or unstaged) block the update.

## 0.5.8 (2026-12-23)

- Make npm self-update transactional: verify the staged package (`package.json`, importable `lib/index.mjs`) before `dsh plugin add`, snapshot the profile install, and restore the previous working copy if the official install fails or leaves a half-installed tree.
- Back up profile `cordis.patch.yml` and other `cordis*.yml` / `cordis*.yaml` files with a timestamp before update, validate the written YAML, and restore the snapshot if the file is cleared or rewritten into an empty structure.
- Add settings toggle `autoUpdateCheckEnabled` (default on) so startup update checks can be turned off; manual「检查更新」still works. Failed updates no longer leave the host unable to start because of a missing plugin `package.json`.

## 0.5.7 (2026-12-18)

- Unify seat and channel settings and show model and preset names in Telegram, QQ and chatroom seat choices. Follow bound-seat route edits without rewriting legacy bot routes when listing settings.
- Allow explicit cross-preset session binding through both settings and `/bind`, preserve empty preset choices, and match proactive Telegram sends against the manually bound session preset. Add channel routing and binding regression tests.
- Read model context windows from the current DSH metadata and base chatroom compression on 90% of the smallest known enabled member window. Add local path selection and choice-based settings controls.
- Add shared online card and board tables with browser seats, readiness and private hands.
- Restyle the online table page with card-table layout, draw/play motion, pile stacks, hover and selection. Placement board games now select an intersection on the first click and place only after a second click on the same point.
- Add public chat on the online card and board table. Lines show immediately, then coalesce into the owning DSH session; the AI can stay silent or reply on both the table and that session. Rapid chat is rate-limited and does not wake the model once per line or interrupt a game turn.

## 0.5.6 (2026-12-17)

- Add exact DSH 0.3.0-rc.3 and 0.3.0-rc.4 compatibility after official host gate, JSONL recall, context, scoped catalog, channel reply and isolated Web checks. Keep historical package compatibility declarations unchanged.
- Resume a bound Telegram/QQ session with its persisted Agent preset after restart, even if the channel card still names a different preset. Desktop preset switches no longer require a desktop message before the channel can continue that session.
- Use the same dropdowns as Telegram for the QQ private-chat preset and conversation binding. The preset list comes from DSH; a filled preset overrides the selected seat preset, while the seat still supplies provider and model.
- Remove blanket experimental badges from ordinary MCP work components while retaining explicit experimental/development labels.
- Retry Open-Meteo network failures with one direct connection, preserving explicit cancellation and network error details.
- Add generic ComfyUI resource guidance, clear personal preset defaults and machine snapshots, and validate fresh defaults in production-package checks.

## 0.5.5 (2026-12-15)

- Add exact DSH 0.3.0-rc.2 support after isolated official gate, Web API, JSONL recall, context, catalog and reply-reconciliation checks; keep later versions outside the declared range.
- Read channel reply history through asynchronous Session.readEvents on DSH 0.3, including shutdown reconciliation; contain turn-finalization rejections instead of crashing the host.
- Limit the Telegram/QQ identity-prefix switches to private chats; always retain sender identity in group messages.
- Match natural-language tool searches by capability instead of expanding a server suite on scene keywords. Keep default results bounded to three, honor semantic no-match and permissions, and retain explicit group expansion.
- Add experimental Telegram photo albums: aggregate inbound media groups into one conversation message and send outbound photos in batches of up to ten; live Telegram validation pending.
- Disambiguate UNO number cards from Draw Two in tool parameter help and model-facing top-card/recent-action names; preserve existing action codes, saves, and penalty rules.
- Read the DSH 0.3 scoped getAll registry for tool discovery and follow host definition origin identities for ownership. Fix empty find_tools catalogs for enabled card tools, share the reader with chatroom discovery, and preserve scope restrictions and unregister behavior.
- Filter preset-controlled runtime and model-selection notices before session admission on DSH 0.3. Attach after native per-agent middleware setup, cover existing agents, and retain historical request filtering.
- Restore an experimental Off action by default in the DeepSeek model menu through the official slot and shared model directory. Offer it only when supported and hidden by the host; change effort only on an explicit click.
- Add a per-version DSH compatibility table, separating published metadata from host verification.
- Add exact DSH 0.3.0-rc.1 compatibility alongside 0.2.2-rc.5 for the default JSONL backend.
- Refuse physical session rewrites when the host reports SQLite or a different JSONL artifact.
- Verify the new host in isolation and test a 50-turn JSONL recall/reopen/append sequence with official runtime packages.

## 0.5.4

- Add Agent-preset multiselect controls for working-directory and model-selection notices, plus tool-free requests. Empty lists leave filtering disabled; selected presets stay in local settings.
- Strip required working-directory context after final assembly, filter historical model notices by source metadata, and clear old policy state when a session changes presets. User-authored content and unrelated context are preserved.
- Allow channel tool discovery without granting execution of restricted tools; add a regression for the authorization boundary.


## 0.5.3

- Remove bundled personal owner IDs, persona defaults, development username and local machine paths.
- Default cross-session memory and group sharing to off; empty identity and persona settings remain unconfigured.
- Replace preset-name exceptions with explicit configuration and guard published tarballs against personal information.

## 0.5.2 (candidate)

- Mark hidden features as developing and unverified visible features as experimental; keep hidden runtime features off by default.

- Move the fully bundled QQ channel source package to devDependencies, removing its transitive DSH host packages from consumer production installations.
- Add truthful machine-readable disclosure for network use, credentials, permissions and retention.
- Verify the actual tarball in a fresh production install on CI and before publishing; reject nested DSH package copies and missing disclosure.
- Refresh release readiness and verification records, separating published 0.5.1 evidence from the unpublished 0.5.2 candidate.


## 0.5.1

- 修复长会话撤回后的输入框锁定：删除对应回合及后续内容，恢复同一会话，并重建客户端缓存。撤回和重新生成的内部占位消息不再进入模型上下文。
- “前50轮测试”预设在最终请求组装时清除工具声明、工具更新与工作目录上下文；修复工具筛选后 deferLoading 缺失的问题。沉浸工具入口隐藏并默认关闭。
- QQ 图片按实际内容识别类型，新增是否使用系统代理开关及脱敏媒体诊断；修复取消并发图片上传时 ReadableStream 已关闭导致宿主退出的问题。
- 更新工具发现的归属与场景筛选、聊天室多模态处理、Telegram 文件预览、视频分段与下载，以及 Git 更新时的宿主依赖保留逻辑。
- 新增相关回归测试。桌面经纪人清单仍是无哈希模板；正式发布流水线会使用该版本构建的 exe 填充校验值。


## 0.5.0

Formal npm release on the `latest` tag. The unpublished `0.4.4` candidate is included here and was not published as its own version. Chinese notes: `docs/release/CHANGELOG-0.5.0.md`. The longer candidate write-up remains `docs/release/CHANGELOG-0.4.4.md`.

The desktop broker URL for this release is `https://github.com/meya-ashuripehya/dsh-work-components/releases/download/v0.5.0/DSHDesktopBroker-win-x64.exe`. The repository manifest stays an unhashed template. `publish.yml` fills the hashes from the exe built for tag `v0.5.0`.

`scripts/pack-release.mjs` still deletes `scripts` from the packed `package.json`, so `npm install dsh-work-components@0.5.0 --ignore-scripts` does not need `scripts/prepare.mjs`. Git checkouts keep `prepare`.

The settings save bar no longer paints an opaque banner. Its background is transparent and the save button stays centered.

Live host install, browser settings, and UI Automation were not run for this release. Do not read this file as a compatibility certificate or a security audit.

## 0.4.4 (candidate, not published on its own)

This candidate was not an npm release and its tag was not pushed. Its tree is the `0.4.4-beta.1` commit `57c5901` plus the functional changes that shipped in `0.5.0`. The broker URL below was the candidate plan; the published asset is the `v0.5.0` URL in the section above.

Live host install, browser settings, and UI Automation were not run. Do not read this file as a compatibility certificate or a security audit.

### Packaging

- `scripts/pack-release.mjs` builds one tarball and deletes `scripts` from the packed `package.json`, so the published package has no `prepare` script pointing at a file the tarball does not contain. Git installs keep `prepare`.
- `package.json` `files` no longer uses `src/components/desktop/**`. The desktop entry is `index.mjs`, `broker-install.mjs`, and `broker-manifest.json`.
- `scripts/verify-package.mjs` reports source, tarball, and host separately. A missing host evidence file is `not-run`, not a pass.
- CI and `publish.yml` verify that same tarball before `npm publish <tarball>`. Provenance stays on the workflow OIDC path. This candidate was not published.
- `dsh.marketplace.profiles` is `["web"]` only. That is a manifest field. It is not a marketplace listing. `dsh-plugin.json` was not added.

### Desktop broker

The self-contained `DSHDesktopBroker.exe` measured on 2026-11-25 is 79,395,535 bytes. More compression cannot put that binary under the 50 MiB marketplace tarball limit, so the npm package does not contain it.

- Nothing downloads the exe during `postinstall`.
- A `broker/dist` exe already built in a source checkout is used as-is.
- Otherwise the settings page install action downloads one pinned HTTPS URL, checks the declared size, SHA-256, and SHA-512, then replaces the previous file. A bad checksum does not replace a good exe.
- The URL is `https://github.com/meya-ashuripehya/dsh-work-components/releases/download/v0.4.4/DSHDesktopBroker-win-x64.exe`. The repository manifest is an unhashed template and refuses download. `publish.yml` fills the hashes from the exe built in that run and uploads this filename. No tag has been pushed, so the asset is not uploaded yet.
- `desktop` is not `builtin`, so the install control is visible. `desktopEnabled` still defaults to false.

### Updates and other downloads

- npm apply reads one packument, checks the version, requires an HTTPS tarball on the registry host, checks `dist.integrity` (sha512), then checks the inner package name and version. The download is a random temp file. `dsh plugin add` runs only after those checks. Failure does not write the profile.
- A `targetVersion` is not replaced by a later `latest` tag. The download cap is 96 MiB. Concurrent applies share one lock.
- uv no longer downloads `/releases/latest/download/...` as the artifact URL. It resolves a concrete tag, then verifies the upstream `.sha256` before extract. Node still uses the existing SHA-256 sums file. Godot signature verification is unchanged.

### Host declaration

- `engines.dsh` and the optional peer are both `0.2.2-rc.5`. That does not include `0.2.1-rc.5`, `0.2.0-rc.2`, or stable `0.2.0`.
- The gate matches local `dsh-app-boot@0.2.2-rc.5`: an own `engines.dsh` decides alone. It does not look at `peerDependenciesMeta.optional`. Missing metadata skips the gate; a skip is not compatibility. A mismatch disables the plugin, so its `settings.section` entry is never registered.
- Three inject lists stay separate: `package.json` `dsh.client.inject` names `@deepseek-ai/dsh-client-ui-renderer` and `@deepseek-ai/dsh-client-ui-conversation`; `lib/client.js` injects the service names `slots`, `sessions`, `uiConversation`; `src/index.mjs` injects `tools`, `agents`, `sessions`, `sessionController`, `schedule`.
- `./client` is a browser entry. A Node import error is not a client result.
- The local Desktop build is `@deepseek-ai/dsh-desktop` `0.2.2-rc.5` at `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar`. No other `0.2.x` release is claimed. The previous exact pin `0.2.1-rc.5` is what removed the settings entry after this host update.

### Channels, memory, sessions, video, GameBot

These areas are part of the candidate because they are in the working tree. Packaging tests do not prove them against a live host or a live game.

- Channels include the QQ runtime and the Telegram / QQ behavior already noted for `0.4.4-beta.1` (outbound send, metadata prefix, stickers, companion compaction, seat management, immersion, Google tool search).
- Cross-session memory keeps a process-local runtime handle so the host bundle and the channel bundles see the same gates. That handle does not store transcripts or credentials. Peer search stays inside the caller preset circle.
- Session sampling stores per-session `temperature` and `top_p` for DeepSeek official and DeepSeek account message calls. Other providers are out of scope. Cross-site sampling requests are refused.
- `describe_video` and `watch_video` split long videos (default 10 minutes, 5 second overlap, at most two Gemini requests at once) and map pieces back onto the original timeline. The cache stores segment parameters, the model name, and a credential hash, not the secret itself. Files are sent to Google. YouTube URLs are passed through and not downloaded.
- GameBot remains bundled. Minecraft autonomy code in this tree covers public world memory, runtime state, action verification, navigation, resource actions, semantic perception, and player private chat, plus the NeoForge bridge sources. Private turns are not written by the public memory recorder. The settings page does not show Minecraft or Civilization VI. The vision desktop driver, its settings, and the screenshot dependencies are removed. Live Minecraft and UI Automation were not run. `scripts/mc-live-*.mjs` are developer scripts: they are in the source snapshot and are not in the npm tarball.
- Settings responses replace saved secret fields with `__dsh_secret_saved__`. An empty string is not that mask. This does not encrypt settings at rest. Settings, downloaded tools, and GameBot data stay in `$DSH_HOME/data/dsh-work-components/` and are not deleted on uninstall.

### Not in the candidate snapshot

Python `__pycache__`, the NeoForge `.eclipse` directory, `docs/video-segmentation-samples/` (media cache), and the root task briefs `SAMPLING-TASK.md`, `SAMPLING-SLIDERS-TASK.md`, and `VIDEO-SEGMENTATION-TASK.md`. Those files were left on disk.
