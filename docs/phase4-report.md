# Phase 4 报告：打包发布（应用图标 / 产品标识 / Windows 交叉编译与 NSIS 安装包）

> 日期：2026-12-19（GMT+8）　环境：豆包云主机 `vm`（Ubuntu 22.04 / Xvfb `:99.0`，2 vCPU / 3.9 GB），**开发、构建、环境配置全程在云主机完成，本机 Windows 未执行任何构建命令**（仅同步文件）
> 上一阶段：`docs/phase3-report.md`（commit `94f0a97`）　本阶段提交：见 `git log` 最新一条
> 截图索引：`docs/screenshots/phase4-*.png`　安装包：`dist/windows/Expl_0.2.0_x64-setup.exe`（不纳入 Git，随同步落到本机）

## 1. 结论

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 应用图标 | ✅ 已生成并验证 | 以应用内 Dock 的 Finder 品牌 glyph 为基准，用 `scripts/make-icon.py`（PIL，2× 超采样 2048→1024 LANCZOS）生成 1024 RGBA 母版 `src-tauri/icons/app-icon-1024.png`；`cargo tauri icon` 全量重生成 `icon.ico`（16/24/32/48/64/256 共 6 帧，29 094 B）、`icon.icns`（16–512 @1x/@2x，187 652 B）、`icon.png`(512)、`32x32`/`64x64`/`128x128`/`128x128@2x`(256) 与 `Square*Logo`/`StoreLogo`；删除无用的 `android/`、`ios/` 目录。多尺寸预览 `docs/screenshots/phase4-app-icon.png` |
| 产品名 / 版本 / 标识符 | ✅ 已更新 | `productName: "Expl"`、`version: "0.2.0"`、`identifier: "dev.virshow.expl"`；窗口标题 `Finder` → `Expl`；workspace 版本 0.1.0 → 0.2.0（`src-tauri/Cargo.toml` / `Cargo.lock`）。Node Web 回退版 `package.json` 仍为 1.0.0，刻意未改 |
| 包元数据 | ✅ 已配置 | `bundle`: `publisher: "Virshow"`、`copyright: "Copyright © 2026 Virshow"`、`category: "Utility"`、`shortDescription` / `longDescription`、`license: "MIT"`；`targets: "all"` 未动，实际只打 NSIS（WiX/MSI 未配置，未产出 MSI） |
| WebView2 安装策略 | ✅ `embedBootstrapper` + silent | `bundle.windows.webviewInstallMode = { type: "embedBootstrapper", silent: true }`：安装包内嵌 Evergreen Bootstrapper（`MicrosoftEdgeWebview2Setup.exe`，1 993 952 B），目标机缺 WebView2 Runtime 时静默安装；Win11 自带则跳过。未做离线 Fixed Version 捆绑 |
| NSIS 配置 | ✅ | `installMode: "currentUser"`（per-user，无需管理员；默认目录 `%LOCALAPPDATA%\Expl`）、`compression: "lzma"`、`languages: ["English"]`、`displayLanguageSelector: false`、`installerIcon: "icons/icon.ico"`、`allowDowngrades: false` |
| **Windows 交叉编译（`expl.exe`）** | ✅ 已产出 | 云主机 Linux 上用 `cargo-xwin` 0.25.0 + MSVC CRT/SDK（xwin，MSVC 14.44 + Win11 SDK 10.0.26100 x64）+ `clang-14` + `lld-link` 14 编译链接：`PE32+ executable (GUI) x86-64`，10 855 936 B，SHA-256 `e711b103a04186d7cf76af0d2d3ead2bffa00866f59bf36d2d42e4ef45de3e9d` |
| **NSIS 安装包** | ✅ 已产出（Linux 交叉打包） | `Expl_0.2.0_x64-setup.exe`，4 400 718 B（4.20 MiB），SHA-256 `2674318bcd2036e3f17f948533533c8ce82ec402003243d15a4e57f0646c8a32`。makensis 3.08 + tauri-bundler 2.11.1 在 Linux 上生成（Windows 真机安装/卸载待验） |
| exe 内嵌资源 | ✅ 修复后验证 | 最终 `expl.exe` 含 `.rsrc`（0x7740 B）：应用图标 + manifest + VERSIONINFO（CompanyName=Virshow、FileDescription=Expl、FileVersion/ProductVersion=0.2.0、LegalCopyright）；UTF-16 字符串可查；imports 无 `VCRUNTIME140*.dll`（静态 VC 运行时，仅系统 DLL + `api-ms-win-crt-*` API Set） |
| Linux 端构建验证 | ✅ | 最终代码 `cargo tauri build --debug --no-bundle` exit 0、0 warning（清理 debug 增量后全量 8m31s）；`cargo test -p finder-core -p finder-platform` = **23 + 4 passed**；Xvfb GUI 启动截图 `docs/screenshots/phase4-linux-run.png`（标题栏/窗口名为 Expl，恢复 Projects 列表 3 项） |
| 后端单测 | ✅ 23 (core) + 4 (platform) | 与 Phase 3 相同，Phase 4 未改业务代码 |
| 代码签名 | ⏸ 未做（如实说明） | 无证书；tauri 输出 `Signing, by default, is only supported on Windows hosts ... skipping signing the installer`。未签名 exe/安装包首次运行会触发 **SmartScreen**「Windows 已保护你的电脑」→ 更多信息 → 仍要运行。可选 `bundle.windows.certificateThumbprint` / `signCommand` 配好证书后再签 |
| Windows 真机安装/运行/卸载 | ⏳ 待真机复验 | 云主机无 Windows/无 wine，**未在真实 Windows 上安装或运行过安装包/exe**；§7 给出真机复验清单。干净 Windows 机器安装、启动、浏览 `demo-folder/`、卸载无残留的最终验收仍需真机完成 |

