// Schutz fürs Dashboard (Pi und PC): nur die eigene Adresse, keine Aufrufe von fremden Webseiten, nur freigeschaltete Geräte.
// Gerät freischalten: node schutz.mjs <geraete.json> <http://adresse:port>  → Link, 10 Minuten und nur einmal gültig.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';

const JAHR = 400 * 86400, hash = t => crypto.createHash('sha256').update(t).digest('hex');
const lies = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return { codes: {}, geraete: {} }; } };
const schreib = (f, o) => { fs.writeFileSync(f + '.tmp', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); };

// kaputte Anfragen (z. B. „//“) dürfen den Dienst nicht beenden
export const adresse = req => { try { return new URL(req.url, 'http://x'); } catch { return null; } };

function fremd(req) {
  const h = String(req.headers.host || '').toLowerCase(), name = h.replace(/:\d+$/, ''), pc = os.hostname().toLowerCase();
  const eigene = ['localhost', '127.0.0.1', '[::1]', pc, pc + '.local', ...Object.values(os.networkInterfaces()).flat().map(a => a.address)];
  if (!eigene.includes(name)) return true; // fremder Name, der auf uns zeigt (DNS-Rebinding)
  const o = req.headers.origin, s = req.headers['sec-fetch-site'];
  if (o !== undefined && o !== 'http://' + h) return true;
  return (s === 'cross-site' || s === 'same-site') && !(req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate');
}
const keks = req => String(req.headers.cookie || '').match(/(?:^|;\s*)bz=([\w-]{43})(?:;|$)/)?.[1];
const setzen = (res, t) => res.setHeader('Set-Cookie', `bz=${t}; Path=/; Max-Age=${JAHR}; HttpOnly; SameSite=Strict`);
const seite = (res, code, text, kopf = '') => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">${kopf}<body style="font:18px system-ui;background:#0A0A0A;color:#FAFAFA;padding:2em">${text}`); };

// true = schon beantwortet (abgelehnt oder Freischaltung), false = weiter. frei = ohne Freischaltung erlaubt (Aufruf vom Gerät selbst)
export function schutz(req, res, url, { frei = false, datei } = {}) {
  res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('X-Content-Type-Options', 'nosniff');
  if (fremd(req)) { seite(res, 403, 'Nicht erlaubt.'); return true; }
  if (datei && req.method === 'GET' && url.pathname === '/frei') {
    const s = lies(datei), c = hash(url.searchParams.get('c') || ''), ok = s.codes[c] > Date.now();
    if (!ok) { seite(res, 403, 'Der Link ist abgelaufen oder schon benutzt.'); return true; }
    const t = crypto.randomBytes(32).toString('base64url'); delete s.codes[c];
    s.geraete[hash(t)] = { seit: new Date().toISOString(), von: req.socket.remoteAddress }; schreib(datei, s);
    setzen(res, t); seite(res, 200, 'Gerät ist freigeschaltet.', '<meta http-equiv="refresh" content="1;url=/">'); return true;
  }
  if (frei) return false;
  const t = keks(req);
  if (!t || !lies(datei).geraete[hash(t)]) { seite(res, 401, 'Dieses Gerät ist nicht freigeschaltet.'); return true; }
  if (url.pathname === '/') setzen(res, t); // bei jedem Öffnen verlängern, damit nie neu freigeschaltet werden muss
  return false;
}

if (process.argv[1]?.endsWith('schutz.mjs') && process.argv[3]) {
  const [, , datei, basis] = process.argv, s = lies(datei), c = crypto.randomBytes(24).toString('base64url');
  for (const [k, bis] of Object.entries(s.codes)) if (bis < Date.now()) delete s.codes[k];
  s.codes[hash(c)] = Date.now() + 10 * 60e3; schreib(datei, s);
  console.log(`${basis}/frei?c=${c}`);
}
