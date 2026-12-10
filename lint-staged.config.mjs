export default {
  // 提交检查只报告问题，不替用户修改代码或把格式化结果自动加入暂存区。
  '*.{ts,tsx}': 'eslint --max-warnings=0',
  '*.{json,jsonc,yaml,yml,md}': 'prettier --check',
};
