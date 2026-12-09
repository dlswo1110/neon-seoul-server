// 공용 서버 연결: claude 채널 대신 같은 서버의 /ws 웹소켓을 쓴다. (게임 코드가 쓰는 room 모양 그대로)
window.__wsRoomMake = (url) => new Promise((resolve) => {
  let ws = null, me = null, open = false, counts = [], cur = null, resolved = false;
  const lobbyPeerFns = [], connFns = new Set();
  const send = (o) => { if (open) { try { ws.send(JSON.stringify(o)); } catch (e) {} } };
  const lobbyPeers = () => {
    const out = [];
    counts.forEach((n, ch) => { for (let i = 0; i < n; i++) out.push({ peer: 'c' + ch + '_' + i, presence: { ch } }); });
    return out;
  };
  const fireLobby = () => { const peers = lobbyPeers(); for (const f of lobbyPeerFns) f({ peers, joined: [], left: [], updated: [] }); };
  function makeRoom(ch) {
    const peers = new Map(), handlers = {}, peerFns = [], rConnFns = new Set();
    let myPres = {}, left = false, joinWait = null;
    const asPeer = (id, presence) => ({ peer: id, by: null, isMe: id === me, sameTab: id === me, kind: 'viewer', guest: false, presence: Object.freeze({ ...(presence || {}) }), updatedAt: Date.now() });
    const fire = (joined, leftL, updated) => { const all = [...peers.values()]; for (const f of peerFns) f({ peers: all, joined, left: leftL, updated }); };
    const room = {
      name: 'ch-' + ch,
      _ch: ch,
      _joinWait: new Promise(r => { joinWait = r; }),
      _msg(m) {
        if (left) return;
        if (m.k === 'joined') {
          const gone = [...peers.values()]; peers.clear();
          if (gone.length) fire([], gone, []);
          const j = m.peers.map(p => { const q = asPeer(p.peer, p.peer === me ? myPres : p.presence); peers.set(p.peer, q); return q; });
          fire(j, [], []);
          if (Object.keys(myPres).length) send({ k: 'p', p: myPres });
          joinWait && joinWait(true); joinWait = null;
        } else if (m.k === 'full') { joinWait && joinWait(false); joinWait = null; }
        else if (m.k === 'pj') { const q = asPeer(m.peer, m.presence); peers.set(m.peer, q); fire([q], [], []); }
        else if (m.k === 'pl') { const q = peers.get(m.peer); if (q) { peers.delete(m.peer); fire([], [q], []); } }
        else if (m.k === 'pu') { if (m.peer === me) return; const q = asPeer(m.peer, m.presence); const had = peers.has(m.peer); peers.set(m.peer, q); fire(had ? [] : [q], [], had ? [q] : []); }
        else if (m.k === 'e') { const fs = handlers[m.topic]; if (fs) for (const f of fs) f({ topic: m.topic, data: m.data, ...asPeer(m.peer) }); }
      },
      _conn(v) { for (const f of rConnFns) f(v); },
      emit: async (topic, data) => { if (!left) send({ k: 'e', topic, data }); },
      on(topic, fn) { (handlers[topic] = handlers[topic] || []).push(fn); return () => { handlers[topic] = handlers[topic].filter(f => f !== fn); }; },
      presence: async (patch) => {
        if (left) return;
        for (const [k, v] of Object.entries(patch)) { if (v === null) delete myPres[k]; else myPres[k] = v; }
        send({ k: 'p', p: patch });
      },
      peers: () => [...peers.values()],
      onPeers(fn) { peerFns.push(fn); setTimeout(() => { const all = [...peers.values()]; if (all.length) fn({ peers: all, joined: all, left: [], updated: [] }); }, 0); return () => {}; },
      connected: () => open,
      onConnection(fn) { rConnFns.add(fn); setTimeout(() => fn(open), 0); return () => rConnFns.delete(fn); },
      leave: async () => { if (left) return; left = true; send({ k: 'leave' }); if (cur === room) cur = null; },
    };
    return room;
  }
  const lobby = {
    presence: async () => {},
    onPeers(fn) { lobbyPeerFns.push(fn); setTimeout(fireLobby, 0); return () => {}; },
    peers: lobbyPeers,
    connected: () => open,
    onConnection(fn) { connFns.add(fn); setTimeout(() => fn(open), 0); return () => connFns.delete(fn); },
    on: () => () => {},
    emit: async () => {},
    async join(name) {
      const ch = +String(name).replace('ch-', '');
      if (cur) await cur.leave();
      const r = makeRoom(ch); cur = r;
      send({ k: 'join', ch });
      const ok = await Promise.race([r._joinWait, new Promise(res => setTimeout(() => res(open ? false : 'later'), 8000))]);
      if (ok === false) { cur = null; throw { code: 'limit_reached' }; }
      return r;
    },
  };
  function connect() {
    try { ws = new WebSocket(url); } catch (e) { if (!resolved) { resolved = true; resolve(null); } return; }
    ws.onopen = () => { open = true; };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.k === 'hello') {
        me = m.you; counts = m.counts || []; fireLobby();
        for (const f of connFns) f(true);
        if (cur) { send({ k: 'join', ch: cur._ch }); cur._conn(true); }   // 다시 연결되면 같은 채널로
        if (!resolved) { resolved = true; resolve(lobby); }
        return;
      }
      if (m.k === 'counts') { counts = m.counts || []; fireLobby(); return; }
      if (cur) cur._msg(m);
    };
    ws.onclose = () => {
      const was = open; open = false;
      if (was) { for (const f of connFns) f(false); if (cur) cur._conn(false); }
      if (!resolved) { resolved = true; resolve(null); return; }
      setTimeout(connect, 2000);
    };
  }
  connect();
});

if (typeof location !== 'undefined' && /onrender\.com$|^localhost|^127\./.test(location.hostname)) window.__wsRoom = () => window.__wsRoomMake((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
