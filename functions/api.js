// 元素仙途 · Pages Functions —— 多人互动 API
// 路由 /api?action=rank|board|boss|all
// 存储：KV namespace LEADERBOARD
const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data, status = 200){
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

async function getJson(env, key, fallback){
  const v = await env.LEADERBOARD.get(key);
  if (!v) return fallback;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}
async function putJson(env, key, val){
  await env.LEADERBOARD.put(key, JSON.stringify(val));
}
function cleanName(s){
  return String(s || "无名道友").replace(/[<>\n\r]/g, "").trim().slice(0, 12) || "无名道友";
}

export async function onRequest(context){
  const { request, env } = context;
  if (request.method === "OPTIONS"){
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }
  const url = new URL(request.url);
  const action = url.searchParams.get("action");
  const ip = request.headers.get("CF-Connecting-IP") || "anon";

  if (!env.LEADERBOARD) return json({ ok: false, error: "KV not bound" }, 500);

  try {
    // 一次性拉取全部（前端 30s 轮询）
    if (request.method === "GET" && action === "all"){
      const [rank, board, boss] = await Promise.all([
        getJson(env, "rank", []),
        getJson(env, "board", []),
        getJson(env, "boss", null)
      ]);
      return json({ ok: true, rank, board: board.slice(-50), boss });
    }

    // 云存档：按 UID 读取（跨设备同步）
    if (request.method === "GET" && action === "load"){
      const uid = String(url.searchParams.get("uid") || "").slice(0, 40);
      if (!uid) return json({ ok: false, error: "no uid" }, 400);
      const save = await getJson(env, "save:" + uid, null);
      return json({ ok: true, save, rev: (save && save.cloudRev) || 0 });
    }

    // 云存档：按 UID 保存（带修订号冲突检测）
    if (request.method === "POST" && action === "save"){
      const b = await request.json().catch(() => ({}));
      const uid = String(b.uid || "").slice(0, 40);
      if (!uid || !b.data) return json({ ok: false, error: "bad request" }, 400);
      const cur = await getJson(env, "save:" + uid, null);
      const curRev = (cur && cur.cloudRev) || 0;
      const data = b.data;
      const baseRev = b.baseRev;
      // 另一台设备已有更新进度且客户端基于旧版本：返回冲突让客户端拉最新
      if (cur && baseRev != null && curRev !== baseRev && (cur.updatedAt || 0) > (data.updatedAt || 0)){
        return json({ ok: false, conflict: true, rev: curRev, remote: cur });
      }
      const newRev = curRev + 1;
      data.uid = uid;            // 强制以请求的 uid 为准，防止覆盖他人档案
      data.cloudRev = newRev;
      data.updatedAt = Date.now();
      await putJson(env, "save:" + uid, data);
      return json({ ok: true, rev: newRev });
    }

    // 天骄榜：提交（uid 幂等）
    if (request.method === "POST" && action === "rank"){
      const b = await request.json().catch(() => ({}));
      const uid = String(b.uid || "").slice(0, 32);
      if (!uid) return json({ ok: false, error: "no uid" }, 400);
      const entry = {
        uid,
        name: cleanName(b.name),
        realm: Math.max(0, Math.min(5, b.realm | 0)),
        pow: Math.max(0, Math.min(1e9, b.pow | 0)),
        codex: Math.max(0, Math.min(999, b.codex | 0)),
        ts: Date.now()
      };
      const rank = await getJson(env, "rank", []);
      const idx = rank.findIndex(r => r.uid === uid);
      if (idx >= 0) rank[idx] = entry; else rank.push(entry);
      rank.sort((a, b) => b.pow - a.pow);
      await putJson(env, "rank", rank.slice(0, 50));
      const myPos = rank.findIndex(r => r.uid === uid) + 1;
      return json({ ok: true, pos: myPos });
    }

    // 传音阁：留言（IP 60s 限频）
    if (request.method === "POST" && action === "board"){
      const b = await request.json().catch(() => ({}));
      const last = await env.LEADERBOARD.get("rate:" + ip);
      if (last) return json({ ok: false, error: "传音太急，稍候再发（60s）" }, 429);
      const msg = String(b.msg || "").trim().slice(0, 80);
      if (!msg) return json({ ok: false, error: "empty" }, 400);
      await env.LEADERBOARD.put("rate:" + ip, "1", { expirationTtl: 60 });
      const board = await getJson(env, "board", []);
      board.push({ name: cleanName(b.name), msg, ts: Date.now() });
      await putJson(env, "board", board.slice(-50));
      return json({ ok: true });
    }

    // 万兽潮：世界 Boss（IP 5s 限频，防连点）
    if (request.method === "POST" && action === "boss"){
      const b = await request.json().catch(() => ({}));
      const rateRaw = await env.LEADERBOARD.get("brate:" + ip);
      if (rateRaw && Date.now() - Number(rateRaw) < 5000) return json({ ok: false, error: "cooldown" }, 429);
      await env.LEADERBOARD.put("brate:" + ip, String(Date.now()));
      let boss = await getJson(env, "boss", null);
      if (!boss || !boss.max) boss = { gen: 1, max: 100000000, hp: 100000000, killer: "", log: [], lastHits: [] };
      const dmg = Math.max(0, Math.min(5e8, b.dmg | 0));
      const name = cleanName(b.name);
      boss.hp -= dmg;
      boss.lastHits = (boss.lastHits || []).filter(h => Date.now() - h.ts < 3600e3);
      boss.lastHits.push({ name, dmg, ts: Date.now() });
      boss.lastHits = boss.lastHits.slice(-20);
      let killed = false;
      if (boss.hp <= 0){
        killed = true;
        boss.gen = (boss.gen || 1) + 1;
        boss.max = Math.round(boss.max * 1.5);
        boss.hp = boss.max;
        boss.killer = name;
        boss.log = (boss.log || []);
        boss.log.unshift({ name, gen: boss.gen - 1, ts: Date.now() });
        boss.log = boss.log.slice(0, 20);
      }
      await putJson(env, "boss", boss);
      return json({ ok: true, killed, hp: boss.hp, max: boss.max, gen: boss.gen });
    }

    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e){
    return json({ ok: false, error: "server error", detail: String((e && e.message) || e).slice(0, 120) }, 500);
  }
}
