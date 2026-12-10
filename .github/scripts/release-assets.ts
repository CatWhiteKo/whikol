// 手动安装文件和自动更新文件用途不同，任一缺失都不能发布该目标。
const requirements: Record<string, string[]> = {
  'windows-x86_64': ['.msi'],
  'darwin-aarch64': ['.app.tar.gz', '.dmg'],
  'darwin-x86_64': ['.app.tar.gz', '.dmg'],
  'linux-x86_64': ['.AppImage', '.deb'],
};

export function selectAssets(platform: string, files: string[]) {
  const suffixes = requirements[platform];
  if (!suffixes) throw new Error('未知发布平台：' + platform);
  const selected = suffixes.map(suffix => {
    const matches = files.filter(path => path.endsWith(suffix));
    if (matches.length !== 1) throw new Error(platform + ' 需要一个 ' + suffix + ' 文件，实际为 ' + matches.length + ' 个');
    return matches[0];
  });
  const [update] = selected;
  if (!files.includes(update + '.sig')) throw new Error(platform + ' 缺少更新包对应的签名');
  // 只收录此平台要求的文件及其对应签名，避免意外构件进入下载目录。
  return { update, assets: selected.flatMap(path => [path, ...files.filter(file => file === path + '.sig')]) };
}