**一句话**：Phase 4 的图标、产品标识、版本、NSIS/WebView2 配置全部完成；并在 Linux 云主机上通过 `cargo-xwin` + 系统 `makensis` **真正交叉编译出了 Windows `expl.exe` 和 NSIS 安装包**（exe 内嵌图标/版本资源、静态 VC 运行时；安装包 4.20 MiB、per-user、内嵌 WebView2 引导器），Linux 重建与 23+4 单测通过。**安装包尚未在 Windows 真机上安装/运行/卸载**，代码签名未做（会有 SmartScreen 提示）。

---

## 2. 改动清单

| 文件 | 变更 |
| --- | --- |
| `scripts/make-icon.py` | **新增**。从 `public/js/icons.js` 的 `#app-finder` glyph 规格复刻：圆角方形 64-unit、渐变 `g-app-blue` `#59bdff→#0a66ec`、右半 `#001a4d` opacity .16、顶部白色高光 .14、眼睛/嘴 `#0a2a66` stroke 4.2 round caps、嘴内侧白线 1.6 opacity .55。PIL 2× 超采样（2048→1024 LANCZOS），圆头线段用密采样圆 stamp 避免 joint 锯齿。`python3 scripts/make-icon.py [out.png]`，默认输出 `src-tauri/icons/app-icon-1024.png` |
| `src-tauri/icons/app-icon-1024.png` | **新增** 1024×1024 RGBA 图标母版（65 KB 左右） |
| `src-tauri/icons/*` | 由 `cd src-tauri && cargo tauri icon icons/app-icon-1024.png -o icons` 全量重生成：`icon.ico` 29 094 B（16/24/32/48/64/256 PNG 帧）、`icon.icns` 187 652 B（16–512 @1x/@2x）、`icon.png` 512、`32x32.png`、`64x64.png`、`128x128.png`、`128x128@2x.png`(256)、`Square30/44/71/89/107/142/150/284/310Logo.png`、`StoreLogo.png`。额外生成的 `icons/android/`、`icons/ios/` 已删除 |
| `src-tauri/tauri.conf.json` | `productName: "Expl"`（原已为 Expl，确认）；`version: "0.1.0"` → `"0.2.0"`；`app.windows[0].title: "Finder"` → `"Expl"`；`bundle` 增加 `publisher/copyright/category/shortDescription/longDescription/license` 与 `windows.{webviewInstallMode, allowDowngrades, nsis}`；JSON 用 2 空格缩进重排（补末尾换行）。字段名/枚举均已对照 `tauri-utils 2.11.1/src/config.rs` 校验 |
| `src-tauri/Cargo.toml` | `[workspace.package] version` 0.1.0 → 0.2.0；根 package `expl` 新增 `[build-dependencies] tauri-build.workspace = true` |
| `src-tauri/build.rs` | **新增**。根二进制 `expl` 也调用一次 `tauri_build::try_build(Attributes::new().config_path(src-tauri/tauri.conf.json))`。原因见 §5.2：`tauri-build` 通过 `cargo:rustc-link-arg-bins` 注入 `resource.lib`，Cargo 只作用于**同一 package** 的 bin；`crates/app`（`generate_context!` 所在 lib）的 build.rs 产物不会链接进根包 `expl`，导致 `expl.exe` 无 `.rsrc` |
| `src-tauri/Cargo.lock` | 自动更新：`expl`/`finder-app`/`finder-core`/`finder-platform` 版本 0.2.0；`expl` 依赖新增 `tauri-build` |
| `.gitignore` | 末尾追加 `dist/`（Windows 安装包等本地分发产物不进 Git） |
| `README.md` | 顶部说明主交付已切换为 Tauri 2 + Rust 桌面版（v0.2.0），Node Web 保留为回退版；新增「快速开始（Tauri 2 桌面版）」：Windows 前置、`cargo tauri dev/build`、产物路径 `target/release/expl.exe` 与 `target/release/bundle/nsis/Expl_0.2.0_x64-setup.exe`、`FINDER_DATA_DIR`、per-user 安装、未签名 SmartScreen 说明；原 Node 快速开始改名为「Node Web 回退版」 |
| `docs/screenshots/phase4-app-icon.png` | **新增** 图标多尺寸预览（1240×680：左 512 大图 + 右 256/128/64/48/32/24/16 + 深色卡片预览） |
| `docs/screenshots/phase4-linux-run.png` | **新增** v0.2.0 Linux 二进制在 Xvfb 的启动截图（1440×900 裁切） |
| `dist/windows/expl.exe`、`dist/windows/Expl_0.2.0_x64-setup.exe` | **新增但被 `.gitignore` 忽略**：交叉编译产物副本，随同步落到本机 `D:\AI\Deepseekharness\Expl\dist\windows\`，供 Windows 真机直接测试 |

---

## 3. 图标与配置要点

### 3.1 图标

- 母版：1024×1024 RGBA（`src-tauri/icons/app-icon-1024.png`）。
- `.ico` 帧：`(16,16) (24,24) (32,32) (48,48) (64,64) (256,256)`（PIL 读取 `im.ico.sizes()` 验证）。
- `.icns` 帧：16–512 的 @1x/@2x 十种（PIL 读取验证）。
- 预览图：`docs/screenshots/phase4-app-icon.png`。
- Linux 运行期窗口图标：`xprop` 显示 `WM_HINTS` 含 `bitmap id # to use for icon: 0x1000007` / mask `0x1000012`，`_NET_WM_NAME="Expl"`、`WM_CLASS="expl","Expl"`（注意 `xwininfo -root -tree` 中隐藏 group leader 窗口名仍是 `expl`，真正可见窗口是 `Expl`）。

