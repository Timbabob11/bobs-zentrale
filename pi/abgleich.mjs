// Abgleich Handy ↔ PC für „Bob's Assistent“. Läuft im Dashboard-Dienst und hält eine ausgehende Verbindung zu ntfy.sh
// (Pi bleibt von außen unerreichbar). Alles über ntfy ist mit dem Pi-Paket-Schlüssel verschlüsselt (AES-256-GCM).
// Eintrag = Schlüssel → [Zeitpunkt, Wert], Wert null = gelöscht, der neuere gewinnt (gleiche Regeln wie in index.html).
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const TAG = 864e5, ERLAUBT = /^(fr|dm|be|rd|rx|km|mu|no|bz|er):.{1,200}$|^(vip|ertext)$/s;
const lies = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const neuer = (a, b) => !b || a[0] > b[0] || (a[0] === b[0] && JSON.stringify(a[1]) > JSON.stringify(b[1]));
const alt = (k, e) => (/^(dm|be):/.test(k) && e[0] < Date.now() - 20 * TAG)
  || (k.startsWith('mu:') && k.slice(3, 13) < new Date(Date.now() - 7 * TAG).toISOString().slice(0, 10))
  || (k.startsWith('no:') && e[1] === null && e[0] < Date.now() - 90 * TAG);
// Werte müssen zur Art des Eintrags passen (null = gelöscht)
const form = (k, w) => w === null || (k.startsWith('km:') ? Number.isFinite(w) : k.startsWith('fr:') ? typeof w === 'object' && typeof w.titel === 'string' && /^\d{4}-\d\d-\d\d$/.test(w.datum) && (w.betrag === undefined || Number.isFinite(w.betrag))
  : /^(no|bz|rx):/.test(k) ? typeof w === 'object' && !Array.isArray(w) : k === 'vip' ? Array.isArray(w) : k === 'ertext' ? typeof w === 'string' : true);
const gueltig = (k, e) => ERLAUBT.test(k) && Array.isArray(e) && e.length === 2 && Number.isFinite(e[0])
  && e[0] < Date.now() + 36e5 && JSON.stringify(e[1]).length < 2000 && !alt(k, e) && form(k, e[1]);

