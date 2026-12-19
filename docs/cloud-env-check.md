# 云电脑环境检查报告

> 检查时间：2026-12-19 08:22（UTC+8）
> 检查对象：豆包云主机（env_id = vm）——当前唯一可用的云电脑
> 依据：`STATUS.md` 第 7 节「云电脑需要安装的环境与空间」、第 8 节「云电脑开工步骤」

## 1. 结论速览

| 项目 | 检查结果 | 状态 |
| --- | --- | --- |
| 操作系统 | **Ubuntu 22.04.5 LTS**（内核 6.6.95 x86_64）——**不是 Windows** | ⚠️ 与 STATUS.md 的 Windows-only 路线不一致 |
| CPU / 内存 | 2 vCPU / 3.9 GB RAM（可用约 3.3 GB） | ⚠️ 低于文档估算的构建需求 |
| 磁盘 | `/` 共 9.8 GB，可用 **9.7 GB** | ⚠️ 低于文档建议的 20 GB |
| sudo | 免密 sudo 可用 | ✅ |
| Node / npm | v22.23.4 / 10.9.9（/opt/nodejs/22） | ✅ 与文档一致 |
| Git | 2.34.1；全局 user.name/email 未配置 | ✅ / ⚠️ |
| rustc / cargo / rustup | 均未安装，`~/.cargo`、`~/.rustup` 不存在 | ❌ 待安装 |
| Tauri CLI 2 | 未安装 | ❌ 待安装 |
| C 工具链 | gcc 11.4.0 / g++ / make / pkg-config / patchelf / ld 齐全；build-essential 已装 | ✅ |
| Tauri Linux 系统库 | librsvg2-dev、libssl-dev 已装；**libwebkit2gtk-4.1-dev、libgtk-3-dev、libsoup-3.0-dev、libayatana-appindicator3-dev 未装** | ❌ 待装（如走 Linux Tauri） |
| 图形环境 | Xvfb 已安装，DISPLAY=:99.0（无头） | ⚠️ 无真实桌面显示 |
| 浏览器 | 无 chromium / chrome | ⚠️ 只能无头方式做前端验证 |
| 端口 4173 | 空闲 | ✅ |

## 2. 网络探测

| 目标 | 结果 |
| --- | --- |
| static.rust-lang.org / sh.rustup.rs | 200 ✅ |
| index.crates.io（cargo sparse 索引） | 200 ✅ |
| static.crates.io（crate 下载） | 200 ✅ |
| crates.io API（HEAD） | 403（仅 API 站点，不影响 cargo） |
| github.com | 200 ✅ |
| gh-proxy.com / gh.07150721.xyz / cfgh.ikgy.top | 200 ✅ |
| registry.npmjs.org | 200 ✅ |
| archive.ubuntu.com / security.ubuntu.com（apt 默认源） | 连接失败（DNS 仅解析到 IPv6）❌ |
| mirrors.aliyun.com / mirrors.ustc.edu.cn / mirrors.tuna.tsinghua.edu.cn | 200 ✅（apt 需换镜像源） |

## 3. 项目文件核对

- 传输方式：本机 `D:\AI\Deepseekharness\Expl` → zip（50 条目 / 5.87 MB，SHA-256 `0339C8BB…4BD9AD8`）→ 上传 → 云主机下载，校验 SHA-256 一致。
- 落地路径：`/home/user/Doubao/chats/38461088307197954/Expl`（48 个文件，6.5 MB，含 `.workbuddy-ai/`）。
- `node --check server.js`、`node --input-type=module --check < public/js/app.js` 均通过。
- 云主机上启动 Web 版冒烟测试：`/`、`/api/health`、`/api/info`、`/api/list?path=demo-folder` 全部 200，`/api/info` 返回 `platform: linux`；测试后已停止服务并清理临时数据目录。
- 项目目录仍无 `src-tauri/`、`.git/`、`node_modules/`，与 STATUS.md 一致。

## 4. 与 STATUS.md 的差异与待决策项

1. **云电脑是 Linux（Ubuntu 22.04），不是 Windows。** STATUS.md 的路线是「只做 Windows；Tauri 2 + MSVC + WebView2」。在 Linux 云主机上：
   - 无法安装/验证 MSVC、WebView2、Win10/11 无边框透明窗口、DWM 圆角/Acrylic 等 Phase 0 Windows 验收项；
   - 可以安装 Rust (stable-gnu) + Tauri 2 Linux 依赖，用于开发/验证跨平台部分（前端与 finder-core），但产不出 Windows 安装包（需 cargo-xwin 交叉编译等非官方方案，且本机资源紧张）。