### 3.2 包配置（`src-tauri/tauri.conf.json`）

```json
"bundle": {
  "active": true,
  "targets": "all",
  "icon": ["icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png", "icons/icon.icns", "icons/icon.ico"],
  "publisher": "Virshow",
  "copyright": "Copyright © 2026 Virshow",
  "category": "Utility",
  "shortDescription": "A macOS Finder-style file manager",
  "longDescription": "Expl is a fast, native-feeling file manager with a macOS Finder-style interface: ...",
  "license": "MIT",
  "windows": {
    "webviewInstallMode": { "type": "embedBootstrapper", "silent": true },
    "allowDowngrades": false,
    "nsis": {
      "installMode": "currentUser",
      "compression": "lzma",
      "languages": ["English"],
      "displayLanguageSelector": false,
      "installerIcon": "icons/icon.ico"
    }
  }
}
```

说明：`targets: "all"` 原样保留，但本阶段只通过 `--bundles nsis` 指定 NSIS；WiX/MSI 未配 `bundle.windows.wix`，未产出 `.msi`。`allowDowngrades: false` 写入生成的 NSIS 脚本为注册表版本检查（默认行为保持一致）。

---

## 4. 构建与验证命令（云主机实测）

### 4.1 图标与配置

```bash
cd /home/user/Doubao/chats/38461088307197954/Expl
python3 scripts/make-icon.py src-tauri/icons/app-icon-1024.png
cd src-tauri && export PATH="$HOME/.cargo/bin:$PATH"
cargo tauri icon icons/app-icon-1024.png -o icons
rm -rf icons/android icons/ios
```

### 4.2 Linux 宿主验证

