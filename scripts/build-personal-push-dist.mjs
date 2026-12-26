#!/usr/bin/env node

import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(root, "public/ai-phone-push");
mkdirSync(output, { recursive: true });

copyFileSync(resolve(root, "supabase/functions/ai-phone-push/index.ts"), resolve(output, "gateway.mjs"));
const bundled=buildSync({entryPoints:[resolve(root,"supabase/functions/push-generate/index.ts")],
  absWorkingDir:root,bundle:true,platform:"neutral",format:"esm",target:"es2022",write:false,legalComments:"none"});
writeFileSync(resolve(output,"push-generate.mjs"),bundled.outputFiles[0].text);
copyFileSync(resolve(root, "docs/personal-push-supabase.sql"), resolve(output, "schema.sql"));

console.log("[personal-push-dist] 已生成个人离线推送部署包。");
