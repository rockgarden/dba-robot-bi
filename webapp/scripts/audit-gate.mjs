/**
 * pnpm audit 门禁（重构计划 §7.2；security-audit.md §4 第 4 条）。
 *
 * `pnpm audit --prod --audit-level=high` 非零即失败的常规门禁无法表达书面豁免
 * （npmmirror 无 audit 端点 + 豁免清单），故用 --json 自行过滤：
 *   - scope 固定生产依赖（--prod），级别 ≥ high（--json 里 severity high|critical）；
 *   - 命中 audit-exemptions.json 白名单的模块放行（打印豁免摘要）；
 *   - 其余任一 high/critical → 退出码 1。
 *
 * npmmirror 无 audit 端点，固定回源 npmjs（单次绕回，不改变依赖安装镜像）。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const exemptions = JSON.parse(readFileSync(join(here, 'audit-exemptions.json'), 'utf8'));

let raw;
try {
  raw = execFileSync(
    'pnpm',
    ['audit', '--prod', '--json', '--registry=https://registry.npmjs.org/'],
    { cwd: join(here, '..'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
} catch (err) {
  // pnpm audit 在有命中时退出码非 0，--json 结果仍在 stdout
  raw = String(err.stdout ?? '');
  if (!raw.trim().startsWith('{')) {
    console.error('pnpm audit 执行失败（非 JSON 输出）：', err.stderr ?? err.message);
    process.exit(2);
  }
}

const report = JSON.parse(raw);
const advisories = Object.values(report.advisories ?? {});
const hitting = advisories.filter((a) => a.severity === 'high' || a.severity === 'critical');

const exempt = [];
const violations = [];
for (const a of hitting) {
  const moduleName = a.module_name;
  if (exemptions[moduleName]) {
    if (!exempt.some((e) => e.module === moduleName)) {
      exempt.push({ module: moduleName, severity: a.severity, reason: exemptions[moduleName] });
    }
  } else {
    violations.push({
      module: moduleName,
      severity: a.severity,
      title: a.title,
      id: a.id,
      vulnerable: a.vulnerable_versions,
      patched: a.patched_versions,
    });
  }
}

console.log(`pnpm audit --prod：共 ${advisories.length} 条 advisory，high/critical ${hitting.length} 条。`);
for (const e of exempt) {
  console.log(`  豁免 [${e.severity}] ${e.module}：${e.reason}`);
}
if (violations.length > 0) {
  console.error(`\n发现未豁免的 high/critical ${violations.length} 条，门禁失败：`);
  for (const v of violations) {
    console.error(`  [${v.severity}] ${v.module} <${v.vulnerable}> → 修复版 ${v.patched}`);
    console.error(`    ${v.title} (GHSA/${v.id})`);
    console.error('    处置：补丁级 overrides 或在 security-audit.md §5 登记豁免后更新 audit-exemptions.json');
  }
  process.exit(1);
}
console.log('门禁通过：无未豁免的 high/critical。');
