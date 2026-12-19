#!/usr/bin/env bash
# 云电脑（豆包云主机，Ubuntu 22.04）环境初始化脚本 —— 幂等，可重复执行。
#
# 背景：云主机的系统层（/usr、/etc、/var）在容器重启后会回到镜像基线，
# 而 /home/user（Rust 工具链、cargo 缓存、本仓库）会保留。
# 因此每次重启后如发现 gtk/webkit 开发包或 apt 源丢失，重新执行本脚本即可：
#   bash scripts/cloud-setup.sh
#
# 内容：
#   1. apt 源切到阿里云 HTTPS 镜像（archive.ubuntu.com 在该网络不通）
#   2. 安装 Tauri 2 在 Linux 上编译所需的系统开发库
#   3. 安装/确认 rustup + Rust stable + rustfmt + clippy
#   4. 安装/确认 Tauri CLI 2（cargo-tauri）
set -euo pipefail

log() { printf '\n[cloud-setup] %s\n' "$*"; }

# ---------- 1. apt 源 ----------
if ! grep -q 'mirrors.aliyun.com' /etc/apt/sources.list 2>/dev/null; then
  log "切换 apt 源到 mirrors.aliyun.com（原文件备份为 sources.list.orig.bak）"
  [ -f /etc/apt/sources.list.orig.bak ] || sudo cp /etc/apt/sources.list /etc/apt/sources.list.orig.bak
  sudo sed -i \
    -e 's#http://archive.ubuntu.com/ubuntu#https://mirrors.aliyun.com/ubuntu#g' \
    -e 's#http://security.ubuntu.com/ubuntu#https://mirrors.aliyun.com/ubuntu#g' \
    /etc/apt/sources.list
fi

# ---------- 2. Tauri Linux 系统库 ----------
need_pkgs=()
for p in libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libayatana-appindicator3-dev libxdo-dev; do
  dpkg -s "$p" >/dev/null 2>&1 || need_pkgs+=("$p")
done
if [ "${#need_pkgs[@]}" -gt 0 ]; then
  log "安装系统库：${need_pkgs[*]}"
  sudo DEBIAN_FRONTEND=noninteractive apt-get update -o Acquire::Retries=2
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${need_pkgs[@]}"
else
  log "Tauri Linux 系统库已齐全"
fi

# ---------- 2b. llvm-rc（Windows 目标交叉类型检查用） ----------
# tauri-build 在 Windows 目标上通过 tauri-winres 调 llvm-rc 编译资源文件；缺它时 `cargo check --target x86_64-pc-windows-*` 会在 finder-app 的 build script 处失败。
if ! command -v llvm-rc >/dev/null 2>&1; then
  log "安装 llvm（提供 llvm-rc，用于 Windows 目标 cargo check）"
  sudo DEBIAN_FRONTEND=noninteractive apt-get update -o Acquire::Retries=2
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y llvm
fi

# ---------- 3. Rust 工具链 ----------
export PATH="$HOME/.cargo/bin:$PATH"
if [ ! -x "$HOME/.cargo/bin/rustup" ]; then
  log "安装 rustup + Rust stable（minimal）"
  curl -sSf --proto '=https' --tlsv1.2 https://sh.rustup.rs -o /tmp/rustup-init.sh
  sh /tmp/rustup-init.sh -y --profile minimal --default-toolchain stable --no-modify-path
fi
grep -q 'cargo/bin' "$HOME/.bashrc" 2>/dev/null || echo 'export PATH="$HOME/.cargo/bin:$PATH"' >> "$HOME/.bashrc"
grep -q 'cargo/bin' "$HOME/.profile" 2>/dev/null || echo 'export PATH="$HOME/.cargo/bin:$PATH"' >> "$HOME/.profile"
rustup component add rustfmt clippy >/dev/null 2>&1 || true

# ---------- 4. Tauri CLI ----------
if ! command -v cargo-tauri >/dev/null 2>&1; then
  log "安装 tauri-cli ^2（编译约 15-20 分钟）"
  cargo install tauri-cli --version "^2" --locked
fi

log "完成。版本确认："
rustc -V
cargo -V
cargo tauri --version
pkg-config --modversion webkit2gtk-4.1 gtk+-3.0 libsoup-3.0