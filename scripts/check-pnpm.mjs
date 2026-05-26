#!/usr/bin/env node
import { existsSync, unlinkSync } from 'node:fs';

for (const f of ['package-lock.json', 'yarn.lock']) {
  if (existsSync(f)) {
    try { unlinkSync(f); } catch {}
  }
}
