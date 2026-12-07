#!/usr/bin/env node
import { statSync, mkdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

function fetchViaCurl(url, dest) {
  const r = spawnSync('curl', ['-sSL', '--max-time', '300', '-o', dest, url], {
    stdio: 'inherit',
  });
  if (r.status !== 0) throw new Error(`curl exit ${r.status}`);
}

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'src-tauri', 'assets');
mkdirSync(assets, { recursive: true });

const REPO = 'Xenova/bge-small-zh-v1.5';
const SOURCES = [
  (path) => `https://modelscope.cn/models/${REPO}/resolve/master/${path}`,
  (path) => `https://hf-mirror.com/${REPO}/resolve/main/${path}`,
  (path) => `https://huggingface.co/${REPO}/resolve/main/${path}`,
];
const FILES = [
  {
    path: 'onnx/model_quantized.onnx',
    out: 'bge-small-zh-v1.5-int8.onnx',
    minMB: 15, maxMB: 35,
  },
  {
    path: 'vocab.txt',
    out: 'bge-vocab.txt',
    minKB: 50, maxKB: 500,
  },
];

async function downloadOne(f) {
  const dest = join(assets, f.out);
  if (existsSync(dest)) {
    const sz = statSync(dest).size;
    const min = (f.minMB ? f.minMB * 1024 * 1024 : f.minKB * 1024);
    const max = (f.maxMB ? f.maxMB * 1024 * 1024 : f.maxKB * 1024);
    if (sz >= min && sz <= max) {
      console.log(`skip ${f.out} (${(sz / 1024 / 1024).toFixed(1)} MB, already present)`);
      return;
    }
    console.warn(`size mismatch (${sz} bytes), re-downloading ${f.out}`);
    unlinkSync(dest);
  }
  let lastErr;
  for (const src of SOURCES) {
    const url = src(f.path);
    console.log(`downloading ${url}`);
    try {
      try {
        const res = await fetch(url, { redirect: 'follow' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        writeFileSync(dest, buf);
      } catch (fetchErr) {
        console.warn(`fetch failed (${fetchErr.message}), falling back to curl`);
        if (existsSync(dest)) unlinkSync(dest);
        fetchViaCurl(url, dest);
      }
      const sz = statSync(dest).size;
      const min = (f.minMB ? f.minMB * 1024 * 1024 : f.minKB * 1024);
      const max = (f.maxMB ? f.maxMB * 1024 * 1024 : f.maxKB * 1024);
      if (sz < min || sz > max) throw new Error(`size ${sz} out of range`);
      console.log(`saved ${f.out} (${(sz / 1024 / 1024).toFixed(1)} MB)`);
      return;
    } catch (e) {
      if (existsSync(dest)) unlinkSync(dest);
      console.warn(`source failed: ${e.message}`);
      lastErr = e;
    }
  }
  throw lastErr;
}

for (const f of FILES) {
  await downloadOne(f);
}
console.log('model assets ready');
