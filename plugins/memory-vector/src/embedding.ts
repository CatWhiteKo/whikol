const dimensions = 1024;

export function embedText(text: string): Float32Array {
  const vector = new Float32Array(dimensions);
  const counts = new Map<string, number>();
  const add = (term: string) => counts.set(term, (counts.get(term) ?? 0) + 1);
  // NFKC 可将全角拉丁文本与半角查询匹配；汉字连续片段使用单字及相邻双字覆盖不同切分。
  const segments = text.normalize('NFKC').toLowerCase().match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu);
  for (const match of segments ?? []) {
    if (/^\p{Script=Han}/u.test(match)) {
      const characters = Array.from(match);
      for (let index = 0; index < characters.length; index++) {
        add(characters[index]);
        if (index > 0) add(characters[index - 1] + characters[index]);
      }
    } else {
      add(match);
    }
  }
  // 使用固定哈希保证同一数据库在重启后仍可查询。对频率取对数以减轻重复词的影响。
  for (const [term, count] of counts) {
    let hash = 2166136261;
    for (const character of term) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
    const bucket = (hash >>> 0) % dimensions;
    vector[bucket] += (hash < 0 ? -1 : 1) * (1 + Math.log(count));
  }
  return vector;
}
