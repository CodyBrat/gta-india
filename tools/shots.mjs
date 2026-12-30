// Dev helper: node tools/shots.mjs <outDir> <time> "<name>:x,y,z,tx,ty,tz" ...   renders fixed views on the real GPU
import { chromium } from 'playwright';
const [out, time, ...views] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }), errs = new Set();
p.on('pageerror', (e) => errs.add('PAGE ' + e.message.slice(0, 600))); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.add(m.type() + ' ' + m.text().slice(0, 1500)); });
const t0 = Date.now(); await p.goto(`http://127.0.0.1:5200/?debug&q=high&t=${time}`);
try { await p.waitForFunction(() => window.sobo, null, { timeout: 45000 }); console.log('ready', Date.now() - t0, 'ms'); } catch { console.log('NOT READY', await p.textContent('#start')); }
for (const v of views) { const [n, c] = v.split(':'), a = c.split(',').map(Number);
  const r = await p.evaluate(async (a) => { const s = window.sobo; if (!s) return; document.querySelector('#menu').style.display = 'none'; s.gfx.lockScale = true; s.S.view = a; await new Promise((r) => setTimeout(r, 1300)); const i = s.gfx.renderer.info.render; return { calls: i.calls, tris: i.triangles, fps: Math.round(s.gfx.fps) }; }, a);
  await p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 82 }); console.log(n, JSON.stringify(r)); }
console.log([...errs].join('\n---\n') || 'no errors'); await b.close();
