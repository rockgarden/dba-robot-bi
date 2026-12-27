// 契约漂移比对(springdoc-pipeline.md §3;ubuntu-ci.yml 与 .gitlab-ci.yml 共用本脚本)。
// 用法:node check-contract-drift.mjs <fetched.json> <committed.json>
// springdoc 输出的 schema 属性顺序跨 JVM 启动不稳定(2026-12-27 本地同代码两次 boot 实测:
// 内容一致、仅顺序漂移),双方必须键排序归一化后比对,裸 git diff 会误报。
import { readFileSync } from 'node:fs';

const norm = (v) =>
  Array.isArray(v)
    ? v.map(norm)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]))
      : v;

const [fetchedPath, committedPath] = process.argv.slice(2);
if (!fetchedPath || !committedPath) {
  console.error('用法:node check-contract-drift.mjs <fetched.json> <committed.json>');
  process.exit(2);
}

const fetched = JSON.parse(readFileSync(fetchedPath, 'utf8'));
delete fetched.servers; // 与入库产物同口径:剥离环境相关 servers
const committed = JSON.parse(readFileSync(committedPath, 'utf8'));

if (JSON.stringify(norm(committed)) !== JSON.stringify(norm(fetched))) {
  console.error('::error::OpenAPI 契约与后端实现漂移:重跑 springdoc-pipeline.md §3 步骤并提交新产物');
  process.exit(1);
}
console.log('契约一致(键排序归一化比对通过)');