```bash
export PATH="$HOME/.cargo/bin:$PATH"; export CARGO_BUILD_JOBS=2
cd src-tauri
cargo test -p finder-core -p finder-platform          # 23 + 4 passed
cargo tauri build --debug --no-bundle                 # exit 0，0 warning；全量 8m31s（清理增量后）
# Xvfb 运行（Phase 4 初始 v0.2.0 二进制，截图 phase4-linux-run.png）
nohup Xvfb :99 -screen 0 1920x1080x24 >/tmp/xvfb.log 2>&1 &
nohup openbox --config-file /opt/gem/openbox.xml >/tmp/openbox.log 2>&1 &
cd src-tauri && HOME=/tmp/expl-p3-gui-home FINDER_DATA_DIR=/tmp/expl-p3-gui-data \
  DISPLAY=:99.0 WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 ./target/debug/expl &
DISPLAY=:99.0 import -window root /tmp/p4-start.png
convert /tmp/p4-start.png -crop 1440x900+0+0 +repage /tmp/p4-startc.png   # → docs/screenshots/phase4-linux-run.png
```

### 4.3 Windows 交叉编译环境（云主机一次性准备）

```bash
# ① apt（aliyun 镜像）：NSIS 与 lld-link/llvm-rc
sudo apt-get install -y -qq nsis lld        # makensis 3.08-2、/usr/bin/lld-link (14)、llvm-rc 14 已有

# ② clang-14：仅 apt download 局部 .deb，避免升级系统 23 个包（~46 s）
apt-get download clang-14 libclang1-14 libclang-common-14-dev   # 81 KB + 6.79 MB + 5.98 MB
sudo dpkg -i ./clang-14_*.deb ./libclang1-14_*.deb ./libclang-common-14-dev_*.deb
sudo ln -sf /usr/bin/clang-14 /usr/local/bin/clang             # cargo-xwin 找 PATH 里的 clang 并软链为 clang-cl

# ③ cargo-xwin：源码编译太重（aws-lc-sys 的 C 代码 2 核太久），直接取 GitHub Release 预编译二进制（走代理前缀）
curl -fSL -o /tmp/cargo-xwin.tar.gz \
  "https://cfgh.ikgy.top/https://github.com/rust-cross/cargo-xwin/releases/download/v0.25.0/cargo-xwin-v0.25.0.x86_64-unknown-linux-musl.tar.gz"
# 校验 SHA-256 = 0f09f9df77889309550cf868f38172b3adc103f6509078c1130c145fc3016a85（与同目录 .sha256 一致）
tar xzf /tmp/cargo-xwin.tar.gz -C ~/.cargo/bin                 # cargo-xwin 0.25.0（musl 静态）
cargo xwin --version                                           # cargo-xwin-xwin 0.25.0

# ④ tauri-bundler 在非 Windows 宿主不会自动下载 NSIS 插件：用代理前缀下载 nsis_tauri_utils 0.6.1 预置到缓存
curl -fSL -o /tmp/nsis_utils.zip \
  "https://github.chenc.dev/https://github.com/tauri-apps/nsis-tauri-utils/releases/download/nsis_tauri_utils-v0.6.1/nsis_tauri_utils.zip"
# SHA-256 = 83aede92017ac290a7f2bd606b01950cab2c0e88093d5f2dc9d2ae83bd94db96 ✓
D="$HOME/.cache/tauri/NSIS-plugins/nsis_tauri_utils-0.6.1" && mkdir -p "$D" && unzip -q /tmp/nsis_utils.zip -d "$D"
# 三个 DLL 的 SHA-256 与 tauri-bundler 常量逐一核对：
#   x86-unicode  fc918620b9b0cf5166bf2d341e961c60a10b27161f668225e6bff41e5371a8b9 ✓
#   x86-ansi     f4987cf181a1b52dcdce0fc0ce5e1674bee9b6d10bda9bfd69e136b36d517014 ✓
#   amd64-unicode 5dc24f5ceb783d7e90bfbe62548cfbb059b1cb9ad7618cbdbfa28fa5d3b992d6 ✓

# ⑤ tauri 内置 NSIS 3.13 的 RestartManager.nsh：Ubuntu nsis 3.08 缺该 include（见 §5.3）
#    nsis-3.13.zip 取自 tauri binary-releases，SHA-1 db14f8af2ea346b786c6ae19343f61aaf5e09b8e ✓（与 tauri-bundler 常量一致）
unzip -p /tmp/nsis-3.13.zip 'nsis-3.13/Include/Win/RestartManager.nsh' | sudo tee /usr/share/nsis/Include/Win/RestartManager.nsh >/dev/null
```

