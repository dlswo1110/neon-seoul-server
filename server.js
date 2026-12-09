// 네온 서울 공용 서버 — 설치할 것 없음 (Node 18 이상)
// 실행: node server.js   →  http://localhost:8080
// index.html(게임)을 내려주고, /ws 웹소켓으로 같은 채널 사람끼리 위치·채팅·총격을 전달한다.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.PORT || 8080;
const CHANNELS = 6;
const MAX_PER_CH = 24;
const TOPICS = new Set(['chat', 'shot', 'boom', 'hit', 'jack']);
const PAGE = path.join(__dirname, 'index.html');

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/' || url === '/index.html') {
    fs.readFile(PAGE, (err, buf) => {
      if (err) { res.writeHead(500); res.end('index.html not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
    return;
  }
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  res.writeHead(404); res.end('not found');
});

// ---- 아주 작은 웹소켓 구현 (텍스트 프레임만)
const clients = new Map();   // id -> client
let nextId = 1;
function wsSend(c, obj) {
  if (c.closed) return;
  const data = Buffer.from(JSON.stringify(obj));
  const n = data.length;
  let head;
  if (n < 126) head = Buffer.from([0x81, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  try { c.sock.write(Buffer.concat([head, data])); } catch (e) {}
}
function wsControl(c, op, payload = Buffer.alloc(0)) {
  try { c.sock.write(Buffer.concat([Buffer.from([0x80 | op, payload.length]), payload])); } catch (e) {}
}
server.on('upgrade', (req, sock) => {
  if (req.url.split('?')[0] !== '/ws' || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { sock.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { id: 'p' + (nextId++).toString(36) + crypto.randomBytes(3).toString('hex'), sock, buf: Buffer.alloc(0), frag: [], ch: 0, pres: {}, closed: false, tokens: 80, last: Date.now() };
  clients.set(c.id, c);
  wsSend(c, { k: 'hello', you: c.id, counts: counts() });
  sock.on('data', (chunk) => { c.buf = Buffer.concat([c.buf, chunk]); if (c.buf.length > 70000) return drop(c); parseFrames(c); });
  sock.on('close', () => drop(c));
  sock.on('error', () => drop(c));
});
function parseFrames(c) {
  while (c.buf.length >= 2) {
    const b0 = c.buf[0], b1 = c.buf[1], op = b0 & 0x0f, fin = !!(b0 & 0x80), masked = !!(b1 & 0x80);
    let len = b1 & 0x7f, off = 2;
    if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (c.buf.length < 10) return; const big = c.buf.readBigUInt64BE(2); if (big > 65536n) return drop(c); len = Number(big); off = 10; }
    if (!masked) return drop(c);   // 브라우저는 항상 마스크를 씌운다
    if (c.buf.length < off + 4 + len) return;
    const mask = c.buf.subarray(off, off + 4), data = Buffer.from(c.buf.subarray(off + 4, off + 4 + len));
    for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
    c.buf = c.buf.subarray(off + 4 + len);
    if (op === 0x8) { wsControl(c, 0x8); return drop(c); }
    if (op === 0x9) { wsControl(c, 0xA, data.subarray(0, 125)); continue; }
    if (op === 0xA) continue;
    if (op === 0x1 || op === 0x0) {
      c.frag.push(data);
      if (!fin) { if (c.frag.reduce((a, b) => a + b.length, 0) > 8192) return drop(c); continue; }
      const text = Buffer.concat(c.frag).toString('utf8'); c.frag = [];
      onMessage(c, text);
    }
  }
}
function drop(c) {
  if (c.closed) return;
  c.closed = true; clients.delete(c.id);
  try { c.sock.destroy(); } catch (e) {}
  if (c.ch) { broadcast(c.ch, { k: 'pl', peer: c.id }); c.ch = 0; }
  sendCounts();
}
// ---- 채널
function counts() { const a = new Array(CHANNELS + 1).fill(0); for (const c of clients.values()) if (c.ch) a[c.ch]++; return a; }
let countsKey = '';
function sendCounts() {
  const a = counts(), key = a.join(','); if (key === countsKey) return; countsKey = key;
  for (const c of clients.values()) wsSend(c, { k: 'counts', counts: a });
}
function broadcast(ch, obj, except) { for (const c of clients.values()) if (c.ch === ch && c !== except) wsSend(c, obj); }
function onMessage(c, text) {
  // 초당 약 40개까지 (순간 80개)
  const now = Date.now(); c.tokens = Math.min(80, c.tokens + (now - c.last) * 0.04); c.last = now;
  if (c.tokens < 1) return; c.tokens -= 1;
  if (text.length > 4096) return;
  let m; try { m = JSON.parse(text); } catch (e) { return; }
  if (!m || typeof m !== 'object') return;
  if (m.k === 'join') {
    const ch = m.ch | 0; if (ch < 1 || ch > CHANNELS) return;
    let n = 0; for (const o of clients.values()) if (o.ch === ch) n++;
    if (n >= MAX_PER_CH) { wsSend(c, { k: 'full', ch }); return; }
    if (c.ch) broadcast(c.ch, { k: 'pl', peer: c.id }, c);
    c.ch = ch; c.pres = {};
    const list = []; for (const o of clients.values()) if (o.ch === ch) list.push({ peer: o.id, presence: o.pres });
    wsSend(c, { k: 'joined', ch, peers: list });
    broadcast(ch, { k: 'pj', peer: c.id, presence: {} }, c);
    sendCounts();
  } else if (m.k === 'leave') {
    if (c.ch) { broadcast(c.ch, { k: 'pl', peer: c.id }, c); c.ch = 0; sendCounts(); }
  } else if (m.k === 'p') {
    if (!c.ch || !m.p || typeof m.p !== 'object' || Array.isArray(m.p)) return;
    for (const [key, v] of Object.entries(m.p)) {
      if (!/^[a-z][a-z0-9_]{0,15}$/i.test(key)) continue;
      if (v === null) delete c.pres[key]; else c.pres[key] = v;
    }
    if (JSON.stringify(c.pres).length > 2048) c.pres = {};
    broadcast(c.ch, { k: 'pu', peer: c.id, presence: c.pres });
  } else if (m.k === 'e') {
    if (!c.ch || !TOPICS.has(m.topic)) return;
    broadcast(c.ch, { k: 'e', peer: c.id, topic: m.topic, data: m.data });
  }
}
// 오래 조용한 연결 정리
setInterval(() => { for (const c of clients.values()) wsControl(c, 0x9); }, 25000);

server.listen(PORT, () => console.log(`NEON SEOUL 서버가 켜졌다 → http://localhost:${PORT}`));