export function abgleich({ daten, schalenSync, paketBauen, ntfy = 'https://ntfy.sh', log = console.log }) {
  const F = daten + 'abgleich.json', key = Buffer.from(lies(daten + 'paket.json').key, 'base64');
  const s = lies(F) || { box: 'bz-' + crypto.randomBytes(16).toString('hex'), map: {}, v: 0, seit: 0 };
  const sichern = () => { fs.writeFileSync(F + '.tmp', JSON.stringify(s), { mode: 0o600 }); fs.renameSync(F + '.tmp', F); };
  if (!fs.existsSync(F)) sichern();

  const enc = o => {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    return 'Y1.' + Buffer.concat([iv, c.update(zlib.gzipSync(JSON.stringify(o))), c.final(), c.getAuthTag()]).toString('base64');
  };
  const dec = t => {
    const r = Buffer.from(t, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key, r.subarray(0, 12));
    d.setAuthTag(r.subarray(-16));
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(r.subarray(12, -16)), d.final()]), { maxOutputLength: 1e6 }));
  };

  // Meldungen ans Handy: der Reihe nach, bei Netzfehler erneut
  const raus = []; let sendet = false;
  async function senden(o) {
    if (o) raus.push(enc(o));
    if (sendet) return; sendet = true;
    while (raus.length) {
      try {
        const r = await fetch(`${ntfy}/${s.box}`, { method: 'POST', body: raus[0], signal: AbortSignal.timeout(15e3) });
        if (!r.ok) throw new Error('ntfy ' + r.status);
        raus.shift();
      } catch (e) { if (raus.length > 100) raus.splice(0, raus.length - 100); log('Abgleich senden: ' + e.message); setTimeout(() => senden(), 60e3).unref(); break; }
    }
    sendet = false;
  }
  function inTeilen(d) { // ntfy erlaubt 4096 Zeichen je Meldung
    let teil = {}, n = 0;
    for (const [k, e] of Object.entries(d)) {
      const l = JSON.stringify([k, e]).length;
      if (n && n + l > 4000) { senden({ d: teil, pi: 1 }); teil = {}; n = 0; }
      teil[k] = e; n += l;
    }
    if (n) senden({ d: teil, pi: 1 });
  }

  function anwenden(d) { // gibt die wirklich neuen Einträge zurück
    const neu = {};
    for (const [k, e] of Object.entries(d || {}).slice(0, 2000)) if (gueltig(k, e) && neuer(e, s.map[k])) neu[k] = s.map[k] = e;
    if (Object.keys(neu).length) {
      for (const k of Object.keys(s.map)) if (alt(k, s.map[k])) delete s.map[k];
      s.v = Math.max(Date.now(), s.v + 1); sichern();
    }
    return neu;
  }

  // Schalen und Barzahlungen: Änderungen (egal woher) sofort ans Handy melden
  const zeit = f => { try { return fs.statSync(daten + f).mtimeMs; } catch { return 0; } };
  const eintraege = () => { const j = lies(daten + 'schalen.json'); return j && { stand: j.stand || 0, ack: (j.ack || []).slice(-30), e: Object.fromEntries((j.liste || []).map(x => [x.id, x])) }; };
  let alteSchalen = eintraege(), tS = zeit('schalen.json');
  function schalenPruefen() {
    const t = zeit('schalen.json'); if (t === tS) return; tS = t;
    const j = eintraege(); if (!j || (alteSchalen && j.stand === alteSchalen.stand)) return;
    const v = alteSchalen?.e || {}, e = {};
    for (const id of new Set([...Object.keys(v), ...Object.keys(j.e)])) if (JSON.stringify(v[id]) !== JSON.stringify(j.e[id])) e[id] = j.e[id] || null;
    alteSchalen = j;
    const l = Object.entries(e); do senden({ s: { stand: j.stand, ack: j.ack, e: Object.fromEntries(l.splice(0, 8)) }, pi: 1 }); while (l.length);
  }
  // Kasse: nach einer Buchung Paket sofort neu bauen (Excel + bar.json), dann dem Handy Bescheid geben
  const kasse = () => { const j = lies(daten + 'bar.json') || {}; return [(j.ack || []).at(-1), (j.ack || []).length, (j.err || []).at(-1)?.i, (j.err || []).length].join('/'); };
  let alteKasse = kasse(), baut = false;
  async function kasseNeu() {
    if (baut) return; baut = true;
    try { await paketBauen(); alteKasse = kasse(); await senden({ p: Date.now(), pi: 1 }); } finally { baut = false; }
  }
  const waechter = setInterval(() => { schalenPruefen(); if (!baut && kasse() !== alteKasse) { alteKasse = kasse(); holen(kasseNeu); } }, 1000); waechter.unref();

  // Ausgehende Dauerverbindung: hört das Abgleich-Postfach und das Schalen/Bar-Postfach ab
  let stream, stopp = false, holt = Promise.resolve();
  const holen = fn => { if (fn) holt = holt.then(fn).catch(e => log('Abgleich holen: ' + e.message)); };
  function nachricht(m, live) {
    const t = String(m.message);
    if (m.topic === s.box) {
      if (t.startsWith('Y1.')) {
        let o; try { o = dec(t.slice(3)); } catch { return; }
        if (o.d && !o.pi) { anwenden(o.d); const ok = Object.keys(o.d).filter(k => s.map[k]).map(k => [k, s.map[k][0]]); if (live && ok.length) senden({ ok, pi: 1 }); }
      }
    } else if (t.startsWith('S1.')) holen(schalenSync); else if (t.startsWith('B1.')) holen(kasseNeu);
    if (m.time > s.seit) { s.seit = m.time; }
  }
  async function hoeren() {
    let pause = 2e3;
    while (!stopp) {
      try {
        const inbox = lies(daten + 'schalen.json')?.inbox, start = Date.now() / 1000 - 5;
        stream = new AbortController(); let wach = setTimeout(() => stream.abort(), 120e3); // ntfy meldet sich alle 45 s
        const r = await fetch(`${ntfy}/${[s.box, inbox].filter(Boolean).join(',')}/json?since=${s.seit || '12h'}`, { signal: stream.signal });
        if (!r.ok) throw new Error('ntfy ' + r.status);
        let rest = ''; const td = new TextDecoder();
        for await (const b of r.body) {
          clearTimeout(wach); wach = setTimeout(() => stream.abort(), 120e3); pause = 2e3;
          rest += td.decode(b, { stream: true }); let i;
          while ((i = rest.indexOf('\n')) >= 0) {
            const z = rest.slice(0, i); rest = rest.slice(i + 1);
            let m; try { m = JSON.parse(z); } catch { continue; }
            if (m.event === 'message') nachricht(m, m.time >= start);
          }
        }
        clearTimeout(wach);
      } catch (e) { if (!stopp) log('Abgleich hören: ' + e.message); }
      if (!stopp) { await new Promise(r => setTimeout(r, pause)); pause = Math.min(pause * 2, 300e3); }
    }
  }
  hoeren();
  const uhr = setInterval(() => { if (lies(F)?.seit !== s.seit) sichern(); }, 300e3); uhr.unref();

  return {
    // GET /api/abgleich?v=…  → ganzer Stand nur, wenn er sich geändert hat
    stand: v => ({ v: s.v, sv: lies(daten + 'schalen.json')?.stand || 0, bv: kasse(), ...(Number(v) === s.v && s.v ? {} : { map: s.map }) }),
    // POST /api/abgleich {d:{…}} vom PC
    aendern(d) { inTeilen(anwenden(d)); return this.stand(); },
    stopp() { stopp = true; stream?.abort(); clearInterval(uhr); clearInterval(waechter); },
  };
}