MSVC CRT/SDK（xwin）：首次 `cargo xwin build` 自动从微软 CDN 下载 + 展开到 `/runtime/cache/user/cargo-xwin/xwin`（`crt/` 110 MB + `sdk/` 253 MB，约 616 MB；下载+解压耗时 **10m25s**，之后复用；`XWIN_ARCH=x86_64` 只下载 x64，避免默认的 x86_64+aarch64 双份）。WebView2 引导器由 tauri-bundler 在打包时从 `https://go.microsoft.com/fwlink/p/?LinkId=2124703` 下载到 `/runtime/cache/user/tauri/MicrosoftEdgeWebview2Setup.exe`（1 993 952 B）。

### 4.4 Windows 发布构建 + NSIS 打包命令

```bash
export PATH="$HOME/.cargo/bin:$PATH"
export XWIN_ARCH=x86_64 CARGO_BUILD_JOBS=2
unset RUSTFLAGS          # 不要加 +crt-static，原因见 §5.2
cd /home/user/Doubao/chats/38461088307197954/Expl/src-tauri
cargo tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
```

产物：

- `src-tauri/target/x86_64-pc-windows-msvc/release/expl.exe`
- `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Expl_0.2.0_x64-setup.exe`
- `target/x86_64-pc-windows-msvc/release/nsis/x64/installer.nsi`（tauri-bundler 生成的 NSIS 脚本，可审计安装/卸载逻辑）

### 4.5 产物校验（云主机实测）

| 文件 | 大小 | SHA-256 | 类型 |
| --- | ---: | --- | --- |
| `expl.exe` | 10 855 936 B | `e711b103a04186d7cf76af0d2d3ead2bffa00866f59bf36d2d42e4ef45de3e9d` | `PE32+ executable (GUI) x86-64, for MS Windows` |
| `Expl_0.2.0_x64-setup.exe` | 4 400 718 B（4.20 MiB） | `2674318bcd2036e3f17f948533533c8ce82ec402003243d15a4e57f0646c8a32` | `PE32 executable (GUI) Intel 80386 (stripped to external PDB), for MS Windows`（NSIS Unicode 安装器） |

`expl.exe` 结构（`objdump -h/-p` + `strings -el`）：

- 节：`.text .rdata .data .pdata .00cfg .tls _RDATA .rsrc(0x7740) .reloc` —— **`.rsrc` 存在**。
- `.rsrc` 内含：应用图标（`icons/icon.ico`，resource id 由 tauri-utils 指定）、应用 manifest、VERSIONINFO。
- UTF-16 字符串可检出：`Expl`、`0.2.0`、`Virshow`、`ProductName`、`FileDescription`、`2026 Virshow`。
- 导入 DLL：仅 `ADVAPI32/BCRYPT/comctl32/combase/dwmapi/gdi32/imm32/kernel32/msimg32/ntdll/ole32/oleaut32/shell32/shlwapi/user32` + `api-ms-win-*` 系统 API Set（含 `api-ms-win-crt-*`，Win10+ 系统自带）；**无 `VCRUNTIME140.dll` / `VCRUNTIME140_1.dll`**（已静态链接 VC 运行时）。

生成的 `installer.nsi` 关键事实（审计）：

