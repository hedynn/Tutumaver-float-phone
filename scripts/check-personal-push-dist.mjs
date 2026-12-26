#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pairs = [
  ["supabase/functions/ai-phone-push/index.ts", "public/ai-phone-push/gateway.mjs"],
  ["docs/personal-push-supabase.sql", "public/ai-phone-push/schema.sql"],
];

const failures = [];
for (const [source, output] of pairs) {
  const sourceText = readFileSync(resolve(root, source), "utf8");
  const outputText = readFileSync(resolve(root, output), "utf8");
  if (sourceText !== outputText) failures.push(`${output} 与 ${source} 不一致`);
}

const workerSource="supabase/functions/push-generate/index.ts";
const workerOutput="public/ai-phone-push/push-generate.mjs";
const worker=buildSync({entryPoints:[resolve(root,workerSource)],absWorkingDir:root,bundle:true,
  platform:"neutral",format:"esm",target:"es2022",write:false,legalComments:"none"}).outputFiles[0].text;
if(worker!==readFileSync(resolve(root,workerOutput),"utf8")) failures.push(workerOutput+" 与其共享源不一致");

const forbiddenOrigin = "floatbubble.netlify.app";
for (const file of [...new Set([...pairs.flat(),workerSource,workerOutput])]) {
  if (readFileSync(resolve(root, file), "utf8").includes(forbiddenOrigin)) {
    failures.push(`${file} 含有私有站点地址`);
  }
}

if (failures.length > 0) {
  console.error(failures.map(item => `- ${item}`).join("\n"));
  console.error("请运行 npm run push:build-dist 后重试。");
  process.exit(1);
}

console.log("[personal-push-dist] 源文件、公开部署包与通用站点配置一致。");
