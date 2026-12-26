#!/usr/bin/env node
// 从 src/app/migrated-routes.ts 生成 route-manifest.json（计划 §5.1：路由清单单一来源）。
// Spring ConsoleRouteFilter 读取该清单决定哪些导航请求 forward 到 /webapp-next/index.html；
// CI 通过「重新生成 + git diff --exit-code」做漂移检查。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(path.join(root, 'src/app/migrated-routes.ts'), 'utf8');
const body = source.match(/MIGRATED_ROUTES[^=]*=\s*\[([\s\S]*?)\]/);
if (!body) {
  console.error('未在 migrated-routes.ts 中找到 MIGRATED_ROUTES 定义');
  process.exit(1);
}
const routes = [...body[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const json = JSON.stringify({ source: 'webapp/apps/console/src/app/migrated-routes.ts', routes }, null, 2) + '\n';

writeFileSync(path.join(root, 'route-manifest.json'), json);
if (process.argv.includes('--dist') && existsSync(path.join(root, 'dist'))) {
  writeFileSync(path.join(root, 'dist', 'route-manifest.json'), json);
}
console.log(`route-manifest.json 已生成：${routes.length} 条已迁移路由`);
