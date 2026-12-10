#!/usr/bin/env bash
set -euo pipefail
trap 'printf "依赖检查/安装失败：第 %s 行，退出码 %s。\n" "$LINENO" "$?" >&2' ERR

usage() {
  printf '用法：bash scripts/install-linux-deps.sh (--check | --install) [deb | appimage]\n'
  printf '  安装包格式默认为 appimage。deb 只检查桌面运行库。\n'
  printf '  --check    只读检查 Ubuntu 22.04+ 运行依赖；缺少依赖时退出 1。\n'
  printf '  --install  显式刷新 APT 索引并安装缺少的运行依赖（需要 root/sudo）。\n'
}

if (( $# == 0 )); then usage; exit 0; fi
if (( $# > 2 )); then usage >&2; exit 2; fi
case "$1" in
  --check|--install) mode=$1 ;;
  *) usage >&2; exit 2 ;;
esac
format=${2-appimage}
case "$format" in
  deb|appimage) ;;
  *) usage >&2; exit 2 ;;
esac

fail() { printf '错误：%s\n' "$*" >&2; exit 1; }
[[ $(uname -s) == Linux ]] || fail '仅支持 Ubuntu Linux 22.04+。'
[[ -r /etc/os-release ]] || fail '无法读取 /etc/os-release，不能确认系统支持范围。'
# 只能依据真实系统文件判断支持范围；不提供环境变量或参数覆盖，避免在其他发行版误装。
ID= VERSION_ID=
source /etc/os-release
[[ $ID == ubuntu ]] || fail '仅支持 ID=ubuntu；不根据 ID_LIKE 猜测衍生发行版兼容性。'
[[ $VERSION_ID =~ ^[0-9]{2}\.[0-9]{2}$ ]] || fail 'Ubuntu VERSION_ID 格式不可识别。'
for command_name in dpkg dpkg-query apt-cache; do
  command -v "$command_name" >/dev/null || fail "缺少系统命令：$command_name"
done
dpkg --compare-versions "$VERSION_ID" ge 22.04 || fail 'Ubuntu 版本低于 22.04。'
export LC_ALL=C

# 使用运行库而非 -dev/编译工具链；SVG loader 会依赖带入 librsvg2-2 与 GdkPixbuf。
packages=(libwebkit2gtk-4.1-0 libayatana-appindicator3-1 librsvg2-common)
# Ubuntu 24.04 的 time_t 迁移重命名了 FUSE2 库；不安装 fuse 元包，避免替换已有 fuse3。
# 包依据：https://packages.ubuntu.com/{jammy,noble}/ 与 AppImage 官方 FUSE 排错文档。
if [[ $format == appimage ]]; then
  if dpkg --compare-versions "$VERSION_ID" ge 24.04; then
    packages+=(libfuse2t64)
  else
    packages+=(libfuse2)
  fi
fi

installed() {
  local status
  status=$(dpkg-query -W -f='${Status}' "$1" 2>/dev/null) || return 1
  [[ $status == 'install ok installed' ]]
}

missing=()
for package in "${packages[@]}"; do
  if installed "$package"; then
    printf '已安装：%s\n' "$package"
  else
    missing+=("$package")
    printf '缺少：%s\n' "$package"
  fi
done
if (( ${#missing[@]} == 0 )); then
  printf '运行依赖检查通过（未验证桌面会话、托盘扩展或内核 FUSE 可用性）。\n'
  exit 0
fi

privilege=()
if [[ $mode == --install ]]; then
  command -v apt-get >/dev/null || fail '缺少系统命令：apt-get'
  if (( EUID != 0 )); then
    command -v sudo >/dev/null || fail '安装需要 root 或 sudo。'
    privilege=(sudo)
  fi
  "${privilege[@]}" apt-get update
fi

# --check 不更新索引；候选缺失可能是本地索引过期或仓库未启用，不能擅自加源/猜包。
unavailable=0
for package in "${missing[@]}"; do
  policy=$(apt-cache policy "$package")
  candidate=$(awk '$1 == "Candidate:" { print $2; exit }' <<< "$policy")
  if [[ -z $candidate || $candidate == '(none)' ]]; then
    printf '当前 APT 索引没有候选：%s；请核对官方软件源（可能需要 universe）及索引。\n' "$package" >&2
    unavailable=1
  else
    printf '可安装：%s (%s)\n' "$package" "$candidate"
  fi
done
(( unavailable == 0 )) || fail '缺少可用候选，未执行安装。'
if [[ $mode == --check ]]; then
  printf '依赖尚未齐全；确认后运行 --install。此次未修改系统。\n'
  exit 1
fi

# 保留 APT 的人工确认；禁止删除已安装软件，不执行 autoremove、降级或自动改源。
"${privilege[@]}" apt-get --no-remove install --no-install-recommends "${missing[@]}"
for package in "${packages[@]}"; do
  installed "$package" || fail "安装后仍未就绪：$package"
done
printf '运行依赖已就绪；实际启动仍需要有效的 Linux 图形桌面会话。\n'
