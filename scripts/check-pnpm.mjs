#!/usr/bin/env node
import { existsSync, unlinkSync } from 'node:fs';

for (const f of ['package-lock.json', 'yarn.lock']) {
  if (existsSync(f)) {
    try { unlinkSync(f); } catch {}
  }
}

const ua = process.env.npm_config_user_agent ?? '';
if (!ua.startsWith('pnpm/')) {
  console.error('Use pnpm instead');
  process.exit(1);
}
