import { chromium } from 'playwright'; import path from 'node:path';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1300, height: 1770 } });
await p.goto('file://' + path.resolve(process.argv[2])); await p.screenshot({ path: process.argv[3] }); await b.close();
