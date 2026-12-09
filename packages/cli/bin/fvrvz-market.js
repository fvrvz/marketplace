#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
const version = pkgJson.version || '1.0.0';

const isWin = process.platform === 'win32';
const binName = isWin ? 'fvrvz-market.exe' : 'fvrvz-market';
const localDevBin = path.join(pkgRoot, 'target', 'release', binName);

function resolveTargetTriple() {
  const key = `${process.platform}-${process.arch}`;
  const map = {
    'darwin-arm64': 'aarch64-apple-darwin',
    'darwin-x64': 'x86_64-apple-darwin',
    'linux-x64': 'x86_64-unknown-linux-gnu',
    'win32-x64': 'x86_64-pc-windows-msvc',
  };
  return map[key] || null;
}

async function downloadPrebuilt(target, cacheDir, destBin) {
  const ext = isWin ? 'zip' : 'tar.gz';
  const asset = `fvrvz-market-${target}.${ext}`;
  const url = `https://github.com/fvrvz/marketplace/releases/download/cli-v${version}/${asset}`;

  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, asset);
  const bytes = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(archivePath, bytes);

  if (isWin) {
    const extract = spawnSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -Path '${archivePath}' -DestinationPath '${cacheDir}' -Force`],
      { stdio: 'inherit' },
    );
    if (extract.status !== 0) throw new Error('Failed to extract Windows archive');
  } else {
    const extract = spawnSync('tar', ['-xzf', archivePath, '-C', cacheDir], { stdio: 'inherit' });
    if (extract.status !== 0) throw new Error('Failed to extract tar.gz archive');
    fs.chmodSync(destBin, 0o755);
  }

  fs.rmSync(archivePath, { force: true });
}

async function resolveBinary() {
  if (fs.existsSync(localDevBin)) {
    return localDevBin;
  }

  const target = resolveTargetTriple();
  if (target) {
    const cacheDir = path.join(os.homedir(), '.fvrvz-market', 'bin', `v${version}`);
    const cachedBin = path.join(cacheDir, binName);
    if (fs.existsSync(cachedBin)) {
      return cachedBin;
    }

    try {
      await downloadPrebuilt(target, cacheDir, cachedBin);
      if (fs.existsSync(cachedBin)) {
        return cachedBin;
      }
    } catch {
      // Fall back to local Cargo build if available
    }
  }

  const build = spawnSync('cargo', ['build', '--release'], {
    cwd: pkgRoot,
    stdio: 'inherit',
  });
  if (build.status === 0 && fs.existsSync(localDevBin)) {
    return localDevBin;
  }

  console.error(
    `Unable to locate or download fvrvz-market v${version} for ${process.platform}-${process.arch}.`,
  );
  process.exit(1);
}

const binPath = await resolveBinary();
const run = spawnSync(binPath, process.argv.slice(2), { stdio: 'inherit' });
process.exit(run.status ?? 0);