2. **资源偏紧**：2 vCPU / 3.9 GB 内存 / 9.7 GB 可用磁盘。Rust 工具链约 1.5–2.5 GB，Tauri Linux 依赖 + 首次 `cargo install tauri-cli` 编译缓存可能吃掉 3–5 GB 以上，需要留意空间。
3. **apt 默认源不可达**，如要安装系统库（webkit2gtk 等）需先把 `/etc/apt/sources.list` 换到 aliyun / ustc / tuna 镜像（HTTPS 可用）。
4. **crates.io API 403** 只是 API 站点限制，cargo 使用的 sparse 索引与下载 CDN 均可访问。

## 5. 配置执行记录（已完成，2026-12-19 08:23–08:47）

- [x] 安装 rustup 1.29.4 + Rust stable 工具链（`stable-x86_64-unknown-linux-gnu`）：
  - `rustc 1.100.1`、`cargo 1.100.1`、`rustfmt 1.11.0-stable`、`clippy 0.1.100`
  - 安装位置：`~/.cargo`（485 MB）、`~/.rustup`（624 MB）；已在 `~/.bashrc`、`~/.profile` 追加 `export PATH="$HOME/.cargo/bin:$PATH"`
  - 注：Linux 云主机只能装 `x86_64-unknown-linux-gnu` 目标，不是文档里的 `stable-msvc`；`x86_64-pc-windows-msvc` 目标在此环境无法链接（无 MSVC）。
- [x] apt 默认源（archive.ubuntu.com / security.ubuntu.com）不可达 → 已备份 `/etc/apt/sources.list.orig.bak` 并切换到 `https://mirrors.aliyun.com/ubuntu`（HTTPS）。
- [x] 安装 Tauri Linux 系统依赖（apt，--no-install-recommends）：
  - `libwebkit2gtk-4.1-dev 2.50.4`、`libjavascriptcoregtk-4.1-dev`、`libsoup-3.0-dev 3.0.7`、`libgtk-3-dev 3.24.33`、`libayatana-appindicator3-dev 0.5.90`、`libxdo-dev`
  - pkg-config 可正常解析：webkit2gtk-4.1 / javascriptcoregtk-4.1 / gtk+-3.0 / libsoup-3.0 / librsvg-2.0 / ayatana-appindicator3-0.1
- [x] `cargo install tauri-cli --version "^2" --locked` → **tauri-cli 2.13.1**（`cargo tauri --version` 正常；release 编译耗时 16m35s）。
- [x] `git init`（分支 main）+ 基线提交：`3bd7e15 web version baseline`（50 个文件，新增 `.gitignore` 忽略 `node_modules/`、`target/`、`src-tauri/target/`）。
  - 仓库仅在本机/云主机的项目目录内本地提交，未配置 remote；commit 身份为仓库本地配置 `Virshow <WWKKX2@users.noreply.github.com>`（全局 git 身份仍未设置）。
- ⚠️ **系统层不持久（09:22 实测）**：容器重启后 `/usr /etc /var` 被回滚到镜像基线——apt 源回到 archive.ubuntu.com、上一步装的全部 `-dev` 包消失；`/home/user`（~/.cargo、~/.rustup、项目）、`/tmp` 保留。已重新切源 + 重装同一组系统库并验证通过（pkg-config gtk+-3.0 3.24.33 / webkit2gtk-4.1 2.50.4）。
- [x] 幂等恢复脚本 `scripts/cloud-setup.sh`：切 apt 源 → 装 Tauri 系统库 → 装 rustup/stable/rustfmt/clippy → `cargo install tauri-cli ^2`。**云主机重启后先跑 `bash scripts/cloud-setup.sh` 再构建**（已装部分会跳过）。

## 6. 状态更新（2026-12-19 10:00）

- [x] `src-tauri/` 最小工程已创建，`cargo build`（dev）与 `cargo tauri build --debug --no-bundle`（prod）均编译通过；见 `docs/phase0-report.md`。
- [x] Linux 侧 Phase 0 验收（窗口壳 / 视觉 / 拖动 / 缩放 / 最小化 / 最大化还原 / 关闭 / 交通灯 / drag-region）已在 Xvfb 实测通过。
- [ ] **Windows 专属验证（Phase 0 的 MSVC + WebView2 + Win10/11 无边框透明窗口、DWM 圆角阴影、Mica/Acrylic、Win10/11 差异）仍需 Windows 环境复验**，Linux 云主机无法覆盖。
- [ ] Phase 1（Rust API 迁移）未开始；当前生产模式内嵌构建可起窗但 `/api/*` 无后端，页面停在初始化空壳。
- [ ] 云主机资源：`src-tauri/target` 约 3.0 GB，磁盘剩余约 9.4 GB，后续留意 `cargo clean`。