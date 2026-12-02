// 仅声明脚本实际使用的无类型第三方 API；解析产物保持 unknown，由调用方校验。
declare module 'js-yaml' {
  export function load(source: string): unknown;
}
declare module 'simple-git-hooks' {
  const hooks: { setHooksFromConfig(root: string, argv: string[]): void | Promise<void> };
  export default hooks;
}
