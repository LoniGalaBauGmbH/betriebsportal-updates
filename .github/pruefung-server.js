// Prüfung auf einem Linux-Server, bevor eine Version veröffentlicht wird.   Aufruf: node .github/pruefung-server.js
//
//  1. Update-Weg der Kunden-Server: Der zuletzt veröffentlichte Server-Starter holt sich das neue Portal-Paket
//     vom (lokalen) Update-Server, prüft es und startet es.
//  2. Neuer Starter (falls diese Version einen mitbringt): Signatur und Prüfsumme stimmen, er startet auf einem leeren Server.
// Rückgabewert 1, wenn etwas nicht klappt.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), zlib = require('zlib'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const PUBKEY = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAyws5xZoB3KzaP/iGvCj6eyJoX0BTrYeUknfkEitCP2I=\n-----END PUBLIC KEY-----\n';
const CH = path.resolve('channel'), W = fs.mkdtempSync(path.join(os.tmpdir(), 'pruefung-server-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const verify = (text, sig) => { try { return crypto.verify(null, Buffer.from(text), PUBKEY, Buffer.from(String(sig), 'base64')); } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const note = (ok, text) => { console.log(`${ok ? '[OK]    ' : '[FEHLER]'} ${text}`); if (!ok) failed = true; return ok; };

const m = JSON.parse(fs.readFileSync(path.join(CH, 'update.json'), 'utf8'));
const pkg = fs.readFileSync(path.join(CH, m.file));
const pub = Object.entries(JSON.parse(zlib.gunzipSync(pkg)).files).filter(([n]) => /^public\/[\w-][\w.-]*$/.test(n));

/** Starter samt Oberfläche in einen Programmordner legen – wie install.sh es auf dem Server tut. */
function installStarter(dir, starter) {
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  for (const [n, b64] of pub) fs.writeFileSync(path.join(dir, n), Buffer.from(b64, 'base64'));
  fs.writeFileSync(path.join(dir, 'portal.js'), starter);
}
/** Starter wie der Server-Dienst starten und warten, bis das Portal die erwartete Version meldet. */
async function runStarter(dir, port, expect, seconds) {
  const data = path.join(dir, 'daten'); fs.mkdirSync(data, { recursive: true });
  let out = '';
  const c = spawn(process.execPath, ['--no-warnings', path.join(dir, 'portal.js')], {
    env: { ...process.env, DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', PORTAL_SERVER: '1', NO_BROWSER: '1', PORTAL_NO_BACKUP: '1', PORTAL_UPDATE_URL: 'http://127.0.0.1:8766', PORTAL_HEALTHY_SECONDS: '5' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  let got = null;
  for (let i = 0; i < seconds; i++) {
    try { got = (await (await fetch(`http://127.0.0.1:${port}/api/setup`, { signal: AbortSignal.timeout(2000) })).json()).version; } catch { /* startet noch */ }
    if (got === expect) break;
    await sleep(1000);
  }
  return { got, out, data, stop: async () => { c.kill(); await sleep(1500); } };
}

(async () => {
  const srv = http.createServer((req, res) => {
    const f = path.join(CH, path.basename(new URL(req.url, 'http://x').pathname));
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(8766, '127.0.0.1', r));
  try {
    note(sha(pkg) === m.sha256 && verify(`${m.version}\n${m.sha256}`, m.sig), `Portal-Paket ${m.version}: Signatur und Prüfsumme stimmen`);

    // 1. Bisheriger Starter holt das neue Paket
    const old = path.join(W, 'alt'); fs.mkdirSync(old);
    let starter = null, sj = null;
    try {
      execFileSync('gh', ['release', 'download', '--repo', process.env.GITHUB_REPOSITORY, '--dir', old, '--pattern', 'starter.js', '--pattern', 'starter.json'], { stdio: 'ignore' });
      starter = fs.readFileSync(path.join(old, 'starter.js')); sj = JSON.parse(fs.readFileSync(path.join(old, 'starter.json'), 'utf8'));
    } catch { /* ältere Veröffentlichungen enthalten keinen Starter */ }
    if (!starter && fs.existsSync('server/starter.js')) { starter = fs.readFileSync('server/starter.js'); sj = JSON.parse(fs.readFileSync('server/starter.json', 'utf8')); }
    if (!starter) console.log('Noch kein veröffentlichter Server-Starter – Schritt 1 entfällt.');
    else if (note(sha(starter) === sj.sha256 && verify(`starter\n${sj.version}\n${sj.sha256}`, sj.sig), `Bisheriger Server-Starter ${sj.version} ist echt`)) {
      installStarter(old, starter);
      const r = await runStarter(old, 3101, m.version, 120);
      if (!note(r.got === m.version, `Server mit Starter ${sj.version} holt das Update und läuft mit Portal ${m.version} (gemeldet: ${r.got})`)) console.log(r.out.slice(-3000));
      else {
        await sleep(3000);
        note(fs.existsSync(path.join(r.data, 'app', m.version, 'started')), 'Neue Version hat sich beim Überwacher als gestartet gemeldet');
      }
      await r.stop();
    }

    // 2. Neuer Starter dieser Version
    const nj = path.join(CH, 'server', 'starter.json');
    if (!fs.existsSync(nj)) console.log('Diese Version bringt keinen neuen Server-Starter mit – Schritt 2 entfällt.');
    else {
      const s = JSON.parse(fs.readFileSync(nj, 'utf8')), code = fs.readFileSync(path.join(CH, 'server', 'starter.js'));
      note(s.version === m.version, `Neuer Starter gehört zu Version ${m.version} (${s.version})`);
      if (note(sha(code) === s.sha256 && verify(`starter\n${s.version}\n${s.sha256}`, s.sig), 'Neuer Server-Starter: Signatur und Prüfsumme stimmen')) {
        const dir = path.join(W, 'neu'); installStarter(dir, code);
        const r = await runStarter(dir, 3102, m.version, 60);
        if (!note(r.got === m.version, `Neuer Starter startet auf einem leeren Server, Portal ${m.version} antwortet (gemeldet: ${r.got})`)) console.log(r.out.slice(-3000));
        await r.stop();
      }
    }
  } catch (e) { note(false, `Prüfung abgebrochen: ${e.message}`); }
  finally { srv.close(); fs.rmSync(W, { recursive: true, force: true }); }
  console.log(failed ? '\nPRÜFUNG NICHT BESTANDEN' : '\nPRÜFUNG BESTANDEN');
  process.exit(failed ? 1 : 0);
})();