- `!define MANUFACTURER "Virshow"`、`!define PRODUCTNAME "Expl"`、`!define VERSION "0.2.0"`。
- `!define INSTALLMODE "currentUser"` → `RequestExecutionLevel user`；默认 `$INSTDIR = $LOCALAPPDATA\Expl`（支持 `/D=` 覆盖、记住上次安装目录）。
- `!define INSTALLWEBVIEW2MODE "embedBootstrapper"`、`WEBVIEW2BOOTSTRAPPERPATH=/runtime/cache/user/tauri/MicrosoftEdgeWebview2Setup.exe`、`webview2_installer_args="/silent"`（由 `includes/webview2.nsh` 在检测到缺 Runtime 时执行内嵌引导器）。
- 安装：写 `expl.exe`（`File "${MAINBINARYSRCPATH}"`）、写 `uninstall.exe`、写卸载注册表项 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{...}`（`UninstallString` = `"$INSTDIR\uninstall.exe"`）、开始菜单/桌面快捷方式（`CreateShortCut`，卸载时校验快捷方式目标再删）。
- 卸载：删安装目录 `RMDir "$INSTDIR"`、开始菜单目录、桌面快捷方式、卸载注册表；「Delete app data」复选框（或静默 `/DELETEAPPDATA`）会删 `%APPDATA%\dev.virshow.expl` 与 `%LOCALAPPDATA%\dev.virshow.expl`。
- 只观察到 1 条无害警告：`warning 5202: -OUTPUTCHARSET is disabled for non Win32 platforms.`（Linux 版 makensis 不支持 OUTPUTCHARSET 指令）。链接阶段仅 1 条 `LNK4099`（`libvcruntime.lib(*.obj)` 缺 PDB 调试信息，静态运行库无 PDB，纯提示）。

---

## 5. 过程中踩到 / 修掉的问题

### 5.1 `clang-cl` 缺失（finder-app build script 的 cc-rs 探测）

- 现象：首次 `cargo tauri build --runner cargo-xwin` 在 `finder-app` build script 失败：
  `warning: finder-app@0.2.0: Compiler family detection failed due to error: ToolNotFound: failed to find tool "clang-cl": No such file or directory (os error 2)` → `error occurred in cc-rs: failed to find tool "clang-cl"`。
- 原因：`tauri-build → tauri-winres → embed-resource` 在预处理 `.rc` 时调用 `cc` 探测编译器；cargo-xwin 默认把 `CC_x86_64_pc_windows_msvc=clang-cl`，而云主机只有 `llvm-rc`/`lld-link`/`llvm-14`，没有 clang。
- 修复：只下载 `clang-14`（81 KB）+ `libclang1-14`（6.79 MB）+ `libclang-common-14-dev`（5.98 MB）并用 `dpkg -i` 安装（`libclang-cpp14`、`libllvm14`、`llvm-14` 已随 llvm 安装），执行 `ln -sf /usr/bin/clang-14 /usr/local/bin/clang`；cargo-xwin 随后自动把缓存目录的 `clang-cl` 软链到 PATH 中的 `clang`。`dpkg` 因 `libc6-i386` 等可选依赖把 `clang-14` 标为 `iU`（未完成 configure），但二进制可用，构建通过。**不要在 apt 里直接 `apt-get install clang`**：会连带升级 23 个基础包（libc6/libstdc++ 等）且 aliyun 镜像速度很慢。

### 5.2 exe 没有 `.rsrc` + `RUSTFLAGS=+crt-static` 与 tauri-build 冲突

- 发现：第一次成功产出 NSIS 安装包后检查 `expl.exe`，`objdump -h` **没有 `.rsrc`**、`strings -el` 找不到版本字符串；虽然 `crates/app/build.rs` 已让 `tauri-build` 生成并打印 `resource.lib`（30 292 B，含 `VERSIONINFO` 与图标），但它作用于 lib crate `finder-app`，最终链接的是根 package `expl` 的 bin。`embed-resource` 发出的是 `cargo:rustc-link-arg-bins=/.../resource.lib`，Cargo 只对**同一 package** 的 target 生效，不跨 package 传递。
- 修复：新增根 `src-tauri/build.rs` 同样调用 `tauri_build::try_build`，并给根 package 加 `tauri-build` build-dependency；重建后 `expl.exe` 增加 `.rsrc` 0x7740 B，版本字符串出现。
- 遇到的二次问题：最初为了静态 VC 运行时手动设 `RUSTFLAGS="-C target-feature=+crt-static"`，但 `tauri-build` 默认 `build.windows.staticVCRuntime = true`，它本来就给链接器发 `/NODEFAULTLIB:vcruntime.lib /DEFAULTLIB:libcmt.lib /DEFAULTLIB:libvcruntime.lib /DEFAULTLIB:ucrt.lib`，与 cargo-xwin 的 `+crt-static` 处理（`-nodefaultlib:ucrt -defaultlib:libucrt` 等）叠加后链接失败（`lld-link: error: undefined symbol: terminate` 等，来自 `libvcruntime.lib(frame.obj)`）。**去掉 RUSTFLAGS**、只让 tauri-build 的 `staticVCRuntime` 生效，链接成功；最终 exe 无 `VCRUNTIME140*.dll` 导入，运行时只需 Win10+ 系统自带 `api-ms-win-crt-*` API Set。

### 5.3 NSIS 3.08 缺 `Win\RestartManager.nsh`

- 现象：tauri-bundler 调系统 `makensis` 报 `!include: could not find: "Win\RestartManager.nsh"`（`installer.nsi` 第 28 行）。
- 原因：tauri-bundler 2.11.1 的模板会 `!include "Win\RestartManager.nsh"`（`includes/process.nsh` 用 `RestartManager_StartSession / RegisterFile / Shutdown / EndSession` 检查并请求关闭占用安装文件的进程）；Ubuntu 22.04 的 `nsis 3.08-2` 的 `Include/Win/` 里没有这个头文件（只有一个 `Win\COM.nsh`/`Propkey.nsh` 等）。
- 修复：从 tauri 官方 `binary-releases` 的 `nsis-3.13.zip`（SHA-1 与 tauri-bundler 内置常量 `DB14F8AF...5E09B8E` 一致）提取 `Include/Win/RestartManager.nsh`（3 578 B）复制到 `/usr/share/nsis/Include/Win/`。之后 `makensis` 一次编译通过。
- 备注：这是 Linux 交叉打包的权宜方案（系统 3.08 vs tauri 期望 3.13）；Windows 宿主上 tauri-bundler 会自动下载并使用其内置 NSIS 3.13，不需要手工补文件。安装器实际运行行为仍须真机验证。

### 5.4 网络与依赖

- GitHub 下载一律走用户指定的代理前缀，不直连：`cfgh.ikgy.top` 成功下载 `cargo-xwin` 预编译包（`github.chenc.dev` 对该 release asset 返回 403）；`github.chenc.dev` 成功下载 `nsis_tauri_utils-0.6.1.zip`。两者 SHA-256 均核对通过。
- `cargo install cargo-xwin` 源码编译在 2 vCPU 上卡在 `aws-lc-sys` 的 C 代码（`gcc -O3`，5 分钟才 170+ 个 .o），改用官方 Release 预编译二进制（3.77 MB，musl 静态）后立刻可用。
- `nsis`/`lld` 之前 `apt-get install` 过程中出现过卡住（sleep 约 7 分钟），换单独包安装 + 已装 llvm 后解决；`pkill -f "cargo install cargo-xwin"` 会误杀自身 bash（命令行含同样字符串），需用 `pkill -f "cargo[ ]install cargo-xwin"` 或按 PID 杀。
- 磁盘：Windows release 交叉构建前删掉了 `src-tauri/target/debug/{build,deps,.fingerprint}`（约 6 GB）腾出空间；xwin 缓存约 616 MB；最终 `target/` 仍包含 debug（重建）与 win release。注意 `~` 展开是 `/home/user`，但 cargo-xwin/tauri 的缓存目录在 `/runtime/cache/user/...`（`XDG_CACHE_HOME` 指向），`fetch` 插件和 WebView2 bootstrapper 都缓存在那里，不是 `~/.cache`。

---

## 6. 已知限制（现阶段）

1. **安装包 / exe 尚未在真实 Windows 上运行**：本阶段只在 Linux 完成交叉编译、产物静态校验与 NSIS 脚本审计；Windows 11/10 上的安装、SmartScreen、WebView2 引导、启动、四视图/重命名/拖拽/标签/快速查看/回收站/设置/暗色/窗口控制回归、卸载残留清理均为**待真机复验**项。
2. **未做代码签名**：`expl.exe` 与 `setup.exe` 均无 Authenticode 签名，首次运行会触发 SmartScreen 提示；正式分发需购证书后配置 `bundle.windows.certificateThumbprint` 或 `signCommand`。
3. **仅 NSIS 安装包，无 MSI**：`bundle.targets: "all"` 未改，但本阶段只 `--bundles nsis`；WiX 未配置/未产出 `.msi`。
4. **NSIS 工具版本**：Linux 交叉打包用的是系统 `makensis 3.08` + 手工拷入 `Win\RestartManager.nsh`，而 tauri 自带/验证的是 NSIS 3.13（Windows 宿主会自动使用 3.13）；`-OUTPUTCHARSET` 警告来自 3.08 在非 Win32 宿主上的限制，不影响生成产物，但安装器行为仍需真机确认。
5. **WebView2 为在线引导安装**：`embedBootstrapper` 内嵌的引导器只有约 1.99 MB，安装 Runtime 时仍需联网下载；完全离线环境需改 `offlineInstaller` 或预装 Evergreen Runtime（Win11 自带）。
6. **Tauri CLI 交叉打包标记 experimental**：日志有 `Warn Cross-platform compilation is experimental and does not support all features...`，属于 tauri 自身提示；实际产出了 exe 与安装包，真机行为待验证。Windows 原生 `cargo tauri build` 仍是更稳妥的正式发布路径。
7. **Phase 3 遗留未变**：任务暂停、目录列表 generation/渐进更新、可选 `indexd` 未做。

---

## 7. Windows 真机复验清单（做到哪项勾哪项）

> 本机 `D:\AI\Deepseekharness\Expl\dist\windows\` 已同步 `Expl_0.2.0_x64-setup.exe` 与 `expl.exe`（SHA-256 与 §4.5 对照）。以下**全部在 Windows 真机执行**，云主机不参与。

### 7.1 安装包与安装 / 卸载

- [ ] 在 Windows 11（或装有 WebView2 Runtime 的 Windows 10）上双击 `dist\windows\Expl_0.2.0_x64-setup.exe`。
  - 预期：弹出 SmartScreen「Windows 已保护你的电脑」→「更多信息」→「仍要运行」（未签名）。
  - 预期：NSIS 向导英文界面，无需管理员 UAC（per-user）。
- [ ] 完成安装：检查 `%LOCALAPPDATA%\Expl\expl.exe` 存在、版本 0.2.0；开始菜单与（若勾选）桌面快捷方式图标为蓝色 Finder 笑脸；右键 `expl.exe` → 属性 → 详细信息显示 ProductName=Expl、FileVersion=0.2.0、CompanyName=Virshow、LegalCopyright。
- [ ] 在**未安装 WebView2 Runtime** 的 Win10（或先卸载 WebView2）上测试：安装器应静默运行内嵌引导器安装 Evergreen Runtime（需联网），再继续安装。
- [ ] 启动应用：标题栏/任务栏/Alt-Tab 图标为 Expl 图标；默认窗口 1440×900 居中；浏览 `demo-folder/`。
- [ ] 卸载：设置 → 应用 → Expl → 卸载（或 `%LOCALAPPDATA%\Expl\uninstall.exe`）；观察是否询问「Delete app data」；勾选删除后检查 `%LOCALAPPDATA%\Expl`、`%APPDATA%\dev.virshow.expl`、`%LOCALAPPDATA%\dev.virshow.expl`、开始菜单/桌面快捷方式、`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall` 对应项均已清空（卸载无残留）。
- [ ] 重复安装/升级：连装两次不报错；`allowDowngrades=false` 时安装旧版本应被拒绝（可选）。

### 7.2 功能回归（真机）

- [ ] 四视图（图标 / 列表 / 分栏 / 画廊）切换与滚动；10 000 项夹具流畅度。
- [ ] 重命名（行内/对话框/Undo）、拖拽（应用内 HTML5 DnD，含从资源管理器的可选增强未做）、标签、快速查看、回收站/放回原处/清空、设置面板、暗色模式、窗口控制（红黄绿交通灯、拖动、边缘缩放、双击标题栏最大化）。
- [ ] Phase 2 真机项：KnownFolder（桌面/文稿/下载真实路径）、磁盘卷标/容量、`explorer.exe /select,` 定位、打开文件、`notify` 自动刷新、从资源管理器拖入（未做，记录即可）。
- [ ] Phase 3 真机项：后台复制进度卡 / Cancel 清理半成品 / 取消 Toast、Activity Log、重命名 Undo。

### 7.3 可选：在 Windows 上做原生发布构建（推荐用于正式发布）

```powershell
# 前置：Rust stable-msvc + VS Build Tools 2022（C++ 桌面开发 + Windows SDK）+ cargo install tauri-cli --version "^2"
cd D:\AI\Deepseekharness\Expl\src-tauri
cargo test -p finder-core -p finder-platform
cargo tauri build --bundles nsis
# 产物：target\release\expl.exe 与 target\release\bundle\nsis\Expl_0.2.0_x64-setup.exe
```

Windows 原生构建时 tauri-bundler 会自动下载并使用内置 NSIS 3.13 + nsis_tauri_utils 插件，无需本文 §4.3 的手工补 `RestartManager.nsh` / 预置插件。若要正式分发，需配置代码签名证书后再 `cargo tauri build`。

---

## 8. 截图索引

| 文件 | 内容 |
| --- | --- |
| `docs/screenshots/phase4-app-icon.png` | 新图标多尺寸预览（512 + 256/128/64/48/32/24/16 + 深色卡片） |
| `docs/screenshots/phase4-linux-run.png` | v0.2.0 Linux 二进制在 Xvfb 启动：窗口标题「Expl」、Dock 新图标、Projects 列表（alpha-renamed.txt / beta.txt / 大文件.bin） |

## 9. 下一步

1. 在 Windows 真机按 §7 执行安装/运行/卸载复验并回填结果；若真机复验发现问题，再按需调整 `tauri.conf.json` / NSIS 参数。
2. 需要正式对外分发时：配置代码签名证书（去掉 SmartScreen 提示）；可选补充 WiX MSI 或 AppImage/deb。
3. Phase 3 遗留可选项：任务暂停、目录列表 generation 渐进更新、`indexd` 搜索索引。