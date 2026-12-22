/* 健身教練 v1 —— 所有資料只存喺呢部機（localStorage + IndexedDB 相片） */
(function () {
'use strict';
const C = window.CONFIG;
const USER = C.user || 'me';
const SFX = USER === 'me' ? '' : '_' + USER;   // 唔同人用唔同儲存位，同一部手機開兩個頁面都唔會撈亂
const KEY = 'fc_v1' + SFX;
const GYM_TYPES = ['gymA', 'gymB', 'd1', 'd2', 'd3', ...(C.rotation || [])];

// ---------- 小工具 ----------
const pad = n => String(n).padStart(2, '0');
const ds = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
// 凌晨 4 點前計返前一日（夜更、宵夜唔會入錯日）
const today = () => ds(new Date(Date.now() - ((window.CONFIG || {}).dayStartHour ?? 4) * 3600e3));
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
const diffDays = (a, b) => Math.round((pd(b) - pd(a)) / 864e5); // b - a
const weekStart = s => { const d = pd(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return ds(d); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(v); return isNaN(n) ? null : n; };
const sum = a => a.reduce((x, y) => x + y, 0);
const avg = a => a.length ? sum(a) / a.length : null;
const r1 = n => Math.round(n * 10) / 10;
const $ = sel => document.querySelector(sel);
// iPhone Safari 無視 user-scalable=no：擋雙指放大
['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const fmtDate = s => { const d = pd(s); return `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`; };
const shortDate = s => { const d = pd(s); return `${d.getMonth() + 1}/${d.getDate()}`; };

const ACT_KINDS = { walk: '行路', cycle: '踩單車', run: '跑步', hike: '行山', badminton: '羽毛球', recovery: '恢復／伸展', other: '其他' };
const INTENSITY = { light: '輕鬆', moderate: '中等（微喘仲講到嘢）', vigorous: '劇烈（講唔到成句）' };
const PAIN = { none: '冇', knee: '膝頭', back: '腰背', shoulder: '膊頭', wrist: '手腕' };

// ---------- 資料 ----------
function blank() {
  return { profile: { onboarded: false, nickname: '', heightCm: '', startDate: today(), gfMode: false, phaseOverride: 'auto' },
           days: {}, workouts: [], activities: [], body: [], achieved: {}, active: null, reviewSeen: '', noteForClaude: '', noteUpd: 0,
           weather: null, deleted: {}, lastBackup: '', roster: {}, gfRoster: {}, shiftTimes: null, meals: [], gyms: [], gymSel: null, split: null, aiLog: [] };
}
let S;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = blank(); }
// 第一次用：預設 gym（upd 0，同步落嚟嘅版本一定較新）
if (!Array.isArray(S.gyms) || !S.gyms.length) { const g0 = C.defaultGym; S.gyms = g0 ? [{ id: g0.id, name: g0.name, eq: Object.fromEntries(g0.eq.map(k => [k, true])), upd: 0 }] : []; }
// 第一次：自動加「屋企」（只有啞鈴），預設全部喺 gym，要自己揀分配先會用到
if (C.homeSeed && !S.homeSeeded) {
  const h = C.homeSeed;
  if (!(S.deleted || {})[h.id] && !(S.gyms || []).some(g => g.id === h.id)) S.gyms.push({ id: h.id, name: h.name, eq: Object.fromEntries(h.eq.map(k => [k, true])), dbKg: h.dbKg, upd: 1 });
  if (!S.split) S.split = { homeId: h.id, pct: 0, upd: 1 };
  S.homeSeeded = true;
}
if (C.homeSeed && C.homeSeed.plates) { const g = (S.gyms || []).find(x => x.id === C.homeSeed.id); if (g && !g.plates && (g.upd || 0) <= 1) g.plates = C.homeSeed.plates; }
// 全部喺屋企做嘅 AI／Claude 計劃係屋企訓練，唔計 gym 次數、唔影響 Gym A／B 輪替
S.workouts.forEach(w => { if (w.ai && GYM_TYPES.includes(w.type) && (w.exercises || []).length && w.exercises.every(e => e.place === 'home')) { w.type = 'home'; w.upd = Date.now(); } });
// 11/29：屋企換咗轉盤可調啞鈴（每隻 24kg）：刪舊片清單，建議按 1kg 計
if (C.homeSeed && !S.dbDial) { const g = (S.gyms || []).find(x => x.id === C.homeSeed.id); if (g) { if (JSON.stringify(g.plates) === '[[1.25,4],[1.5,4],[2,4]]') delete g.plates; if (g.dbKg === 10) g.dbKg = 24; g.upd = Date.now(); } S.dbDial = true; }
// 同一餐先影相後寫名（或者相反）會變咗兩條：合併做一條（3 個鐘內）
mergeMeals();
// 2026-11-29 兩張身形相誤用食物相上載（Claude 已經喺 repo 刪咗）
['mx1vp1wi8jfs', 'mx1vp7yex77h'].forEach(id => { if ((S.meals || []).some(m => m.id === id)) { S.deleted[id] = Date.now(); S.meals = S.meals.filter(m => m.id !== id); } });
function persist() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('儲存失敗：手機空間可能唔夠'); } }
function save() { persist(); scheduleSync(); }

// ---------- 合併（同步同匯入共用）：唔會覆蓋，以較新嗰份為準 ----------
function mergeData(R) {
  if (!R || typeof R !== 'object') return false;
  const before = JSON.stringify([S.profile, S.days, S.workouts, S.activities, S.body, S.achieved, S.adjust, S.adjustLog, S.insightSeen, S.noteForClaude, S.deleted, S.reviewSeen, S.lastBackup, S.roster, S.gfRoster, S.shiftTimes, S.meals, S.gyms, S.gymSel, S.split, S.aiLog, S.claudeAck]);
  const dead = Object.assign({}, R.deleted || {}, S.deleted || {});
  S.deleted = dead;
  const stamp = x => x.upd || x.at || 0;
  const byId = (a, b) => {
    const m = new Map();
    [...(a || []), ...(b || [])].forEach(x => { if (!x || !x.id) return; const o = m.get(x.id); if (!o || stamp(x) > stamp(o)) m.set(x.id, x); });
    return [...m.values()].filter(x => !dead[x.id]);
  };
  S.workouts = byId(S.workouts, R.workouts);
  S.activities = byId(S.activities, R.activities);
  S.body = byId(S.body, R.body);
  S.meals = byId(S.meals, R.meals);
  S.gyms = byId(S.gyms, R.gyms);
  if (R.gymSel && (R.gymSel.upd || 0) > ((S.gymSel || {}).upd || 0)) S.gymSel = R.gymSel;
  if (R.split && (R.split.upd || 0) > ((S.split || {}).upd || 0)) S.split = R.split;
  S.aiLog = byId(S.aiLog, R.aiLog).sort((a, b) => a.at - b.at);
  Object.entries(R.days || {}).forEach(([d, r]) => {
    const l = S.days[d];
    if (!l) { S.days[d] = r; return; }
    const useR = r.checkin && (!l.checkin || (r.checkin.at || 0) > (l.checkin.at || 0));
    // 每個欄位有改動時間（u）就以最後改嗰次為準（減少／取消剔都留得住）；舊資料冇時間先用舊規則
    const lu = l.u || {}, ru = r.u || {}, u = Object.assign({}, lu);
    Object.entries(ru).forEach(([k, v]) => { if (!(v <= (u[k] || 0))) u[k] = v; });
    const pickF = (f, get, old) => { const a = lu[f] || 0, b = ru[f] || 0; return (a || b) ? get(a >= b ? l : r) : old(); };
    const check = {};
    new Set([...Object.keys(l.check || {}), ...Object.keys(r.check || {})]).forEach(k => { check[k] = pickF('c.' + k, x => !!(x.check || {})[k], () => !!((l.check || {})[k] || (r.check || {})[k])); });
    const maxN = (a, b) => (a == null ? b : b == null ? a : Math.max(a, b));
    S.days[d] = { check, waterMl: pickF('waterMl', x => x.waterMl || 0, () => Math.max(l.waterMl || 0, r.waterMl || 0)),
      protein: pickF('protein', x => x.protein || 0, () => Math.max(l.protein || 0, r.protein || 0)),
      steps: pickF('steps', x => x.steps ?? null, () => maxN(l.steps, r.steps)), sleepH: pickF('sleepH', x => x.sleepH ?? null, () => l.sleepH ?? r.sleepH ?? null),
      checkin: useR ? r.checkin : l.checkin, rec: useR ? r.rec : (l.rec ?? r.rec) };
    if (l.nightWater || r.nightWater) S.days[d].nightWater = byId(l.nightWater, r.nightWater);
    if (Object.keys(u).length) S.days[d].u = u;
    const qk = pickF('qk', x => x.qk, () => l.qk || r.qk); if (qk) S.days[d].qk = qk;
    const restR = (r.restUpd || 0) > (l.restUpd || 0) ? r : l;
    if (restR.restUpd) { S.days[d].restDay = !!restR.restDay; S.days[d].restUpd = restR.restUpd; }
    const mkR = (r.makeupUpd || 0) > (l.makeupUpd || 0) ? r : l;
    if (mkR.makeupUpd) { S.days[d].noMakeup = !!mkR.noMakeup; S.days[d].makeupUpd = mkR.makeupUpd; }
    const hR = ((r.health || {}).at || 0) > ((l.health || {}).at || 0) ? r.health : l.health;
    if (hR) S.days[d].health = hR;
    const sR = ((r.sore || {}).at || 0) > ((l.sore || {}).at || 0) ? r.sore : l.sore;
    if (sR) S.days[d].sore = sR;
  });
  if (R.profile && ((!S.profile.onboarded && R.profile.onboarded) || (R.profile.upd || 0) > (S.profile.upd || 0))) S.profile = R.profile;
  Object.entries(R.achieved || {}).forEach(([k, v]) => { if (!S.achieved[k] || v < S.achieved[k]) S.achieved[k] = v; });
  if (R.adjustments && (R.adjustments.upd || 0) > ((S.adjust || {}).upd || 0)) S.adjust = R.adjustments;
  const logs = new Map([...(S.adjustLog || []), ...(R.adjustLog || [])].map(x => [x.date + x.id, x]));
  S.adjustLog = [...logs.values()].sort((a, b) => a.date.localeCompare(b.date));
  S.insightSeen = Object.assign({}, R.dismissedInsights || {}, S.insightSeen || {});
  Object.entries(R.dismissedInsights || {}).forEach(([k, v]) => { if (v > S.insightSeen[k]) S.insightSeen[k] = v; });
  if ((R.noteUpd || 0) > (S.noteUpd || 0)) { S.noteForClaude = R.noteForClaude || ''; S.noteUpd = R.noteUpd; }
  if (R.claudeAck && (R.claudeAck.at || 0) > ((S.claudeAck || {}).at || 0)) S.claudeAck = R.claudeAck;
  if ((R.reviewSeen || '') > (S.reviewSeen || '')) S.reviewSeen = R.reviewSeen;
  if ((R.lastBackup || '') > (S.lastBackup || '')) S.lastBackup = R.lastBackup;
  ['roster', 'gfRoster'].forEach(key => {
    S[key] = S[key] || {};
    Object.entries(R[key] || {}).forEach(([d, r]) => { const l = S[key][d]; if (r && (!l || (r.upd || 0) > (l.upd || 0))) S[key][d] = r; });
  });
  if (R.shiftTimes && R.shiftTimes.t && (R.shiftTimes.upd || 0) > ((S.shiftTimes || {}).upd || 0)) S.shiftTimes = { t: R.shiftTimes.t, upd: R.shiftTimes.upd };
  return before !== JSON.stringify([S.profile, S.days, S.workouts, S.activities, S.body, S.achieved, S.adjust, S.adjustLog, S.insightSeen, S.noteForClaude, S.deleted, S.reviewSeen, S.lastBackup, S.roster, S.gfRoster, S.shiftTimes, S.meals, S.gyms, S.gymSel, S.split, S.aiLog, S.claudeAck]);
}

// ---------- GitHub 私人 repo 同步（token 只存喺呢部機，唔會匯出） ----------
const SYNC_KEY = 'fc_sync' + SFX, SYNC_PATH = USER === 'me' ? 'data/fitness.json' : `data/${USER}.json`;
let SY;
try { SY = JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); } catch (e) { SY = {}; }
// 同一部手機已經喺另一個頁面連接咗：沿用同一個 repo 同 token
if (!SY.token) { try { const m = JSON.parse(localStorage.getItem(SFX ? 'fc_sync' : 'fc_sync_her') || '{}'); if (m.token) { SY = { repo: m.repo, token: m.token, name: m.name }; localStorage.setItem(SYNC_KEY, JSON.stringify(SY)); } } catch (e) {} }
const saveSY = () => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(SY)); } catch (e) {} };
const DEVICE = (() => { let d = null; try { d = localStorage.getItem('fc_device'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('fc_device', d); } } catch (e) {} return d || 'unknown'; })();
let syncTimer = null, syncing = false, syncAgain = false;
const syncReady = () => !!(SY.repo && SY.token);
function scheduleSync() { if (!syncReady()) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(false), 4000); setSync('pending'); }
// 頂部同步狀態：有改動 → 正在同步 → 已同步
let syncState = 'idle';
function setSync(st) {
  if (st) syncState = st;
  const el = document.getElementById('syncPill'); if (!el) return;
  let txt, cls;
  if (!syncReady()) { txt = '📱 未連接同步（只存喺呢部機）'; cls = ''; }
  else if (!navigator.onLine) { txt = '📴 離線：有網會自動同步'; cls = 'pending'; }
  else if (syncState === 'syncing') { txt = '🔄 正在同步…'; cls = 'syncing'; }
  else if (syncState === 'pending') { txt = '✏️ 有改動，準備同步…'; cls = 'pending'; }
  else if (SY.lastError) { txt = '⚠️ 同步失敗（撳一下再試）'; cls = 'err'; }
  else if (SY.lastSync) { const d = new Date(SY.lastSync); txt = `☁️ 已同步 ${pad(d.getHours())}:${pad(d.getMinutes())}`; cls = 'ok'; }
  else { txt = '☁️ 已連接'; cls = 'ok'; }
  el.textContent = txt; el.className = 'sync-pill ' + cls;
}
window.addEventListener('online', () => { setSync(); syncNow(false); });
window.addEventListener('offline', () => setSync());
const b64enc = s => { const b = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); };
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
function ghFetch(opts = {}, path = SYNC_PATH) {
  return fetch(`https://api.github.com/repos/${SY.repo}/contents/${path}`, Object.assign({ cache: 'no-store' }, opts, {
    headers: Object.assign({ Authorization: `Bearer ${SY.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, opts.headers || {})
  }));
}
async function pullRemote() {
  const r = await ghFetch();
  if (r.status === 404) return { data: null, sha: null };
  if (r.status === 401 || r.status === 403) throw new Error('auth');
  if (!r.ok) throw new Error('GitHub 回應 ' + r.status);
  const j = await r.json();
  let text = j.content ? b64dec(j.content) : await (await ghFetch({ headers: { Accept: 'application/vnd.github.raw' } })).text();
  return { data: JSON.parse(text), sha: j.sha };
}
const coreOf = d => { const c = Object.assign({}, d); delete c.sync; delete c.exportedAt; return JSON.stringify(c); };
async function syncNow(manual) {
  if (!syncReady()) return;
  if (!navigator.onLine) { if (manual) toast('而家離線，有網會自動同步'); return; }
  if (syncing) { syncAgain = true; return; }
  syncing = true; clearTimeout(syncTimer); setSync('syncing');
  try {
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const remote = await pullRemote();
      if (remote.data && mergeData(remote.data)) { persist(); render(); }
      const local = exportData();
      if (remote.data && coreOf(remote.data) === coreOf(local)) { ok = true; break; }
      const payload = Object.assign(local, { sync: { device: DEVICE, name: SY.name || '', at: new Date().toISOString() } });
      const body = { message: `sync ${today()} ${SY.name || DEVICE}`, content: b64enc(JSON.stringify(payload, null, 1)) };
      if (remote.sha) body.sha = remote.sha;
      const r = await ghFetch({ method: 'PUT', body: JSON.stringify(body) });
      if (r.status === 409 || r.status === 422) continue; // 另一部機啱啱改咗：再拉一次再合併
      if (r.status === 401 || r.status === 403) throw new Error('auth');
      if (!r.ok) throw new Error('GitHub 回應 ' + r.status);
      ok = true;
    }
    if (!ok) throw new Error('多部機同時同步，稍後再試');
    SY.lastSync = Date.now(); SY.lastError = ''; saveSY();
    uploadMeals(); fetchPartner(); fetchAck(); fetchMealNotes(); fetchClaudePlan(); archiveAi();
    if (manual) toast('☁️ 同步完成');
  } catch (e) {
    SY.lastError = e.message === 'auth' ? 'Token 無效、過期，或者冇呢個 repo 嘅權限' : (e.message === 'Failed to fetch' ? '連唔到 GitHub' : e.message);
    saveSY();
    if (manual) toast('同步失敗：' + SY.lastError);
    else render();
  } finally {
    syncing = false;
    setSync(syncAgain ? 'pending' : 'idle');
    const st = document.getElementById('syncStatus'); if (st) st.textContent = syncStatusText();
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}
// ---------- Claude 回條：Claude 讀完「想 Claude 改咩」就寫 data/claude-ack.json；留言冇再改過先會清空 ----------
const ACK_PATH = USER === 'me' ? 'data/claude-ack.json' : `data/claude-ack-${USER}.json`;
async function fetchAck() {
  try {
    const r = await ghFetch({ headers: { Accept: 'application/vnd.github.raw' } }, ACK_PATH);
    if (!r.ok) return;
    const a = JSON.parse(await r.text());
    if (!a || !a.at || a.at <= ((S.claudeAck || {}).at || 0)) return;
    const same = S.noteForClaude && a.noteUpd && a.noteUpd === (S.noteUpd || 0);
    S.claudeAck = { at: a.at, reply: String(a.reply || '').slice(0, 1000), note: same ? S.noteForClaude : String(a.note || '').slice(0, 2000) };
    if (same) { S.noteForClaude = ''; S.noteUpd = Date.now(); toast('✅ Claude 已讀你嘅留言'); }
    save(); render();
  } catch (e) {}
}
// ---------- Claude 睇完食物相：寫 data/claude-meals.json；App 記低結果，再刪走手機入面嗰張相（私人 repo 仲有） ----------
const MEALS_ACK = USER === 'me' ? 'data/claude-meals.json' : `data/claude-meals-${USER}.json`;
async function fetchMealNotes() {
  try {
    const r = await ghFetch({ headers: { Accept: 'application/vnd.github.raw' } }, MEALS_ACK);
    if (!r.ok) return;
    const a = JSON.parse(await r.text()), got = (a && a.meals) || {};
    let n = 0;
    for (const m of S.meals || []) {
      const c = got[m.id];
      if (!c || !m.up || (m.ai && m.ai.at >= (c.at || a.at || 0))) continue;
      m.ai = { desc: String(c.desc || '').slice(0, 200), protein: c.protein ?? null, kcal: c.kcal ?? null, veg: c.veg ?? null, at: c.at || a.at || Date.now() };
      if (m.protein == null && c.protein != null) { m.protein = c.protein >= 15; syncProtein(m.date); }
      m.upd = Date.now(); n++;
      try { await photoTx('readwrite', st => st.delete(m.id)); } catch (e) {}
    }
    if (n) { save(); render(); }
  } catch (e) {}
}
// ---------- Claude 計劃：Claude 寫 data/claude-plan.json（{at,date,reply,plans:[AI 格式嘅 plan]}），App 變成今日嘅計劃卡 ----------
const PLAN_PATH = USER === 'me' ? 'data/claude-plan.json' : `data/claude-plan-${USER}.json`;
const CLAUDE_Q = '🧑‍🏫 Claude 計劃';
async function fetchClaudePlan() {
  try {
    const r = await ghFetch({ headers: { Accept: 'application/vnd.github.raw' } }, PLAN_PATH);
    if (!r.ok) return;
    const a = JSON.parse(await r.text());
    if (!a || !a.at || !/^\d{4}-\d{2}-\d{2}$/.test(a.date || '') || a.date < today()) return;
    const id0 = 'claude-' + a.at;
    if (Object.keys(S.deleted || {}).some(k => k.startsWith(id0 + '-'))) return;
    const plans = (Array.isArray(a.plans) ? a.plans : []).slice(0, 3);
    let changed = false;
    (plans.length ? plans : [null]).forEach((pl, i) => {
      const p = aiParse(JSON.stringify({ reply: i ? '' : a.reply, plan: pl }));
      const id = id0 + '-' + i;
      const saved = (S.aiLog || []).find(x => x.id === id);
      const recovered = saved && a.replacesAt && p.plan?.type === 'gym' &&
        p.plan.items.length > (saved.plan?.items?.length || 0);
      if (saved && !recovered) return;
      changed = true;
      const active = S.active;
      const previousId = Number.isSafeInteger(a.replacesAt) ? 'claude-' + a.replacesAt + '-' + i : null;
      const resume = !!(previousId && active && (active.ai === previousId || recovered && active.ai === id) && p.plan?.type === 'gym');
      if (resume) {
        const current = active.items[UI.gi];
        // 插入新動作，保留原有組數紀錄、替換動作同其他手動加入嘅項目。
        const remaining = new Map(active.items.map(it => [it.slot, it]));
        active.items = p.plan.items.map(it => {
          const existing = remaining.get(it.key);
          remaining.delete(it.key);
          return existing ? { ...existing, note: it.note } : aiWorkoutItem(it);
        }).concat([...remaining.values()]);
        UI.gi = current ? active.items.findIndex(it => it.slot === current.slot) : null;
        if (UI.gi === -1) UI.gi = null;
        active.ai = id;
      }
      if (saved) Object.assign(saved, { reply: p.reply, plan: p.plan, upd: Date.now(), used: saved.used || resume });
      else (S.aiLog = S.aiLog || []).push({ id, at: a.at + i, upd: Date.now(), date: a.date, type: 'claude', q: CLAUDE_Q, reply: p.reply, plan: p.plan, model: 'claude', used: resume });
    });
    if (changed) { save(); render(); toast('📋 Claude 放咗計劃入 App'); }
  } catch (e) {}
}
function claudeCard() {
  const all = (S.aiLog || []).filter(a => a.type === 'claude' && a.date === today());
  if (!all.length) return '';
  const g = all[all.length - 1].id.replace(/-\d+$/, '-'), es = all.filter(a => a.id.startsWith(g));   // 只顯示最新一次放入嘅計劃
  return `<div class="card"><h2>🧑‍🏫 Claude 今日計劃</h2>${es.map(e => (e.reply ? `<p class="small">${esc(e.reply).replace(/\n/g, '<br>')}</p>` : '') + aiPlanHtml(e)).join('')}</div>`;
}
// ---------- 舊 AI 對話（14 日前）搬去私人 repo 嘅月份檔，手機唔使一直存住 ----------
let archiving = false;
async function archiveAi() {
  const cut = addDays(today(), -14), old = (S.aiLog || []).filter(a => a.date < cut);
  if (!syncReady() || archiving || !old.length) return;
  archiving = true;
  try {
    const byM = {};
    old.forEach(a => (byM[a.date.slice(0, 7)] = byM[a.date.slice(0, 7)] || []).push(a));
    for (const [m, list] of Object.entries(byM)) {
      const path = `data/ai-log${SFX ? '-' + USER : ''}-${m}.json`;
      let sha = null, prev = [];
      const r = await ghFetch({}, path);
      if (r.ok) { const j = await r.json(); sha = j.sha; try { prev = JSON.parse(b64dec(j.content || '')).aiLog || []; } catch (e) {} }
      else if (r.status !== 404) break;
      const all = new Map([...prev, ...list].map(a => [a.id, a]));
      const body = { message: `archive ai log ${m}`, content: b64enc(JSON.stringify({ month: m, aiLog: [...all.values()].sort((a, b) => a.at - b.at) }, null, 1)) };
      if (sha) body.sha = sha;
      const w = await ghFetch({ method: 'PUT', body: JSON.stringify(body) }, path);
      if (!w.ok) break;
      const ids = new Set(list.map(a => a.id));
      list.forEach(a => { S.deleted[a.id] = Date.now(); });
      S.aiLog = S.aiLog.filter(a => !ids.has(a.id));
      save();
    }
  } catch (e) {}
  archiving = false;
}
// ---------- 對方紀錄（只讀）：用同一個 token 讀對方嘅資料檔 ----------
const PARTNER_KEY = 'fc_partner' + SFX;
let PT = {};
try { PT = JSON.parse(localStorage.getItem(PARTNER_KEY) || '{}'); } catch (e) { PT = {}; }
let partnerBusy = false;
function trimPartner(d) {
  const from = addDays(today(), -42);
  const days = {}; Object.entries(d.days || {}).forEach(([k, v]) => { if (k >= from) days[k] = v; });
  return { nickname: (d.profile || {}).nickname || '', roster: d.roster || {}, shiftTimesEffective: d.shiftTimesEffective || {}, shiftNames: d.shiftNames || {},
    plan7: d.plan7 || [], workouts: (d.workouts || []).filter(w => w.date >= from), activities: (d.activities || []).filter(a => a.date >= from), days,
    current: d.current || {}, gyms: d.gyms || [], syncAt: (d.sync || {}).at || d.exportedAt || '' };
}
async function fetchPartner(force) {
  if (!syncReady() || !C.partner || partnerBusy || !navigator.onLine) return;
  if (!force && PT.at && Date.now() - PT.at < 120000) return;
  partnerBusy = true;
  try {
    const r = await ghFetch({}, C.partner.path);
    if (r.status === 404) PT = { at: Date.now(), data: null, missing: true };
    else if (r.ok) {
      const j = await r.json();
      const text = j.content ? b64dec(j.content) : await (await ghFetch({ headers: { Accept: 'application/vnd.github.raw' } }, C.partner.path)).text();
      PT = { at: Date.now(), data: trimPartner(JSON.parse(text)) };
    } else throw new Error('GitHub 回應 ' + r.status);
    try { localStorage.setItem(PARTNER_KEY, JSON.stringify(PT)); } catch (e) {}
  } catch (e) { PT.error = e.message === 'Failed to fetch' ? '連唔到 GitHub' : e.message; }
  finally { partnerBusy = false; if (UI.tab === 'partner') render(); }
}
function syncStatusText() {
  if (!syncReady()) return '未連接：資料只存喺呢部機。';
  if (SY.lastError) return '⚠️ ' + SY.lastError;
  if (SY.lastSync) { const d = new Date(SY.lastSync); return `✅ 上次同步：${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  return '已連接，未同步。';
}
// 記低某個每日欄位幾時改（同步時最後改嗰次為準）
const touch = (x, f) => { (x.u = x.u || {})[f] = Date.now(); };
function day(d = today()) {
  if (!S.days[d]) S.days[d] = { check: {}, waterMl: 0, steps: null, sleepH: null, protein: 0 };
  return S.days[d];
}

let UI = { tab: 'today', editCheckin: false, strengthEx: 'legPress' };

// ---------- 計算 ----------
const gymWorkouts = () => S.workouts.filter(w => GYM_TYPES.includes(w.type)).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
const lastGym = () => { const g = gymWorkouts(); return g[g.length - 1] || null; };
// 未有 gym 會籍：屋企徒手肌力當做 gym 日計
const noGym = () => !!S.profile.noGym;
const countsStrength = w => GYM_TYPES.includes(w.type) || ((C.rotation || noGym()) && w.type === 'home');
const strengthWorkouts = () => S.workouts.filter(countsStrength).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
function phase() {
  if (S.profile.phaseOverride === '1') return 1;
  if (S.profile.phaseOverride === '2') return 2;
  const weeks = Math.floor(diffDays(S.profile.startDate, today()) / 7);
  return (weeks >= C.rules.phase2MinWeeks && (C.rotation ? strengthWorkouts() : gymWorkouts()).length >= C.rules.phase2MinGymSessions) ? 2 : 1;
}
const weekNo = () => Math.max(1, Math.floor(diffDays(S.profile.startDate, today()) / 7) + 1);
// 舊 AI 課表嘅標籤可能同內容唔一致。按已完成動作配對，平手跟原定輪次。
function matchTemplate(keys, preferred) {
  const done = new Set(keys);
  const score = t => C.workouts[t].exercises.filter(s => done.has(s.key) || done.has(s.home)).length;
  return [preferred, ...C.rotation].filter(t => C.rotation.includes(t)).sort((a, b) => score(b) - score(a))[0];
}
function nextTemplate() {
  if (C.rotation) {
    for (const w of strengthWorkouts().reverse()) {
      const keys = (w.exercises || []).filter(e => e.sets.some(s => s.done)).map(e => e.key);
      if (!keys.length && !w.quick) continue;
      const previous = w.template || (C.rotation.includes(w.type) ? w.type : matchTemplate(keys));
      return C.rotation[(C.rotation.indexOf(previous) + 1) % C.rotation.length];
    }
    return C.rotation[0];
  }
  const rot = C.phases[phase()].rotation;
  const last = lastGym();
  if (!last || !rot.includes(last.type)) return rot[0];
  return rot[(rot.indexOf(last.type) + 1) % rot.length];
}
function cardioCredit(a) {
  if (a.intensity === 'vigorous') return a.minutes * 2;
  if (a.intensity === 'moderate') return a.minutes;
  return 0;
}
// ---------- 速度同卡路里估算（MET × 體重 kg × 鐘數，只係大概） ----------
function latestWeight() {
  const b = S.body.filter(x => x.weight != null).sort((a, c) => a.date.localeCompare(c.date)).pop();
  return b ? b.weight : null;
}
const SPEED_KINDS = ['walk', 'cycle', 'run', 'hike'];
function actMet(kind, kmh, intensity) {
  const pick = (v, steps) => { for (const [lim, met] of steps) if (v < lim) return met; return steps[steps.length - 1][1]; };
  if (kmh) {
    if (kind === 'cycle') return pick(kmh, [[16, 4], [19, 6.8], [22, 8], [25, 10], [Infinity, 12]]);
    if (kind === 'walk') return pick(kmh, [[4, 2.8], [5, 3.5], [5.6, 4.3], [6.5, 5], [Infinity, 6.5]]);
    if (kind === 'run') return pick(kmh, [[8, 7], [9.7, 9], [11, 10], [12.5, 11], [Infinity, 12]]);
  }
  const byInt = { cycle: [4, 6.8, 8], walk: [2.8, 4.3, 5], run: [6, 8, 10], hike: [5, 6, 7.5], badminton: [5.5, 7, 7], recovery: [2.5, 2.5, 2.5], other: [3, 5, 8] }[kind] || [3, 5, 8];
  return byInt[intensity === 'light' ? 0 : intensity === 'vigorous' ? 2 : 1];
}
function actEstimate(a) {
  const kmh = a.km > 0 && a.minutes > 0 && SPEED_KINDS.includes(a.kind) ? r1(a.km / (a.minutes / 60)) : null;
  const met = actMet(a.kind, kmh, a.intensity);
  const kg = latestWeight();
  return { kmh, met, kcal: kg && a.minutes > 0 ? Math.round(met * kg * a.minutes / 60) : null,
           intensity: met >= 7.5 ? 'vigorous' : met >= 3 ? 'moderate' : 'light' };
}
const actKcal = a => a.kcal ?? actEstimate(a).kcal;
function hasLog(d) {
  const x = S.days[d];
  const dayHas = x && (x.checkin || x.restDay || Object.values(x.check || {}).some(Boolean) || x.waterMl || x.steps || x.sleepH);
  return !!(dayHas || S.workouts.some(w => w.date === d) || S.activities.some(a => a.date === d) || S.body.some(b => b.date === d));
}
function weekStats(ws) {
  const we = addDays(ws, 6);
  const inW = d => d >= ws && d <= we;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const acts = S.activities.filter(a => inW(a.date));
  const daysIn = dates.map(d => S.days[d]).filter(Boolean);
  const steps = daysIn.map(x => x.steps).filter(v => v != null);
  const sleep = daysIn.map(x => x.sleepH).filter(v => v != null);
  const water = daysIn.map(x => x.waterMl).filter(v => v > 0);
  const weights = S.body.filter(b => inW(b.date) && b.weight != null).map(b => b.weight);
  return {
    weekStart: ws,
    gym: S.workouts.filter(w => inW(w.date) && countsStrength(w)).length,
    home: S.workouts.filter(w => inW(w.date) && w.type === 'home').length,
    cardio: sum(acts.map(cardioCredit)),
    light: sum(acts.filter(a => a.intensity === 'light').map(a => a.minutes)),
    actKcal: sum(acts.map(a => actKcal(a) || 0)),
    logDays: dates.filter(hasLog).length,
    avgSteps: steps.length ? Math.round(avg(steps)) : null,
    avgSleep: sleep.length ? r1(avg(sleep)) : null,
    avgWaterL: water.length ? r1(avg(water) / 1000) : null,
    avgWeight: weights.length ? r1(avg(weights)) : null
  };
}
function weeklySummaries(n = 12) {
  const out = [];
  let ws = weekStart(today());
  for (let i = 0; i < n; i++) { out.unshift(weekStats(ws)); ws = addDays(ws, -7); }
  for (let i = 1; i < out.length; i++) {
    if (out[i].avgWeight != null && out[i - 1].avgWeight != null) out[i].weightChange = r1(out[i].avgWeight - out[i - 1].avgWeight);
  }
  out.forEach(w => {
    w.adherence = Math.round(100 * (Math.min(w.gym / C.targets.gymMin, 1) * 0.5 + Math.min(w.cardio / C.targets.cardioMinutes, 1) * 0.3 + Math.min(w.logDays / C.targets.logDaysPerWeek, 1) * 0.2));
    w.focus = weekFocus(w);
  });
  return out;
}
function weekFocus(w) {
  if (w.gym < C.targets.gymMin) return `下週先做到 ${C.targets.gymMin} 次 gym：喺班表上揀兩日，當係約咗自己。`;
  if (w.cardio < C.targets.cardioMinutes) return '加 1–2 次 30 分鐘快行或者行／踩返屋企，帶氧就夠。';
  if (w.avgSleep != null && w.avgSleep < C.targets.sleepHours) return '瞓覺係下一步：輪班日盡量固定瞓覺時間，瞓前 1 小時少睇手機。';
  if (w.avgWaterL != null && w.avgWaterL < C.targets.waterMl / 1000) return '飲水少咗：返工帶一支 1L 水樽，飲兩支就達標。';
  if (w.gym < C.targets.gymIdeal) return '做得好！得閒可以試加第 3 次 gym。';
  return '好穩定！保持呢個節奏就得。';
}
// ---------- 教練觀察：自動追蹤紀錄，判斷要唔要調整 ----------
function adj() {
  S.adjust = Object.assign({ skip: {}, deload: {}, shortDefault: false, shiftPref: {} }, S.adjust || {});
  return S.adjust;
}
function repsFor(key) {
  for (const w of Object.values(C.workouts)) { const s = w.exercises.find(x => x.key === key); if (s) return s.reps; }
  const e = C.exercises[key] || {};
  return e.reps || (e.unit === 'sec' ? [20, 40] : e.type === 'compound' ? [10, 12] : [12, 15]);
}
// 換咗動作就用新動作自己嘅次數（例如平板支撐計秒）
const repsOf = (s, key) => (!key || key === s.key) ? s.reps : ((C.exercises[key] || {}).reps || repsFor(key));
function activityMix(days = 28) {
  const since = addDays(today(), -days);
  const m = {};
  S.activities.filter(a => a.date > since).forEach(a => { m[a.kind] = m[a.kind] || { kind: a.kind, label: ACT_KINDS[a.kind] || a.kind, times: 0, minutes: 0 }; m[a.kind].times++; m[a.kind].minutes += a.minutes; });
  const gym = S.workouts.filter(w => w.date > since && GYM_TYPES.includes(w.type)).length;
  const home = S.workouts.filter(w => w.date > since && w.type === 'home').length;
  if (gym) m.gym = { kind: 'gym', label: 'Gym', times: gym, minutes: sum(S.workouts.filter(w => w.date > since && GYM_TYPES.includes(w.type)).map(w => w.minutes || 45)) };
  if (home) m.home = { kind: 'home', label: '屋企循環', times: home, minutes: home * C.homeCircuit.minutes };
  const list = Object.values(m).sort((a, b) => b.minutes - a.minutes);
  const planned = ['gym', 'walk', 'cycle'];
  const missing = planned.filter(k => !m[k]).map(k => ({ gym: 'Gym', walk: '行路', cycle: '踩單車' }[k]));
  return { days, list, missing };
}
function exerciseCompletion() {
  const sessions = gymWorkouts().filter(w => !w.quick && (w.exercises || []).some(e => e.sets.some(s => s.done)));
  const out = {};
  sessions.forEach(w => w.exercises.forEach(e => {
    const o = out[e.key] = out[e.key] || { key: e.key, name: C.exercises[e.key] ? C.exercises[e.key].name : e.key, planned: 0, done: 0, history: [] };
    o.planned++;
    const d = e.sets.filter(s => s.done);
    if (d.length) o.done++;
    if (!e.altUsed) o.history.push({ date: w.date, sets: d });
  }));
  return Object.values(out);
}
function insights() {
  const t = today(), A = adj(), items = [];
  const add = it => {
    const seen = (S.insightSeen || {})[it.id];
    if (seen && diffDays(seen, t) < 14) return;
    items.push(it);
  };
  // 1. 每個動作：成日跳過／停滯／太辛苦／太輕鬆
  exerciseCompletion().forEach(o => {
    const ex = C.exercises[o.key]; if (!ex) return;
    const recent = o.history.slice(-3);
    const skipped = recent.filter(h => !h.sets.length).length;
    if (recent.length >= 3 && skipped >= 2 && !A.skip[o.key]) {
      add({ id: 'skip:' + o.key, level: 'adjust', title: `你成日跳過「${ex.name}」`, detail: `最近 3 次有 ${skipped} 次冇做。可以暫時由計劃移除，或者匯出叫 Claude 幫你換一個鍾意嘅動作。`, action: { type: 'skip', key: o.key }, actionLabel: '暫時移除' });
    }
    const done = o.history.filter(h => h.sets.length);
    if (ex.unit !== 'kg' || !done.length) return;
    const top = h => Math.max(...h.sets.map(s => s.w || 0));
    const bestReps = h => Math.max(0, ...h.sets.filter(s => (s.w || 0) === top(h)).map(s => s.r || 0));   // 最重嗰個重量最多做到幾多下（組數唔同都可以比）
    const maxRpe = h => Math.max(0, ...h.sets.map(s => s.rpe || 0));
    const [, hi] = repsFor(o.key);
    const last2 = done.slice(-2), last3 = done.slice(-3), last = done[done.length - 1];
    if (A.deload[o.key]) return;
    if (last2.length === 2 && last2.every(h => maxRpe(h) >= 9)) {
      const w = top(last);
      add({ id: 'hard:' + o.key, level: 'adjust', title: `「${ex.name}」連續 2 次好辛苦（RPE 9+）`, detail: `新手唔使咁辛苦。建議下次減 10%（約 ${roundTo(w * 0.9, ex.inc)}kg），做好姿勢再慢慢加返。`, action: { type: 'deload', key: o.key }, actionLabel: '下次減 10%' });
    } else if (last3.length === 3 && top(last3[0]) > 0 && last3.every(h => top(h) === top(last3[0])) && bestReps(last3[2]) <= bestReps(last3[0])) {
      const w = top(last);
      add({ id: 'stall:' + o.key, level: 'adjust', title: `「${ex.name}」連續 3 次冇進步`, detail: `一直停喺 ${w}kg。建議下次減 10%（約 ${roundTo(w * 0.9, ex.inc)}kg）做多啲下，再重新加上去；亦檢查吓瞓覺同蛋白質夠唔夠。`, action: { type: 'deload', key: o.key }, actionLabel: '下次減 10%' });
    } else if (last.sets.every(s => (s.r || 0) >= hi) && maxRpe(last) > 0 && maxRpe(last) <= 6 && top(last) > 0) {
      add({ id: 'easy:' + o.key, level: 'info', title: `「${ex.name}」上次好輕鬆（RPE ≤ 6）`, detail: '下次可以一次加多啲（大約 10%），加完 RPE 應該喺 7 左右。' });
    }
  });
  // 2. 每週 gym 次數
  const ws = weekStart(t);
  const past = [1, 2, 3].map(i => weekStats(addDays(ws, -7 * i)));
  const startedWeeks = past.filter(w => w.weekStart >= weekStart(S.profile.startDate));
  if (startedWeeks.length === 3 && startedWeeks.every(w => w.gym < C.targets.gymMin) && !A.shortDefault) {
    add({ id: 'shortDefault', level: 'adjust', title: '過去 3 週 gym 都未夠 2 次', detail: '唔緊要，代表計劃要遷就你。建議將 gym 預設改做 30 分鐘精簡版（頭 4 個動作），易啲出門口。', action: { type: 'shortDefault' }, actionLabel: '改用精簡版' });
  }
  if (startedWeeks.length === 3 && startedWeeks.every(w => w.gym >= C.targets.gymMin)) {
    add({ id: 'goodStreak', level: 'good', title: '連續 3 週 gym 達標 👏', detail: phase() === 1 ? '你已經建立緊習慣。可以試吓每週加第 3 次。' : '保持！可以匯出叫 Claude 幫你計劃下一個階段。' });
  }
  // 3. 帶氧、步數、瞓覺
  if (startedWeeks.length >= 2 && startedWeeks.slice(0, 2).every(w => w.cardio < C.targets.cardioMinutes / 2)) {
    add({ id: 'cardioLow', level: 'info', title: '帶氧連續 2 週唔夠一半', detail: '最易嘅方法：放工行一段返屋企（20 分鐘），或者用單車代步。每次 10 分鐘都計。' });
  }
  const recentDays = Object.entries(S.days).filter(([d]) => d > addDays(t, -14) && d <= t);
  const steps = recentDays.map(([, v]) => v.steps).filter(v => v != null);
  if (steps.length >= 4 && avg(steps) < C.targets.stepsLow) {
    add({ id: 'stepsLow', level: 'info', title: `近 2 週平均步數 ${Math.round(avg(steps))}`, detail: `目標 ${C.targets.stepsLow}+。返工坐得多，每個鐘起身行 2 分鐘，或者落早一個站行返屋企。` });
  }
  const sleepByShift = {};
  Object.entries(S.days).filter(([d]) => d > addDays(t, -28)).forEach(([, v]) => {
    if (v.checkin && v.sleepH != null) (sleepByShift[v.checkin.shift] = sleepByShift[v.checkin.shift] || []).push(v.sleepH);
  });
  Object.entries(sleepByShift).forEach(([sh, arr]) => {
    if (arr.length >= 2 && avg(arr) < 6.5) add({ id: 'sleep:' + sh, level: 'info', title: `${C.shifts[sh] ? C.shifts[sh].name : sh}日平均淨係瞓 ${r1(avg(arr))} 小時`, detail: '瞓唔夠會影響增肌同食慾。呢啲日子優先瞓覺，運動做恢復模式就夠。' });
  });
  // 4. 痛症重複出現
  const pains = {};
  recentDays.forEach(([, v]) => { if (v.checkin && v.checkin.pain && v.checkin.pain !== 'none') pains[v.checkin.pain] = (pains[v.checkin.pain] || 0) + 1; });
  Object.entries(pains).forEach(([p, n]) => {
    if (n >= 3) add({ id: 'pain:' + p, level: 'warn', title: `近 2 週有 ${n} 日報${PAIN[p]}痛`, detail: '持續痛唔正常，建議睇醫生或者物理治療師。App 會繼續自動避開相關動作。' });
  });
  // 5. 邊個班次成日去唔到 gym
  const byShift = {};
  Object.entries(S.days).filter(([d]) => d > addDays(t, -28) && d < t).forEach(([d, v]) => {
    if (v.rec !== 'gym' || !v.checkin) return;
    const sh = v.checkin.shift;
    const b = byShift[sh] = byShift[sh] || { rec: 0, miss: 0 };
    b.rec++;
    if (!S.workouts.some(w => w.date === d && GYM_TYPES.includes(w.type))) b.miss++;
  });
  Object.entries(byShift).forEach(([sh, b]) => {
    if (b.miss >= 3 && b.miss / b.rec >= 0.6 && A.shiftPref[sh] !== 'cardio') {
      const name = C.shifts[sh] ? C.shifts[sh].name : sh;
      add({ id: 'shift:' + sh, level: 'adjust', title: `${name}日建議 gym，${b.rec} 次有 ${b.miss} 次冇去`, detail: `可能${name}真係唔方便。建議以後${name}日預設改做帶氧（行／踩返屋企），gym 留俾其他日子。`, action: { type: 'shiftPref', shift: sh }, actionLabel: `${name}改做帶氧` });
    }
  });
  // 6. 紀錄太少
  const logDays7 = Array.from({ length: 7 }, (_, i) => addDays(t, -i)).filter(hasLog).length;
  if (S.profile.onboarded && diffDays(S.profile.startDate, t) >= 7 && logDays7 < 2) {
    add({ id: 'logLow', level: 'info', title: '呢個禮拜得好少紀錄', detail: '唔使完美，每日開 App 撳一下清單就夠。紀錄越多，建議越準。' });
  }
  const order = { warn: 0, adjust: 1, info: 2, good: 3 };
  return items.sort((a, b) => order[a.level] - order[b.level]);
}
function applyInsight(id) {
  const it = insights().find(x => x.id === id);
  if (!it || !it.action) return;
  const A = adj(), a = it.action;
  if (a.type === 'skip') A.skip[a.key] = today();
  if (a.type === 'deload') A.deload[a.key] = today();
  if (a.type === 'shortDefault') A.shortDefault = today();
  if (a.type === 'shiftPref') A.shiftPref[a.shift] = 'cardio';
  A.upd = Date.now();
  (S.adjustLog = S.adjustLog || []).push({ date: today(), id, title: it.title, action: a });
  save();
}
function adjustList() {
  const A = adj(), out = [];
  Object.keys(A.skip).forEach(k => out.push({ k: 'skip:' + k, text: `已移除：${C.exercises[k] ? C.exercises[k].name : k}` }));
  Object.keys(A.deload).forEach(k => out.push({ k: 'deload:' + k, text: `下次減 10%：${C.exercises[k] ? C.exercises[k].name : k}` }));
  if (A.shortDefault) out.push({ k: 'shortDefault', text: 'Gym 預設用 30 分鐘精簡版' });
  Object.keys(A.shiftPref).forEach(s => out.push({ k: 'shift:' + s, text: `${C.shifts[s] ? C.shifts[s].name : s}日預設做帶氧` }));
  return out;
}
const LV = { warn: ['⚠️', 'warn'], adjust: ['🔧', 'warn'], info: ['💡', ''], good: ['🌟', 'ok'] };
function insightHtml(it) {
  return `<div class="list-item"><div class="grow"><div><span class="chip ${LV[it.level][1]}">${LV[it.level][0]}</span> <b>${esc(it.title)}</b></div>
    <div class="small muted">${esc(it.detail)}</div>
    <div class="row" style="margin-top:6px">${it.action ? `<button class="btn sm" data-act="applyInsight" data-id="${esc(it.id)}">${esc(it.actionLabel)}</button>` : ''}
    <button class="btn sm ghost" data-act="dismissInsight" data-id="${esc(it.id)}">${it.action ? '唔使' : '收到'}</button></div></div></div>`;
}

// 連續達標週數（未完嘅本週唔會令 streak 斷）
function weekStreak() {
  let ws = weekStart(today()), n = 0;
  if (weekStats(ws).gym >= C.targets.gymMin) n++;
  ws = addDays(ws, -7);
  while (weekStats(ws).gym >= C.targets.gymMin) { n++; ws = addDays(ws, -7); if (n > 520) break; }
  return n;
}
function waterTarget(d = today()) {
  const worked = S.workouts.some(w => w.date === d) || S.activities.some(a => a.date === d && a.minutes >= 30);
  return worked ? C.targets.waterMlWorkout : C.targets.waterMl;
}
function autoChecks(d = today()) {
  const x = day(d);
  const acts = S.activities.filter(a => a.date === d);
  return {
    water: x.waterMl >= waterTarget(d),
    protein: x.protein >= 2,
    steps: x.steps != null && x.steps >= C.targets.stepsLow,
    workout: S.workouts.some(w => w.date === d) || sum(acts.map(a => a.minutes)) >= 20,
    sleep: x.sleepH != null && x.sleepH >= C.targets.sleepHours
  };
}

// ---------- 動作處理（痛 → 替代） ----------
function resolveEx(slotKey, pain) {
  const ex = C.exercises[slotKey];
  if (!pain || pain === 'none' || !ex.avoid.includes(pain)) return { key: slotKey };
  const sub = ex.painSub[pain];
  if (sub && !C.exercises[sub].avoid.includes(pain)) return { key: sub, from: slotKey };
  return { key: null, from: slotKey };
}
function lastSetsFor(key) {
  for (let i = S.workouts.length - 1; i >= 0; i--) {
    const w = S.workouts[i];
    const it = (w.exercises || []).find(e => e.key === key && !e.altUsed && e.sets.some(s => s.done));
    if (it) return { date: w.date, sets: it.sets.filter(s => s.done) };
  }
  return null;
}
function roundTo(x, inc) { return Math.round(x / inc) * inc; }
function progression(key, reps) {
  const ex = C.exercises[key];
  const last = lastSetsFor(key);
  const [lo, hi] = reps;
  const unitWord = ex.unit === 'sec' ? '秒' : '下';
  if (!last) return { text: `第一次做：揀一個做到 ${hi}${unitWord} 仲有 3 下力嘅重量就啱。寧願輕啲，先學好動作。`, w: null };
  const rs = last.sets.map(s => num(s.r) || 0);
  const rpes = last.sets.map(s => num(s.rpe)).filter(v => v != null);
  const maxRpe = rpes.length ? Math.max(...rpes) : 7;
  const allTop = rs.every(r => r >= hi);
  const anyLow = rs.some(r => r < lo);
  if (ex.unit !== 'kg') {
    if (allTop && maxRpe <= 8) return { text: `上次全部做到 ${hi}${unitWord}：今次每組加 ${ex.inc}${unitWord}，或者放慢動作。`, w: null };
    return { text: `上次 ${rs.join(' / ')}${unitWord}：今次目標每組 ${hi}${unitWord}。`, w: null };
  }
  if (ex.assist) {
    const aw = Math.min(...last.sets.map(s => num(s.w)).filter(v => v != null && v > 0).concat(999));
    if (aw === 999) return { text: `上次冇記輔助重量：今次揀一個做到 ${hi} 下仲有 3 下力嘅輔助（越重越易）。`, w: null };
    if (allTop && maxRpe <= 8) { const nw = Math.max(0, aw - ex.inc); return { text: `上次輔助 ${aw}kg 全部做足 ${hi} 下 👍 今次輔助減到 ${nw}kg（輔助越少 = 越勁）。`, w: nw }; }
    if (maxRpe >= 9.5 || anyLow) return { text: `上次輔助 ${aw}kg 幾辛苦（${rs.join('/')} 下）：今次保持，或者加 ${ex.inc}kg 輔助，專心做好姿勢。`, w: aw };
    return { text: `上次輔助 ${aw}kg：${rs.join(' / ')} 下。今次保持 ${aw}kg，每組試加 1–2 下（目標 ${hi} 下）。`, w: aw };
  }
  const w = Math.max(...last.sets.map(s => num(s.w) || 0));
  if (allTop && maxRpe <= 8) {
    const [p1, p2] = C.rules.progressWeightPct;
    let nw = roundTo(w * (1 + p2 / 100), ex.inc);
    if (nw > w * (1 + p2 / 100) + 0.01) nw -= ex.inc;
    if (nw < w * (1 + p1 / 100) - 0.01 || nw <= w) nw = w + ex.inc;
    return { text: `上次 ${w}kg 全部做足 ${hi} 下、RPE ≤ 8 👍 今次試 ${nw}kg，由 ${lo} 下開始再慢慢加。`, w: nw };
  }
  if (maxRpe >= 9.5 || anyLow) return { text: `上次 ${w}kg 幾辛苦（${rs.join('/')} 下，RPE ${maxRpe}）：今次保持 ${w}kg，專心做好姿勢。`, w };
  return { text: `上次 ${w}kg：${rs.join(' / ')} 下。今次保持 ${w}kg，每組試加 1–2 下（目標 ${hi} 下）。`, w };
}
function warmupText(key, w) {
  const ex = C.exercises[key];
  if (ex.unit !== 'kg' || ex.type !== 'compound') return '';
  if (ex.assist) return '熱身：用多啲輔助（易啲）做 1 組 × 8 下。';
  if (!w || w < 15) return '熱身：用好輕重量做 1 組 × 10 下。';
  return `熱身：${roundTo(w * 0.5, ex.inc)}kg × 8 下 → ${roundTo(w * 0.7, ex.inc)}kg × 5 下（唔計入正式組）。`;
}
const restSecs = key => ({ compound: 105, isolation: 75 }[C.exercises[key].type] || 60);

// ---------- 天氣（香港天文台開放數據） ----------
async function loadWeather() {
  if (S.weather && Date.now() - S.weather.at < 30 * 60e3) return;
  try {
    const base = 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?lang=tc&dataType=';
    const [now, warn] = await Promise.all([fetch(base + 'rhrread').then(r => r.json()), fetch(base + 'warnsum').then(r => r.json())]);
    const temps = (now.temperature && now.temperature.data) || [];
    const t = temps.find(x => x.place === '大埔') || temps.find(x => x.place === '香港天文台') || temps[0];
    const h = now.humidity && now.humidity.data && now.humidity.data[0];
    const warnings = Object.keys(warn || {}).map(k => ({ code: k, name: warn[k].name }));
    S.weather = { at: Date.now(), temp: t ? t.value : null, place: t ? t.place : '', hum: h ? h.value : null, warnings };
    persist(); render();
  } catch (e) { /* 冇網或者 API 失敗：照用冇天氣嘅建議 */ }
}
function weatherState() {
  const w = S.weather;
  if (!w || Date.now() - w.at > 6 * 3600e3) return { known: false, outdoorBad: false, runBad: false, text: '' };
  const bad = w.warnings.filter(x => ['WRAIN', 'WTS', 'WTCSGNL', 'WHOT'].includes(x.code));
  const hot = w.temp != null && w.temp >= C.rules.hotTempC;
  const humid = w.hum != null && w.temp != null && w.hum >= C.rules.humidHumidity && w.temp >= 27;
  return { known: true, outdoorBad: bad.length > 0 || hot, runBad: bad.length > 0 || hot || humid,
           text: `${w.place} ${w.temp ?? '–'}°C · 濕度 ${w.hum ?? '–'}%${w.warnings.length ? ' · ⚠️ ' + w.warnings.map(x => x.name).join('、') : ''}` };
}

// ---------- 日落（香港天文台開放數據，冇網就用每月約數） ----------
const SUN_APPROX = ['18:05', '18:25', '18:35', '18:45', '18:58', '19:08', '19:10', '18:55', '18:30', '18:05', '17:45', '17:42'];
let SUN = {};
try { SUN = JSON.parse(localStorage.getItem('fc_sun') || '{}'); } catch (e) { SUN = {}; }
const sunset = d => SUN[d] || SUN_APPROX[pd(d).getMonth()];
async function loadSun() {
  const d = today();
  if (SUN[d] && SUN[addDays(d, 6)]) return;
  try {
    for (const m of new Set([d, addDays(d, 6)].map(x => x.slice(0, 7)))) {
      const [y, mo] = m.split('-');
      const r = await fetch(`https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=SRS&lang=en&rformat=json&year=${y}&month=${Number(mo)}`).then(x => x.json());
      (r.data || []).forEach(row => { if (/^\d\d:\d\d$/.test(row[3] || '')) SUN[row[0]] = row[3]; });
    }
    Object.keys(SUN).forEach(k => { if (k < addDays(d, -3)) delete SUN[k]; });
    try { localStorage.setItem('fc_sun', JSON.stringify(SUN)); } catch (e) {}
    render();
  } catch (e) { /* 用約數 */ }
}

// ---------- 班表 ----------
const ROSTER_SHIFTS = C.rosterShifts;
const WORK_SHIFTS = C.workShifts;
const toMin = t => { if (!t || !/^\d\d:\d\d$/.test(t)) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtMin = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
function shiftTimes() {
  const t = (S.shiftTimes && S.shiftTimes.t) || {};
  const out = {};
  Object.keys(C.shiftDefaults).forEach(k => { out[k] = Object.assign({}, C.shiftDefaults[k], t[k] || {}); });
  return out;
}
const rosterShift = d => (S.roster && S.roster[d] && S.roster[d].s) || null;
const hasRoster = () => Object.entries(S.roster || {}).some(([d, r]) => r && r.s && d >= today());
// 辦公時間星期五遲啲放工
function timesFor(sh, d) {
  const T = shiftTimes()[sh];
  if (!T) return null;
  return { start: T.start, end: (T.endFri && d && pd(d).getDay() === 5) ? T.endFri : T.end };
}
function shiftLabel(sh, d) {
  const T = timesFor(sh, d);
  return (C.shifts[sh] ? C.shifts[sh].name : sh) + (T ? ` ${T.start}–${T.end}` : '');
}
// 放工時間夠早（20:00 前）先建議成程行／踩返屋企
const commuteFeasible = (sh, d) => { if (!C.commute) return false; const T = timesFor(sh, d); const e = T && toMin(T.end); return WORK_SHIFTS.includes(sh) && e != null && e <= 1200 && e >= 360; };
function gymScore(sh) {
  if (!sh || adj().shiftPref[sh] === 'cardio') return 0;
  if (sh === 'rest') return 1;
  if (!WORK_SHIFTS.includes(sh)) return 0;
  // 越早放工越好（1 最好）；11 點後先返工 = 返工前去
  const T = shiftTimes()[sh] || {}; const st = toMin(T.start), e = toMin(T.end);
  if (e != null && e <= 990) return 2;
  if (e != null && e <= 1080) return 2.5;
  if ((st != null && st >= 660) || (e != null && e <= 1200)) return 3;
  return 0;
}
// 休息後要唔要補：「唔使補」= 本週 gym 目標降到最低（記喺週一嗰日，同步）
const noMakeup = wk => !!(S.days[wk] || {}).noMakeup;
const gymGoal = wk => noMakeup(wk) ? C.targets.gymMin : C.targets.gymIdeal;
// 未來 n 日計劃：每週排夠理想 gym 次數、唔連續兩日，其餘按班次排通勤／帶氧／恢復
function planDays(start, n = 7, todayShift) {
  const gyms = strengthWorkouts();
  const gymDates = new Set(gyms.map(w => w.date));
  const days = [];
  for (let i = 0; i < n; i++) { const d = addDays(start, i); days.push({ date: d, shift: (i === 0 && todayShift) || rosterShift(d), kind: null }); }
  const picked = new Set();
  const near = d => [addDays(d, -1), d, addDays(d, 1)].some(x => gymDates.has(x) || picked.has(x));
  [...new Set(days.map(p => weekStart(p.date)))].forEach(wk => {
    let need = gymGoal(wk) - gyms.filter(w => weekStart(w.date) === wk).length;
    days.filter(p => weekStart(p.date) === wk && gymScore(p.shift) && !(S.days[p.date] || {}).restDay)
      .sort((a, b) => gymScore(a.shift) - gymScore(b.shift) || a.date.localeCompare(b.date))
      .forEach(p => { if (need > 0 && !near(p.date)) { picked.add(p.date); need--; } });
  });
  days.forEach(p => {
    if (gymDates.has(p.date)) p.kind = 'done';
    else if ((S.days[p.date] || {}).restDay) p.kind = 'restday';
    else if (picked.has(p.date)) p.kind = 'gym';
    else if (!p.shift) p.kind = null;
    else if (p.shift === 'night') p.kind = 'recovery';
    else if (commuteFeasible(p.shift, p.date)) p.kind = 'commute';
    else p.kind = 'cardio';
  });
  // 本週帶氧：按仲差幾多分鐘，平均分落淨低嘅帶氧日（gym 日收尾帶氧、通勤日都計埋）
  const wk = weekStart(today());
  const inWk = days.filter(p => weekStart(p.date) === wk);
  const slots = inWk.filter(p => p.kind === 'cardio');
  if (slots.length) {
    const gymC = (C.gymExtras.cardio.normal || {}).minutes || 15;
    const commC = C.commute ? C.commute.minutes.cycle : 0;
    const left = C.targets.cardioMinutes - weekStats(wk).cardio - inWk.filter(p => p.kind === 'gym').length * gymC - inWk.filter(p => p.kind === 'commute').length * commC;
    const per = left <= 0 ? 20 : Math.min(noMakeup(wk) ? 30 : 45, Math.max(20, Math.ceil(left / slots.length / 5) * 5));
    slots.forEach(p => { p.min = per; });
  }
  return days;
}
const PLAN_ICON = { gym: '🏋️', commute: '🚶', cardio: '🚲', recovery: '🌙', done: '✅', restday: '😌' };
function planText(p) {
  const T = timesFor(p.shift, p.date) || {};
  const st = toMin(T.start), e = toMin(T.end);
  if (p.kind === 'restday') return '唔做運動，休息一日（行路、通勤照計）';
  if (p.kind === 'done') return noGym() ? '已經做咗肌力訓練' : '已經做咗 gym';
  if (p.kind === 'gym' && noGym()) {
    const when = p.shift === 'rest' ? '任何時間' : WORK_SHIFTS.includes(p.shift) && st != null && st >= 660 ? `返工前 ${fmtMin(st - 120)}` : `放工返到屋企 ${e != null ? fmtMin(e + 60) : ''}`;
    return `屋企徒手肌力 3 輪（未有 gym 暫代）：${when}`;
  }
  if (p.kind === 'gym') {
    if (p.shift === 'rest') return rosterShift(addDays(p.date, -1)) === 'night' ? 'Gym：夜更後先瞓夠，下晝 3 點後先去' : 'Gym：上晝 10–12 點（人少）';
    if (WORK_SHIFTS.includes(p.shift) && st != null && st >= 660) return `Gym：返工前 ${fmtMin(st - 150)} 開始（做大約 75 分鐘）`;
    return `Gym：放工後 ${e != null ? fmtMin(e + 45) : ''} 左右`;
  }
  if (p.kind === 'commute' && C.commute) {
    const arrive = e + C.commute.minutes.walk;
    const dark = arrive > toMin(sunset(p.date)) + 20;
    return `${fmtMin(e)} 放工行／踩返屋企${dark ? `（日落 ${sunset(p.date)}，後半程會黑，帶燈）` : '（天黑前到）'}`;
  }
  if (p.kind === 'cardio') return p.shift === 'rest' ? `快行／踩單車 ${p.min || '30–45'} 分鐘` : C.commute ? `返工前快行／踩單車 ${p.min || 30} 分鐘（收工太夜唔行返屋企）` : `返工前或者放工後快行 ${p.min || 30} 分鐘`;
  if (p.kind === 'recovery') return '夜更：瞓醒行 15 分鐘 + 伸展，瞓覺優先';
  return '未入班表';
}
// 今日通勤判斷：放工時間 + 日落 + 天氣
function commuteAdvice(d, sh) {
  sh = sh || rosterShift(d) || ((S.days[d] || {}).checkin || {}).shift;
  if (!sh) return { ok: false, shift: null, lines: ['未知今日班次：答咗今日問答或者入咗班表，就會幫你判斷。'] };
  if (sh === 'night') return { ok: false, shift: sh, lines: ['夜更：今日唔建議行／跑返屋企，瞓覺優先。'] };
  if (!C.commute) return { ok: false, shift: sh, lines: [] };
  if (!WORK_SHIFTS.includes(sh)) return { ok: false, shift: sh, lines: ['今日唔使返工。想練通勤路線，可以揀涼爽時間試行一段。'] };
  const e = toMin(timesFor(sh, d).end);
  const wx = weatherState();
  const lines = [];
  let ok = true;
  if (wx.outdoorBad) { ok = false; lines.push('天氣唔適合（太熱或者有警告），今日搭車返，改做室內'); }
  if (!commuteFeasible(sh, d)) { ok = false; lines.push(`${fmtMin(e)} 先收工太夜，唔建議成程行返；可以落車後行一段 20 分鐘`); }
  else {
    const sun = sunset(d), walk = e + C.commute.minutes.walk;
    lines.push(walk > toMin(sun) + 20
      ? `${fmtMin(e)} 放工行返屋企大約 ${fmtMin(walk)} 到，日落 ${sun}：後半程會黑，著光色衫、帶燈，行行人路／單車徑`
      : `${fmtMin(e)} 放工行返屋企大約 ${fmtMin(walk)} 到，天黑前（日落 ${sun}）到屋企 ✅`);
    if (wx.runBad) lines.push('今日熱／濕，唔好跑，行或者踩單車');
  }
  if (wx.known) lines.push('天氣：' + wx.text);
  return { ok, shift: sh, lines };
}
// ---------- 同女朋友一齊郁：搵兩個人都得閒嘅時段 ----------
const gfShift = d => (S.gfRoster && S.gfRoster[d] && S.gfRoster[d].s) || null;
// 對方班次：有同步就用對方自己入嘅班表，冇就用手動填嘅
const partnerAuto = () => !!(PT.data && Object.keys(PT.data.roster || {}).length);
function partnerShift(d) {
  const r = PT.data && PT.data.roster && PT.data.roster[d];
  if (r && r.s) return { s: r.s, auto: true };
  const m = gfShift(d); return m ? { s: m, auto: false } : null;
}
function partnerTimes(x, d) {
  if (!x) return null;
  if (x.auto) { const T = (PT.data.shiftTimesEffective || {})[x.s]; if (!T || !T.start) return null; return { start: T.start, end: (T.endFri && pd(d).getDay() === 5) ? T.endFri : T.end }; }
  const g = C.gfShifts[x.s]; return g && g.start ? g : null;
}
const partnerShiftName = x => !x ? '' : x.auto ? ((PT.data.shiftNames || {})[x.s] || x.s) : ((C.gfShifts[x.s] || {}).name || x.s);
// 一日入面有咩時間唔得閒（分鐘區間），包括返工前後交通、通宵更前休息同之後瞓覺
function busyIntervals(cur, prev) {
  const G = C.together, out = [];
  const add = (t, isPrev) => {
    if (!t || !t.start || !t.end) return;
    const a = toMin(t.start), b = toMin(t.end), overnight = b <= a;
    if (isPrev) { if (overnight) out.push([0, b + G.sleepAfterNight]); return; }
    if (overnight) out.push([a - G.preNight, 1440]);
    else out.push([a - G.commuteBuffer, b + G.commuteBuffer]);
  };
  add(prev, true); add(cur, false);
  return out;
}
function freeIntervals(busy) {
  const [w0, w1] = C.together.window.map(toMin);
  let free = [[w0, w1]];
  busy.forEach(([a, b]) => { free = free.flatMap(([x, y]) => (b <= x || a >= y) ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q - p > 0)); });
  return free;
}
function togetherWindow(d) {
  const mine = rosterShift(d), hers = partnerShift(d);
  if (!S.profile.gfMode || !mine || !hers) return null;
  const myT = sh => (sh && sh !== 'rest' ? timesFor(sh, d) : null);
  const myPrev = rosterShift(addDays(d, -1));
  const a = freeIntervals(busyIntervals(myT(mine), myPrev && myPrev !== 'rest' ? timesFor(myPrev, addDays(d, -1)) : null));
  const b = freeIntervals(busyIntervals(partnerTimes(hers, d), partnerTimes(partnerShift(addDays(d, -1)), addDays(d, -1))));
  let best = null;
  a.forEach(([x, y]) => b.forEach(([p, q]) => { const s0 = Math.max(x, p), e0 = Math.min(y, q); if (e0 - s0 >= C.together.minMinutes && (!best || e0 - s0 > best[1] - best[0])) best = [s0, e0]; }));
  return best;
}
function togetherText(d) {
  const w = togetherWindow(d);
  if (!w) return '';
  return `👫 同${C.partner.name}都得閒 ${fmtMin(w[0])}–${fmtMin(w[1])}：${w[1] - w[0] >= 150 ? C.together.ideas.long : C.together.ideas.short}`;
}
const mapUrl = mode => !C.commute ? '' : `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(C.commute.origin)}&destination=${encodeURIComponent(S.profile.home || C.commute.homeDefault)}&travelmode=${mode}`;

// ---------- Apple Watch（經 iPhone「捷徑」拷貝 → 貼上，或者 Safari 網址 #h&…） ----------
const SHORTCUT_NAME = '健身數據';
const firstNum = v => { const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };
// 睡眠可能係秒、分鐘、小時，或者「7 小時 12 分」「7:12:00」
function sleepHours(v) {
  const t = String(v ?? '').replace(/,/g, '').trim();
  if (!t) return null;
  const hh = t.match(/(\d+(?:\.\d+)?)\s*(?:小時|hr|h)/i), mm = t.match(/(\d+(?:\.\d+)?)\s*(?:分|min)/i);
  if (hh || mm) return r1((hh ? parseFloat(hh[1]) : 0) + (mm ? parseFloat(mm[1]) / 60 : 0));
  const c = t.match(/^(\d+):(\d+)(?::(\d+))?$/);
  if (c) return r1(+c[1] + +c[2] / 60);
  const n = firstNum(t);
  if (n == null) return null;
  if (n > 1000) return r1(n / 3600);   // 秒
  if (n > 24) return r1(n / 60);       // 分鐘
  return r1(n);                        // 小時
}
function parseHealth(text) {
  const t = String(text || '').trim();
  const i = t.search(/(^|[&#:])steps=|(^|[&#:])sleep=|(^|[&#:])rhr=/);
  if (i < 0) return null;
  const q = new URLSearchParams(t.slice(i).replace(/^[&#:]/, ''));
  const out = {};
  const steps = firstNum(q.get('steps')); if (steps != null && steps >= 0 && steps < 200000) out.steps = Math.round(steps);
  const sl = sleepHours(q.get('sleep')); if (sl != null && sl > 0 && sl <= 20) out.sleep = sl;
  const rhr = firstNum(q.get('rhr')); if (rhr != null && rhr > 25 && rhr < 150) out.rhr = Math.round(rhr);
  const hrv = firstNum(q.get('hrv')); if (hrv != null && hrv > 0 && hrv < 300) out.hrv = Math.round(hrv);
  const kcal = firstNum(q.get('kcal')); if (kcal != null && kcal >= 0 && kcal < 10000) out.kcal = Math.round(kcal);
  const ex = firstNum(q.get('ex')); if (ex != null && ex >= 0 && ex < 1440) out.ex = Math.round(ex);
  const km = firstNum(q.get('km')); if (km != null && km >= 0 && km < 200) out.km = r1(km);
  return Object.keys(out).length ? out : null;
}
function importHealth(h) {
  const x = day();
  if (h.steps != null) { x.steps = Math.max(x.steps || 0, h.steps); touch(x, 'steps'); }
  if (h.sleep != null) { x.sleepH = h.sleep; touch(x, 'sleepH'); }
  const keep = {};
  ['rhr', 'hrv', 'kcal', 'ex', 'km', 'sleep'].forEach(k => { if (h[k] != null) keep[k] = h[k]; });
  x.health = Object.assign({}, x.health || {}, keep, { at: Date.now() });
  save(); render();
  toast('⌚ 已讀取：' + [h.steps != null && `步數 ${h.steps}`, h.sleep != null && `瞓 ${h.sleep}h`, h.rhr != null && `靜止心率 ${h.rhr}`].filter(Boolean).join('、'));
}
// 同之前 14 日比較：靜止心率高咗、HRV 低咗 = 恢復一般
function recoveryHint(d = today()) {
  const h = (S.days[d] || {}).health;
  if (!h) return null;
  const past = [];
  for (let i = 1; i <= 14; i++) { const v = (S.days[addDays(d, -i)] || {}).health; if (v) past.push(v); }
  const base = k => { const a = past.map(v => v[k]).filter(v => v != null); return a.length >= 5 ? avg(a) : null; };
  const bR = base('rhr'), bH = base('hrv');
  const msgs = [];
  if (h.rhr != null && bR != null && h.rhr >= bR + 7) msgs.push(`靜止心率 ${h.rhr}（平時大約 ${Math.round(bR)}）`);
  if (h.hrv != null && bH != null && h.hrv <= bH * 0.75) msgs.push(`HRV ${h.hrv}（平時大約 ${Math.round(bH)}）`);
  return msgs.length ? `⌚ 手錶顯示今日恢復一般：${msgs.join('、')}。可以做輕啲，或者改做恢復模式。` : null;
}

// ---------- 推薦引擎 ----------
function recommend(ci) {
  const t = today();
  const wx = weatherState();
  const ph = phase();
  const ws = weekStats(weekStart(t));
  const sw = strengthWorkouts();
  const lg = noGym() ? (sw[sw.length - 1] || null) : lastGym();
  const daysSinceGym = lg ? diffDays(lg.date, t) : null;
  const shiftTip = C.shifts[ci.shift] ? C.shifts[ci.shift].tip : '';
  const why = [];
  const extra = [];
  const minimum = '最低版本：行 10 分鐘 + 伸展 5 分鐘。做咗就算贏，唔使完美。';
  const doneToday = S.workouts.some(w => w.date === t && GYM_TYPES.concat('home').includes(w.type));
  if (ci.pain !== 'none') extra.push(C.painAdvice[ci.pain]);
  if (recoveryHint(t)) extra.push(recoveryHint(t));

  if (ci.shift === 'sick') return { kind: 'rest', icon: '🛌', title: '今日休息', summary: '病咗就休息、飲水、瞓覺。好返之後用「回歸訓練」慢慢返嚟。', why: ['身體恢復比 streak 重要'], extra, minimum: '今日嘅最低版本：飲夠水、早啲瞓。' };
  if (ci.shift === 'travel') return { kind: 'cardio', cardioKind: 'walk', minutes: 30, icon: '🧳', title: '旅行：行路就係運動', summary: '旅行行嘅路全部可以記做活動分鐘。返嚟之後照常繼續計劃，唔使內疚。', why: [shiftTip], extra, minimum };
  if (S.days[t] && S.days[t].restDay && !doneToday) return { kind: 'restday', icon: '😌', title: '今日唔做運動（休息）', summary: '休息都係計劃嘅一部分。行路、通勤照樣記錄，照樣計入步數同帶氧。', why: ['你揀咗今日休息'], extra: [], minimum: '' };
  if (doneToday) return { kind: 'done', icon: '✅', title: '今日已經練咗！', summary: '做得好。今日剩低嘅可以輕鬆行 10–20 分鐘、飲夠水、早啲瞓。', why: [], extra, minimum: '' };
  if (ci.shift === 'night') return { kind: 'recovery', icon: '🌙', title: C.recovery.name, summary: '夜更前後唔做重訓。行 15–20 分鐘再伸展，之後優先瞓覺。', why: [shiftTip], extra, minimum: '最低版本：伸展 5 分鐘就去瞓。' };
  if (ci.energy === 'low' || ci.sleepQ === 'bad') return { kind: 'recovery', icon: '🔋', title: C.recovery.name, summary: '今日精神或者睡眠唔夠好，做輕鬆版就得，聽日再嚟過。', why: [ci.energy === 'low' ? '你話今日好攰' : '尋晚瞓得唔好'], extra, minimum: '最低版本：伸展 5 分鐘。' };

  const gymYesterday = lg && daysSinceGym === 1;
  const isReturn = !noGym() && lg && daysSinceGym >= C.rules.returnAfterDays;
  const tmpl = nextTemplate();
  if (togetherText(t)) extra.push(togetherText(t));
  if (C.commute && WORK_SHIFTS.includes(ci.shift) && ci.energy !== 'low') {
    const cm = commuteAdvice(t, ci.shift);
    if (cm.ok) extra.push(`放工可以行／踩單車返屋企（${C.rules.commuteKm} km）：${cm.lines[0]}。記得喺「活動」記錄。`);
  }
  if (wx.known) why.push('天氣：' + wx.text);

  const cardio = (kind, mins, reason) => {
    let k = kind;
    if (k === 'run' && wx.runBad) { k = 'cycle'; why.push('天氣熱／濕，跑步改踩單車或者快行'); }
    if (wx.outdoorBad && ['walk', 'cycle', 'run', 'hike'].includes(k)) {
      if (!noGym()) return { kind: 'cardio', cardioKind: 'cycle', minutes: mins, icon: '🚲', title: `chocoZAP 室內帶氧 ${mins} 分鐘`, summary: '天氣唔適合戶外：去 chocoZAP 踩單車、行斜坡跑步機或者太空漫步機（對膝頭最輕鬆），中等強度：微微喘氣、仲講到嘢。', why: why.concat(reason || []), extra, minimum: '最低版本：踩 15 分鐘。' };
      return { kind: 'home', icon: '🏠', title: C.homeCircuit.name, summary: '天氣唔適合戶外，改做屋企循環。', why: why.concat(reason || []), extra, minimum: '最低版本：做 1 輪循環。' };
    }
    const label = { walk: '快行', cycle: '踩單車', run: '跑行交替', hike: '行山' }[k] || '快行';
    return { kind: 'cardio', cardioKind: k, minutes: mins, icon: k === 'cycle' ? '🚲' : '🚶', title: `${label} ${mins} 分鐘`, summary: `中等強度：微微喘氣、仲講到嘢。${ci.shift === 'rest' ? '' : shiftTip}`, why: why.concat(reason || []), extra, minimum };
  };
  const A = adj();
  const gym = (reason, short) => {
    if (noGym()) return { kind: 'home', icon: '🏠', title: C.homeCircuit.name + '（代替 gym）', summary: '未入 gym 之前，用徒手肌力保持習慣：' + C.homeCircuit.note,
      why: why.concat(reason, '設定咗「未有 gym 會籍」'), extra: extra.concat('想郁多啲：做完再行 20 分鐘，或者揀踩單車／行山做帶氧。入咗 gym 會籍之後，去 ⚙︎ 設定熄咗「未有 gym」。'), minimum: '最低版本：做 1 輪。' };
    const shortByCoach = !short && !!A.shortDefault;
    short = short || shortByCoach;
    const mode = isReturn ? 'return' : (short ? 'short' : 'normal');
    const r = [reason];
    if (isReturn) r.push(`隔咗 ${daysSinceGym} 日冇做 gym，今次用較輕嘅「回歸訓練」`);
    if (short) r.push(shortByCoach ? '教練調整：預設做 30 分鐘精簡版（頭 4 個動作）' : '時間得 30 分鐘：做精簡版（頭 4 個動作）');
    return { kind: 'gym', template: tmpl, mode, icon: '🏋️', title: (isReturn ? '回歸訓練：' : '') + C.workouts[tmpl].name,
             summary: `${C.phases[ph].note} ${shiftTip}`, why: why.concat(r),
             extra: extra.concat(C.gymExtras.homeCore, ((curGym() || {}).id === 'chocozap-taiwo' ? 'chocoZAP 太和：平日上晝同下晝通常較少人，盡量避開放工 6–9 點。' : '') + '第一次用部機，記得先用輕重量試。'),
             minimum: '最低版本：每個動作做 1 組，20 分鐘搞掂。' };
  };

  if (ci.time <= 15) {
    if (ci.pref === 'home' || wx.outdoorBad) return { kind: 'home', icon: '🏠', title: '屋企 10 分鐘', summary: '屋企循環做 2 輪就得。', why: why.concat('時間得 15 分鐘'), extra, minimum: '最低版本：做 1 輪。' };
    return cardio('walk', 15, '時間得 15 分鐘，行一圈都有用');
  }
  if (gymYesterday && (C.rotation || ci.pref !== 'home')) return cardio(ci.pref === 'cycle' ? 'cycle' : 'walk', Math.min(ci.time, 45), '琴日先做完 gym，今日畀肌肉恢復');
  if (ci.pref === 'walk') return cardio('walk', Math.min(ci.time, 45), '你今日想行路');
  if (ci.pref === 'cycle') return cardio('cycle', Math.min(ci.time, 45), '你今日想踩單車');
  if (ci.pref === 'home' && C.rotation && homeGym()?.eq.dumbbells && !noGym()) {
    return { ...gym('今日揀咗屋企訓練', ci.time <= 30), homeOnly: true, icon: '🏠', extra };
  }
  if (ci.pref === 'home') return { kind: 'home', icon: '🏠', title: C.homeCircuit.name, summary: C.homeCircuit.note, why: why.concat('你今日想喺屋企做'), extra, minimum: '最低版本：做 1 輪。' };
  if (ci.pref === 'sport') {
    if (S.profile.gfMode) return { kind: 'cardio', cardioKind: 'hike', minutes: Math.min(ci.time, 60), icon: '👫', title: `同${C.partner.name}一齊郁`, summary: '可以一齊行山（例如大埔滘自然護理區）、沿海濱行或者一齊去 gym。', why: why.concat('一齊做運動模式開咗'), extra, minimum };
    return cardio('hike', Math.min(ci.time, 60), '你今日想做戶外運動');
  }
  if (ci.pref === 'gym') {
    if (ws.gym >= gymGoal(weekStart(t))) return cardio('walk', Math.min(ci.time, 45), `本週已經做咗 ${ws.gym} 次 gym，夠晒！今日做帶氧`);
    return gym('你今日想去 gym', ci.time < 45);
  }
  // 「你幫我揀」
  if (A.shiftPref[ci.shift] === 'cardio') return cardio('walk', Math.min(ci.time, 45), `教練調整：${C.shifts[ci.shift].name}日你通常去唔到 gym，改做帶氧`);
  if (hasRoster() && C.shifts[ci.shift] && ROSTER_SHIFTS[ci.shift]) {
    const plan = planDays(t, 7, ci.shift);
    if (plan[0].kind === 'gym' && ci.time >= 30 && ws.gym < gymGoal(weekStart(t))) return gym('班表計劃：今日係 gym 日', ci.time < 45);
    if (plan[0].kind !== 'gym') {
      const later = plan.slice(1).filter(p => p.kind === 'gym' && weekStart(p.date) === weekStart(t));
      if (later.length && ws.gym + later.length >= C.targets.gymMin) {
        return cardio('walk', Math.min(ci.time, 45), `班表計劃：本週 gym 排咗喺 ${later.map(p => shortDate(p.date)).join('、')}，今日做帶氧`);
      }
    }
  }
  if (ws.gym < gymGoal(weekStart(t)) && ci.time >= 30) {
    const reason = ws.gym < C.targets.gymMin ? `本週做咗 ${ws.gym}/${C.targets.gymMin} 次 gym` : `本週已達最低目標，第 ${ws.gym + 1} 次係加分`;
    if (ws.gym >= C.targets.gymMin && ws.cardio < C.targets.cardioMinutes) return cardio('walk', Math.min(ci.time, 45), `gym 已達標（${ws.gym} 次），帶氧仲差 ${C.targets.cardioMinutes - ws.cardio} 分鐘`);
    return gym(reason, ci.time < 45);
  }
  if (ws.cardio < C.targets.cardioMinutes) return cardio('walk', Math.min(ci.time, 45), `本週帶氧 ${ws.cardio}/${C.targets.cardioMinutes} 分鐘`);
  return cardio('walk', 20, '本週目標都達到晒，今日輕鬆行就好');
}

// ---------- 畫面 ----------
function render() {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === ({ library: 'train', stats: 'progress' }[UI.tab] || UI.tab)));
  movePill();
  $('#topTitle').textContent = S.profile.nickname ? `${S.profile.nickname}'s 健身教練` : '健身教練';
  const sb = $('#switchBtn'); if (sb) sb.textContent = `⇄ ${partnerNick()}`;
  setSync();
  $('#topSub').textContent = `${fmtDate(today())} · 第 ${weekNo()} 週 · 第 ${phase()} 階段`;
  const views = { today: vToday, train: vTrain, library: vLibrary, activity: vActivity, progress: vProgress, food: vFood, partner: vPartner, stats: vStats };
  $('#app').innerHTML = views[UI.tab]();
  if (UI.tab === 'progress') fillPhotos();
  if (UI.tab === 'library') filterLibrary();
  if (UI.tab === 'food') fillMeals();
}

const opts = (name, map, cur) => `<div class="opts">${Object.entries(map).map(([k, v]) =>
  `<button class="opt ${String(cur) === String(k) ? 'on' : ''}" data-act="pick" data-name="${name}" data-v="${k}">${v}</button>`).join('')}</div>`;

// ---------- 👫 對方頁（只讀） ----------
// 對方暱稱：先睇同一部機另一個頁面，再睇同步落嚟嘅資料
function partnerNick() {
  try { const o = JSON.parse(localStorage.getItem(SFX ? 'fc_v1' : 'fc_v1_her') || '{}'); if (o.profile && o.profile.nickname) return o.profile.nickname; } catch (e) {}
  return (PT.data && PT.data.nickname) || C.partner.name;
}
const partnerUrl = () => { try { return new URL(C.partner.url, location.href).href.split('#')[0]; } catch (e) { return C.partner.url; } };
// 用對方資料計每週數字（暫時換 S，計完即刻換返）
function withData(d, fn) { const keep = S; S = Object.assign(blank(), { workouts: d.workouts || [], activities: d.activities || [], days: d.days || {}, body: d.body || [] }); try { return fn(); } finally { S = keep; } }
function vPartner() {
  const P = PT.data, nm = C.partner.name;
  if (!syncReady()) return `<div class="card"><h2>👫 ${esc(nm)}</h2><p class="small">要先喺 ⚙︎ 設定連接「多裝置同步」，先讀到${esc(nm)}嘅紀錄。</p></div>`;
  if (Date.now() - (PT.at || 0) > 30000) setTimeout(() => fetchPartner(true), 0);
  if (!P) return `<div class="card"><h2>👫 ${esc(nm)}</h2><p class="small">${PT.missing ? `${esc(nm)}未開始用（或者未連接同步）。喺 ⚙︎ 設定複製連結俾對方。` : PT.error ? '⚠️ ' + esc(PT.error) : '讀取緊…'}</p><button class="btn sm ghost" data-act="refreshPartner">重新讀取</button></div>`;
  const ws = weekStart(today());
  const me = weekStats(ws), them = withData(P, () => weekStats(ws));
  const inW = d => d >= ws && d <= addDays(ws, 6);
  const tog = arr => new Set(arr.filter(x => x.together && inW(x.date)).map(x => x.date)).size; // 計日數，gym + 帶氧同一日只計一次
  const row = (l, a, b) => `<tr><td>${l}</td><td>${a ?? '–'}</td><td>${b ?? '–'}</td></tr>`;
  const who = esc(P.nickname || nm);
  const from = addDays(today(), -6);
  const items = [
    ...P.workouts.filter(w => w.date >= from).map(w => ({ date: w.date, at: w.at || 0, html: `🏋️ ${esc(w.name || workoutName(w))}${w.together ? ' 👫' : ''}<div class="small muted">${(w.exercises || []).filter(e => e.sets.some(s => s.done)).map(e => `${esc((C.exercises[e.key] || {}).name || e.key)} ${e.sets.filter(s => s.done).map(s => (s.w != null ? s.w + 'kg×' : '') + (s.r ?? '')).join(', ')}`).join('<br>')}</div>` })),
    ...P.activities.filter(a => a.date >= from).map(a => ({ date: a.date, at: a.at || 0, html: `${ACT_KINDS[a.kind] || a.kind} ${a.minutes} 分鐘${a.together ? ' 👫' : ''}<div class="small muted">${esc(INTENSITY[a.intensity] || '')}${a.note ? ' · ' + esc(a.note) : ''}</div>` })),
    ...Object.entries(P.days || {}).filter(([d, x]) => d >= from && x.restDay).map(([d]) => ({ date: d, at: 0, html: '😌 休息日（唔做運動）' }))
  ].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
  const shiftOf = d => { const x = partnerShift(d); return x ? partnerShiftName(x) : ''; };
  const plan = (P.plan7 || []).filter(p => p.date >= today());
  return `<div class="card"><div class="row between"><h2>👫 本週：我 vs ${who}</h2><button class="btn sm ghost" data-act="refreshPartner">↻</button></div>
    <table class="tbl" style="width:100%"><tr><th></th><th>我</th><th>${who}</th></tr>
    ${row('Gym', me.gym, them.gym)}${row('帶氧分鐘', me.cardio, them.cardio)}${row('平均步數', me.avgSteps, them.avgSteps)}${row('平均瞓', me.avgSleep, them.avgSleep)}${row('記錄日數', me.logDays, them.logDays)}${row('👫 一齊做（日）', tog(S.workouts.concat(S.activities)), tog(P.workouts.concat(P.activities)))}</table>
    <p class="small muted">${who}上次同步：${P.syncAt ? esc(P.syncAt.slice(5, 16).replace('T', ' ')) : '–'}。只可以睇，改唔到對方紀錄。</p></div>
    <div class="card"><h2>最近 7 日（${who}）</h2>${items.length ? items.map(x => `<div class="list-item"><div><b>${fmtDate(x.date)}</b> ${x.html}</div></div>`).join('') : '<p class="muted small">呢 7 日未有紀錄。</p>'}</div>
    <div class="card"><h2>👫 兩個人嘅未來 7 日</h2>${Array.from({ length: 7 }, (_, i) => addDays(today(), i)).map(d => { const pp = plan.find(p => p.date === d); const tw = togetherText(d);
      return `<div class="list-item"><div><b>${shortDate(d)} ${WD[pd(d).getDay()]}</b> <span class="small">我：${esc(rosterShift(d) ? (C.shifts[rosterShift(d)] || {}).name || '' : '–')} · ${who}：${esc(shiftOf(d) || '–')}</span>
        ${pp && pp.text ? `<div class="small muted">${who}：${esc(pp.text)}</div>` : ''}${tw ? `<div class="small">${esc(tw)}</div>` : ''}</div></div>`; }).join('')}</div>`;
}
function vOnboard() {
  return `<div class="card hero">
    <div class="big">你嘅目標唔係急住減重，而係建立每週 2–3 次穩定運動。</div>
    <p class="muted">先填幾樣基本資料（只會存喺你部手機）。</p>
    ${syncReady() ? '<p class="small">☁️ 已連接同步：如果之前用過，紀錄會自動讀返落嚟，等幾秒就得，唔使再填。</p>' : ''}
    <label class="f">暱稱（可以唔填）<input id="obName" maxlength="20"></label>
    <div class="grid2">
      <label class="f">身高 cm<input id="obH" type="number" inputmode="decimal"></label>
      <label class="f">而家體重 kg<input id="obW" type="number" inputmode="decimal" step="0.1"></label>
    </div>
    <label class="f">開始日期<input id="obStart" type="date" value="${today()}"></label>
    <label class="row f"><input type="checkbox" id="obGf" ${USER === 'me' ? '' : 'checked'}> ${C.partner.name}有時會一齊做運動</label>
    ${C.goalText ? `<p class="small">${esc(C.goalText)}</p>` : ''}
    <button class="btn block" data-act="onboard">開始</button>
    <p class="small muted" style="margin-top:10px">已經喺另一部機用緊？先撳右上角 ⚙︎ →「多裝置同步」連接，紀錄會自動搬過嚟。</p>
  </div>`;
}

function vCheckin(ci) {
  ci = ci || {};
  const rs = rosterShift(today());
  const d = UI.draft || (UI.draft = Object.assign({ shift: rs || '', energy: 'normal', sleepQ: 'ok', pain: 'none', time: 45, pref: 'any' }, ci));
  return `<div class="card">
    <h2>今日 30 秒問答</h2>
    <button class="btn block ghost" data-act="toggleRestDay" style="margin-bottom:6px">😌 今日休息／有事，唔做運動</button>
    <div class="q"><div class="q-label">1. 今日班次${rs && d.shift === rs ? ' <span class="chip ok">已跟班表填好</span>' : ''}</div>${opts('shift', Object.fromEntries(Object.entries(C.shifts).map(([k, v]) => [k, v.name])), d.shift)}</div>
    <div class="q"><div class="q-label">2. 精神</div>${opts('energy', { low: '好攰', normal: '普通', high: '好有精神' }, d.energy)}</div>
    <div class="q"><div class="q-label">3. 尋晚瞓得點</div>${opts('sleepQ', { bad: '差', ok: '一般', good: '好' }, d.sleepQ)}</div>
    <div class="q"><div class="q-label">4. 有冇邊度痛</div>${opts('pain', PAIN, d.pain)}</div>
    <div class="q"><div class="q-label">5. 有幾多時間</div>${opts('time', { 15: '15 分', 30: '30 分', 45: '45 分', 60: '60 分+' }, d.time)}</div>
    <div class="q"><div class="q-label">6. 今日想做咩</div>${opts('pref', { any: '你幫我揀', gym: 'Gym', walk: '行路', cycle: '踩單車', home: '屋企', sport: S.profile.gfMode ? '行山／一齊郁' : '行山／戶外' }, d.pref)}</div>
    <button class="btn block" data-act="submitCheckin">話我知今日做咩</button>
  </div>`;
}

// 返工日可以踩單車返屋企，再去 gym 做精簡版（琴日做過 gym 就唔提供）
function commuteGymBtn(rec) {
  const ci = day().checkin;
  if (!ci || noGym() || !C.commute || !WORK_SHIFTS.includes(ci.shift) || ci.energy === 'low') return '';
  if (!commuteAdvice(today(), ci.shift).ok) return '';
  const lg = lastGym();
  if (lg && diffDays(lg.date, today()) === 1) return '';
  const t = rec.template || nextTemplate();
  return `<div style="height:8px"></div><button class="btn block ghost" data-act="startGym" data-t="${t}" data-mode="commute">🚲 踩返屋企 ＋ 精簡 gym（4 個動作）</button>
    <p class="small muted">踩單車當熱身同帶氧，到 gym 直接做頭 4 個器械動作，大約 25 分鐘。</p>`;
}
function vRec(rec) {
  let body = '';
  if (rec.kind === 'gym') {
    const pain = (day().checkin || {}).pain;
    let list = C.workouts[rec.template].exercises.filter(s => !adj().skip[s.key]);
    if (rec.mode === 'short' || rec.mode === 'commute') list = list.slice(0, 4);
    const rows = rec.mode === 'commute' ? planItems(list, pain) : placedItems(list, pain, rec.homeOnly ? 100 : splitPct());
    body = `${rec.homeOnly ? '<b>🏠 全部喺屋企</b>' : gymBar() + splitBox(rec.mode)}<ul class="clean">${rows.map(({ s, key, from, gymFrom, place }) => {
      if (!key) return `<li class="muted"><s>${esc(C.exercises[gymFrom || s.key].name)}</s>（${gymFrom ? '冇機' : '今日'}略過）</li>`;
      const sets = setsFor(s, rec.template, rec.mode);
      const rp = repsOf(s, key);
      return `<li>${exLink(key, esc(C.exercises[key].name))} <span class="muted">${sets} × ${rp[0]}–${rp[1]}${C.exercises[key].unit === 'sec' ? ' 秒' : ''}</span>${from ? ' <span class="chip warn">替代</span>' : ''}${gymFromChip(gymFrom)}${placeChip(place)}</li>`;
    }).join('')}</ul>
    ${(() => { const home = rows.some(it => it.place === 'home');
      const c = home ? null : gymCardio(rec.mode); const mins = gymMinutes(list.filter(s => resolveEx(s.key, pain).key).map(s => ({ key: s.key, n: setsFor(s, rec.template, rec.mode) })), c);
      if (home) return `<p class="small">預計約 ${mins} 分鐘，另計路程。跟地點順序做，最後先完成訓練。</p>`;
      return `<p class="small">🔥 熱身 ${C.gymExtras.warmup.minutes} 分鐘 → 🏋️ 器械 → 🏃 ${esc(c.title)}</p><p class="small muted">預計大約 ${mins} 分鐘</p>`; })()}
    <button class="btn block" data-act="startGym" data-t="${rec.template}" data-mode="${rec.mode}" data-home="${!!rec.homeOnly}">開始訓練</button>${rec.homeOnly ? '' : commuteGymBtn(rec)}`;
  } else if (rec.kind === 'cardio') {
    body = `<button class="btn block" data-act="logAct" data-kind="${rec.cardioKind}" data-min="${rec.minutes}">做完，記錄 ${rec.minutes} 分鐘</button>${commuteGymBtn(rec)}`;
  } else if (rec.kind === 'recovery') {
    body = `<ul class="clean">${C.recovery.steps.map((s, i) => `<li>${exLink(C.recovery.keys[i], esc(s))}</li>`).join('')}</ul>
    <button class="btn block" data-act="logRecovery">完成恢復</button>`;
  } else if (rec.kind === 'home') {
    body = `<ul class="clean">${C.homeCircuit.steps.map((s, i) => `<li>${exLink(C.homeCircuit.keys[i], esc(s))}</li>`).join('')}</ul><p class="small muted">${esc(C.homeCircuit.note)}</p>
    <button class="btn block" data-act="logHome">做完，記錄</button>`;
  } else if (rec.kind === 'restday') {
    body = '<button class="btn sm ghost" data-act="toggleRestDay">取消（今日都做運動）</button>';
  } else if (rec.kind === 'cardio' || rec.kind === 'done') {
    body = '';
  }
  return `<div class="card hero">
    <div class="muted small">今日建議（只有一個）</div>
    <div class="big">${rec.icon} ${esc(rec.title)}</div>
    <p>${esc(rec.summary)}</p>
    ${rec.why.filter(Boolean).length ? `<p class="small muted">原因：${rec.why.filter(Boolean).map(esc).join('；')}</p>` : ''}
    ${body}
    ${rec.minimum ? `<p class="small" style="margin-top:10px">🪫 ${esc(rec.minimum)}</p>` : ''}
    ${rec.extra.length ? `<details><summary class="small">📌 提示（${rec.extra.length}）</summary><ul class="clean small muted">${rec.extra.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
    <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-act="editCheckin">改答案</button><button class="btn sm ghost" data-act="aiOpen">🤖 問 AI</button></div>
  </div>`;
}

function vToday() {
  if (!S.profile.onboarded) return vOnboard();
  const x = day();
  const auto = autoChecks();
  const ws = weekStats(weekStart(today()));
  const items = [
    ['water', '💧', '飲水', `${r1(x.waterMl / 1000)}/${waterTarget() / 1000}L`],
    ['protein', '🍳', '蛋白質', `${x.protein}/3 餐`],
    ['veg', '🥦', '蔬菜', ''],
    ['steps', '👟', '步數', x.steps != null ? x.steps : `${C.targets.stepsLow}+`],
    ['workout', '🏋️', '運動', ''],
    ['sleep', '😴', '瞓覺', x.sleepH != null ? `${x.sleepH} 小時` : `${C.targets.sleepHours}h+`]
  ];
  let review = '';
  const lastWs = addDays(weekStart(today()), -7);
  if (S.reviewSeen !== lastWs && S.workouts.concat(S.activities).some(a => a.date < weekStart(today()))) {
    const w = weekStats(lastWs);
    review = `<div class="card"><h2>📅 上週回顧</h2>
      <p>Gym ${w.gym} 次 · 帶氧 ${w.cardio} 分鐘 · 記錄 ${w.logDays} 日${w.avgSleep != null ? ` · 平均瞓 ${w.avgSleep}h` : ''}</p>
      <p><b>下週重點：</b>${esc(weekFocus(w))}</p>
      <button class="btn sm ghost" data-act="seenReview" data-w="${lastWs}">收到</button></div>`;
  }
  const ci = x.checkin;
  let main, form = false;
  if (x.restDay && !UI.editCheckin) main = vRec(recommend(ci || { shift: rosterShift(today()) || 'rest', energy: 'normal', sleepQ: 'ok', pain: 'none', time: 45, pref: 'any' }));
  else if (!ci || UI.editCheckin) { main = vCheckin(ci); form = true; }
  else {
    const rec = recommend(ci);
    // 記低今日建議咗咩，之後用嚟分析「建議咗但做唔到」嘅情況
    if (rec.kind !== 'done' && x.rec !== rec.kind) { x.rec = rec.kind; save(); }
    main = vRec(rec);
  }
  const ins = insights().filter(i => i.level !== 'info').slice(0, 1);
  const insCard = ins.length ? `<div class="card"><div class="row between"><h2>🧠 教練觀察</h2><button class="btn sm ghost" data-tab="progress">睇全部</button></div>${ins.map(insightHtml).join('')}</div>` : '';
  let safety = '';
  if (syncReady() && SY.lastError) safety = `<div class="card"><b>☁️ 同步有問題</b><p class="small muted">${esc(SY.lastError)}。紀錄仍然安全存喺呢部機。</p><button class="btn sm ghost" data-act="openSettings">去設定</button></div>`;
  else if (!syncReady() && (S.workouts.length || S.activities.length) && (!S.lastBackup || diffDays(S.lastBackup, today()) >= 7)) safety = `<div class="card"><b>💾 一個禮拜冇備份</b><p class="small muted">未開同步：撳一下備份就得。</p><div class="row"><button class="btn sm" data-act="backupNow">一撳備份</button><button class="btn sm ghost" data-act="openSettings">設定同步</button></div></div>`;
  // 「今日做咩」得一張：Claude 計劃 > 有計劃嘅 AI 每日檢討 > App 建議；其餘收埋
  const cc = claudeCard(), dc = dailyCard(), de = (S.aiLog || []).filter(a => a.type === 'daily' && a.date === today()).pop();
  let top, rest;
  if (form) { top = main + (cc || dc); rest = cc ? dc : ''; }
  else if (cc) { top = cc; rest = dc + main; }
  else if (de && de.plan) { top = dc; rest = main; }
  else { top = main; rest = dc; }
  const more = rest ? `<details style="margin:-4px 0 12px"><summary>💡 其他建議</summary>${rest}</details>` : '';
  return `${review}${safety}${top}${more}${soreCard()}${insCard}${vPlanCard()}
  <div class="card">
    <h2>今日記錄</h2>
    <div class="checks">${items.map(([k, ic, l, sub]) => {
      const on = x.check[k] || auto[k];
      return `<button class="check ${on ? 'on' : ''}" data-act="toggleCheck" data-k="${k}"><span class="ic">${ic}</span>${l}<span class="sub">${esc(sub)}</span></button>`;
    }).join('')}</div>
    <div class="grid2" style="margin-top:10px">
      <label class="f">今日步數<input type="number" inputmode="numeric" data-field="steps" value="${x.steps ?? ''}" placeholder="例如 7000"></label>
      <label class="f">尋晚瞓咗（小時）<input type="number" inputmode="decimal" step="0.5" data-field="sleepH" value="${x.sleepH ?? ''}" placeholder="例如 7"></label>
    </div>
    <div class="small muted" style="margin:10px 0 6px">快速記錄（綠色 = 已記錄，再撳取消）</div>
    <div class="quick">${quickBtns().map(([q, label, extra]) => { const on = quickOn(q);
      return `<button class="btn ${on ? '' : 'ghost'}" data-act="quickToggle" data-q="${q}" ${extra || ''}>${on ? '✓ ' : ''}${label}</button>`; }).join('')}
      <button class="btn ${x.restDay ? '' : 'ghost'}" data-act="toggleRestDay" style="grid-column:1/-1">${x.restDay ? '✓ 今日休息（撳取消）' : '😌 今日唔做運動'}</button>
    </div>
    ${vWatchCard(x)}
  </div>
  <div class="card">
    <h2>本週</h2>
    ${progressLine('Gym', ws.gym, C.targets.gymMin, `次（理想 ${C.targets.gymIdeal}）`)}
    ${progressLine('帶氧', ws.cardio, C.targets.cardioMinutes, '分鐘')}
    ${progressLine('有記錄', ws.logDays, C.targets.logDaysPerWeek, '日')}
  </div>`;
}
// ---------- 快速記錄：撳一下記低，綠色 = 已記錄，再撳就取消 ----------
const quickBtns = () => [
  ['gym', '✅ Gym 做完'], ['walk', '🚶 行咗路', 'data-kind="walk" data-min="30"'],
  C.commute ? ['commute', '🚲 踩單車返工／放工', 'data-kind="cycle" data-min="30" data-commute="1"'] : ['commute', '🚶 行路返工／放工', 'data-kind="walk" data-min="20" data-commute="1"'],
  C.commute ? ['walkHome', '🏠 行返屋企', `data-kind="walk" data-min="105" data-km="${C.rules.commuteKm}" data-commute="1"`] : ['walkHome', '⛰️ 行山', 'data-kind="hike" data-min="60"']
];
function quickOn(q, d = today()) {
  if (q === 'gym') return S.workouts.some(w => w.date === d && w.quick);
  if (q === 'water' || q === 'sleep') return ((S.days[d] || {}).qk || {})[q] !== undefined;
  return S.activities.some(a => a.date === d && a.q === q);
}
function vPlanCard() {
  if (!hasRoster()) return `<div class="card"><div class="row between"><h2>📅 班表</h2><button class="btn sm" data-act="openRoster">輸入班表</button></div>
    <p class="small muted">入咗班表，App 會預早排好邊日去 gym。</p></div>`;
  const plan = planDays(today(), 7);
  return `<div class="card"><div class="row between"><h2>📅 未來 7 日</h2><button class="btn sm ghost" data-act="openRoster">改班表</button></div>
    ${replanBox(plan)}
    ${plan.map((p, i) => `<div class="list-item"><div class="grow"><b>${i === 0 ? '今日' : shortDate(p.date)}（${WD[pd(p.date).getDay()]}）</b> <span class="chip">${p.shift ? esc(shiftLabel(p.shift, p.date)) : '未入班'}</span>
      <div class="small ${p.kind === 'gym' ? '' : 'muted'}">${p.kind === 'gym' && noGym() ? '🏠' : (PLAN_ICON[p.kind] || '·')} ${esc(planText(p))}</div>${togetherText(p.date) ? `<div class="small" style="color:var(--blue)">${esc(togetherText(p.date))}</div>` : ''}</div>
      ${p.kind === 'done' ? '' : `<button class="btn sm ${p.kind === 'restday' ? '' : 'ghost'}" data-act="toggleRestDay" data-d="${p.date}" aria-label="唔做運動">😌</button>`}</div>`).join('')}
    <p class="small muted">撳 😌 = 嗰日唔做運動，gym 日會自動搬。</p>
</div>`;
}
// 本週有休息日（或者揀咗唔使補）：話你知計劃點樣改咗
function replanBox(plan) {
  const wk = weekStart(today()), we = addDays(wk, 6);
  const rests = Object.keys(S.days).filter(d => d >= wk && d <= we && S.days[d].restDay).length;
  if (!rests && !noMakeup(wk)) return '';
  const ws = weekStats(wk), goal = gymGoal(wk);
  const left = plan.filter(p => weekStart(p.date) === wk && p.kind === 'gym');
  const reach = ws.gym + left.length;
  const lines = [`本週休息咗 ${rests} 日。gym 做咗 ${ws.gym} 次${left.length ? `，仲排咗 ${left.map(p => `${shortDate(p.date)}（${WD[pd(p.date).getDay()]}）`).join('、')}` : ''}。`];
  if (reach < goal) lines.push(reach >= C.targets.gymMin ? `本週排唔落 ${goal} 次，做到 ${reach} 次已經達標，冇問題 😌` : '本週淨低嘅日子排唔落更多，做到幾多得幾多，下星期一重新開始，streak 唔會清零。');
  else if (noMakeup(wk)) lines.push(`你揀咗唔使補：本週 gym ${goal} 次就夠。`);
  else lines.push(`已經幫你補返，本週仍然係 ${goal} 次。`);
  const cleft = Math.max(0, C.targets.cardioMinutes - ws.cardio);
  const c1 = plan.find(p => weekStart(p.date) === wk && p.min);
  lines.push(cleft ? `帶氧仲差 ${cleft} 分鐘${c1 ? `，帶氧日每次大約 ${c1.min} 分鐘` : ''}。` : '帶氧已經達標 ✅');
  return `<div class="sug small" style="margin-bottom:8px"><b>🔄 計劃已調整</b><br>${lines.map(esc).join('<br>')}
    <div style="margin-top:6px"><button class="btn sm ${noMakeup(wk) ? '' : 'ghost'}" data-act="toggleMakeup">${noMakeup(wk) ? '🔁 改返：幫我補返' : `😌 唔使補，本週 ${C.targets.gymMin} 次就夠`}</button></div>
    <div class="muted" style="margin-top:4px">休息日踩少少單車、行路照計休息，亦照計帶氧。</div></div>`;
}
function rosterModal() {
  const gf = UI.rosterWho === 'gf';
  const T = shiftTimes();
  const t0 = today(), start = weekStart(t0);
  if (gf && partnerAuto()) {
    const rows7 = Array.from({ length: 14 }, (_, i) => addDays(today(), i)).map(d => { const x = partnerShift(d); return `<div class="list-item"><span>${shortDate(d)} ${WD[pd(d).getDay()]}</span><span class="small">${x ? esc(partnerShiftName(x)) : '—'}</span></div>`; }).join('');
    modal(`<h2>📅 班表</h2>
      <div class="seg" style="grid-template-columns:1fr 1fr;margin-bottom:8px"><button class="seg-b" data-act="rosterWho" data-w="me">我</button><button class="seg-b on" data-act="rosterWho" data-w="gf">👫 ${esc(C.partner.name)}</button></div>
      <p class="small muted">✅ ${esc(C.partner.name)}已經喺自己個頁面入咗班表，呢度自動讀取，唔使你填。</p>${rows7}
      <div style="height:12px"></div><button class="btn block ghost" data-act="closeModal">完成</button>`);
    return;
  }
  const opts = gf ? Object.fromEntries(Object.entries(C.gfShifts).map(([k, v]) => [k, v.name])) : ROSTER_SHIFTS;
  const get = gf ? gfShift : rosterShift;
  let rows = '';
  for (let i = 0; i < 35; i++) {
    const d = addDays(start, i);
    if (d < t0) continue;
    if (pd(d).getDay() === 1 || d === t0) rows += `<div class="small muted" style="margin:10px 0 2px">${shortDate(weekStart(d))} 嗰週</div>`;
    const cur = get(d), mine = rosterShift(d);
    rows += `<div class="rrow"><span class="rd">${shortDate(d)} ${WD[pd(d).getDay()]}${gf && mine ? `<span class="small muted" style="display:block">我：${esc(ROSTER_SHIFTS[mine] || '')}</span>` : ''}</span><div class="seg" style="grid-template-columns:repeat(${Object.keys(opts).length},1fr)">${Object.entries(opts).map(([k, v]) =>
      `<button class="seg-b ${cur === k ? 'on' : ''}" data-act="setRoster" data-who="${gf ? 'gf' : 'me'}" data-d="${d}" data-s="${k}">${esc(v)}</button>`).join('')}</div></div>`;
  }
  const tRow = (k, label) => `<div class="ttrow"><span>${label}</span><input type="time" id="t-${k}-s" value="${esc(T[k].start)}"><span>–</span><input type="time" id="t-${k}-e" value="${esc(T[k].end)}"></div>`;
  const head = gf
    ? `<p class="small muted">可選：只係用嚟搵你哋兩個都得閒、可以一齊做運動嘅時間。${S.profile.gfMode ? '' : '<b>要喺 ⚙︎ 設定開「一齊做運動模式」先會顯示。</b>'}</p>
       <p class="small muted">${Object.values(C.gfShifts).filter(v => v.start).map(v => `${v.name} ${v.start}–${v.end}`).join(' · ')}</p>`
    : `<h3>每更上落班時間</h3>
    ${Object.keys(C.shiftDefaults).map(k => tRow(k, esc(C.shifts[k] ? C.shifts[k].name : k)) + (C.shiftDefaults[k].endFri ? `<div class="ttrow"><span></span><span class="small muted" style="text-align:right">星期五</span><span></span><input type="time" id="t-${k}-f" value="${esc(T[k].endFri || T[k].end)}"></div>` : '')).join('')}
    <button class="btn sm" data-act="saveShiftTimes" style="margin-top:6px">儲存時間</button>
    <h3 style="margin-top:18px">未來 5 星期（撳一下揀，再撳一下清除）</h3>
    <p class="small muted">${Object.entries(ROSTER_SHIFTS).map(([k, v]) => `${esc(v)}＝${esc(C.shifts[k] ? C.shifts[k].name : k)}`).join('、')}。即撳即存，會同步去其他裝置。</p>`;
  modal(`<h2>📅 班表</h2>
    <div class="seg" style="grid-template-columns:1fr 1fr;margin-bottom:8px"><button class="seg-b ${gf ? '' : 'on'}" data-act="rosterWho" data-w="me">我</button><button class="seg-b ${gf ? 'on' : ''}" data-act="rosterWho" data-w="gf">👫 ${esc(C.partner.name)}（可選）</button></div>
    ${head}${rows}
    <div style="height:12px"></div><button class="btn block ghost" data-act="closeModal">完成</button>`);
}
function vWatchCard(x) {
  const h = x.health;
  const t = h && h.at ? new Date(h.at) : null;
  return `<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px"><div class="row between small"><span>⌚ Apple Watch</span><button class="btn sm ghost" data-act="watchHelp">點設定</button></div>
    ${h ? `<p class="small">${[x.steps != null && `👟 ${x.steps} 步`, h.sleep != null && `😴 ${h.sleep}h`, h.rhr != null && `❤️ 靜止 ${h.rhr}`, h.hrv != null && `HRV ${h.hrv}`, h.ex != null && `🏃 運動 ${h.ex} 分`, h.kcal != null && `🔥 ${h.kcal} kcal`, h.km != null && `📏 ${h.km} km`].filter(Boolean).join(' · ')}</p>
      <p class="small muted">上次讀取：${pad(t.getHours())}:${pad(t.getMinutes())}</p>` : ''}
    <div class="grid2"><a class="btn sm ghost" href="shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}">① 行捷徑</a><button class="btn sm" data-act="pasteHealth">② 貼上手錶數據</button></div>
  </div>`;
}
function watchHelp() {
  const steps = [
    ['打開 iPhone「捷徑」App → 右上角 ＋ 新增捷徑，改名做「' + SHORTCUT_NAME + '」（一定要一模一樣）。', ''],
    ['步數', '加動作「尋找健康樣本」→ 類型揀「步數」→ 加條件「開始日期」「是今日」。下面加「計算統計數據」→「總和」。再加「設定變數」，改名「步數」。'],
    ['睡眠', '「尋找健康樣本」→「睡眠分析」→ 條件「開始日期」「在最近 1 日」，再加兩個條件「值」「不是」「在床上」、「值」「不是」「清醒」。加「重複執行每一個」，入面放「取得健康樣本的詳細資料」→「持續時間」。重複之後加「計算統計數據」→「總和」（輸入揀「重複結果」）→「設定變數」叫「睡眠」。'],
    ['靜止心率', '「尋找健康樣本」→「靜止心率」→ 排序「開始日期」「最新優先」→ 限制 1 個 →「取得健康樣本的詳細資料」→「值」→「設定變數」叫「靜止心率」。'],
    ['HRV', '「尋找健康樣本」→「心率變異性」→「開始日期」「在最近 1 日」→「計算統計數據」「平均」→「設定變數」叫「HRV」。'],
    ['（可選）活動能量、運動分鐘、距離', '同步數一樣做法：類型揀「活動能量」、「運動分鐘數」、「步行＋跑步距離」，都係「是今日」+「總和」，變數叫「卡路里」、「運動分鐘」、「距離」。唔做都得。'],
    ['組合文字', '加動作「文字」，打：fc-health:steps=［步數］&sleep=［睡眠］&rhr=［靜止心率］&hrv=［HRV］&kcal=［卡路里］&ex=［運動分鐘］&km=［距離］（［］入面撳變數插入；冇做嘅可選項目連 & 一齊刪走）。'],
    ['拷貝', '最後加「拷貝至剪貼板」。'],
    ['第一次行', '撳 ▶️ 試行，iPhone 會問准唔准讀健康資料，全部允許。之後返嚟健身 App 撳「② 貼上手錶數據」，iPhone 會問「允許貼上」，撳允許。']
  ];
  modal(`<h2>⌚ 設定 Apple Watch 同步</h2>
    <p class="small muted">Apple 唔俾網頁直接讀健康資料，所以用 iPhone「捷徑」讀，再貼返入嚟。設定一次就得，大約 10–15 分鐘。數據只會喺你部手機同你嘅私人 repo。</p>
    <ol class="clean small">${steps.map(([a, b]) => `<li>${b ? `<b>${esc(a)}</b>：${esc(b)}` : esc(a)}</li>`).join('')}</ol>
    <h3>每日點用</h3>
    <ul class="clean small"><li>朝早起身：撳「① 行捷徑」→ 返嚟撳「② 貼上」（讀到尋晚睡眠同心率）。</li><li>夜晚瞓之前再做一次，步數就會更新到成日嘅數。</li><li>都可以喺 Safari 打開：捷徑最後改用「打開 URL」，網址係 App 網址 + <code>#h&amp;steps=…</code>，Safari 版本開咗同步就會自動上傳。</li></ul>
    <p class="small muted">名稱可能因 iOS 版本有少少唔同（例如「尋找健康樣本」可能叫「尋找健康樣本項目」）。讀唔到某一項唔緊要，App 會照用讀到嘅。</p>
    <button class="btn block ghost" data-act="closeModal">關閉</button>`);
}
function progressLine(label, v, target, unit) {
  const pct = Math.min(100, Math.round(100 * v / target));
  return `<div style="margin:8px 0"><div class="row between small"><span>${label}</span><span>${v} / ${target} ${unit}${v >= target ? ' ✅' : ''}</span></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
}

// ---------- 訓練頁 ----------
function vTrain() {
  if (S.active) return S.active.guided ? vGuided() : vSession();
  const ph = phase();
  const gymN = C.rotation ? strengthWorkouts().length : gymWorkouts().length;
  const next = nextTemplate();
  const p2 = ph === 1 ? `<p class="small muted">升第 2 階段條件：開始滿 ${C.rules.phase2MinWeeks} 週（而家第 ${weekNo()} 週）＋ 完成 ${C.rules.phase2MinGymSessions} 次 gym（而家 ${gymN} 次）。冇時限，慢慢嚟。</p>` : '';
  const tmplCard = k => {
    const w = C.workouts[k];
    return `<div class="card">
      <div class="row between"><h2>${esc(w.name)}</h2>${k === next ? '<span class="chip ok">下一個</span>' : ''}</div>
      <ul class="clean small">${placedItems(w.exercises.filter(s => !adj().skip[s.key]), day().checkin?.pain).map(({ s, key, gymFrom, place }) => { const g = { key, gymFrom }; return !g.key ? `<li class="muted"><s>${esc(C.exercises[s.key].name)}</s>（呢間 gym 冇機）</li>` : `<li>${exLink(g.key, esc(C.exercises[g.key].name))}${gymFromChip(g.gymFrom)}${placeChip(place)} <span class="muted">${ph === 1 && w.phase === 2 ? 2 : s.sets} × ${repsOf(s, g.key)[0]}–${repsOf(s, g.key)[1]}${C.exercises[g.key].unit === 'sec' ? ' 秒' : ''}</span></li>`; }).join('')}</ul>
      <button class="btn block ${k === next ? '' : 'ghost'}" data-act="startGym" data-t="${k}" data-mode="normal">開始 ${esc(w.name)}</button>
    </div>`;
  };
  const other = ph === 1 ? ['d1', 'd2', 'd3'] : ['gymA', 'gymB'];
  const rotation = C.phases[ph].rotation;
  const order = C.rotation ? rotation.slice(rotation.indexOf(next)).concat(rotation.slice(0, rotation.indexOf(next))) : rotation;
  const hist = S.workouts.slice().sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at).slice(0, 12);
  return `<div class="card hero">
      ${gymBar()}
      <div class="big">${esc(C.phases[ph].name)}</div>
      <p>${esc(C.phases[ph].note)}</p>
      <details><summary>📏 規則（休息、熱身、升階段）</summary><p class="small muted">每組休息：複合動作 90–120 秒，單關節／核心 60–90 秒。熱身 5–8 分鐘踩單車或快行，完咗伸展 5 分鐘。</p>${p2}</details>
      ${weightGuideHtml(false)}
      <button class="btn sm ghost block" data-tab="library" style="margin-top:8px">📖 動作圖鑑（示範、步驟、常見錯誤）</button>
    </div>
    ${C.rotation ? splitBox('normal') : ''}
    ${order.map(tmplCard).join('')}
    ${C.rotation ? '' : `<details class="card"><summary>睇${ph === 1 ? '第 2 階段' : '第 1 階段'}嘅訓練日</summary>${other.map(k => `<p><b>${esc(C.workouts[k].name)}</b>：${C.workouts[k].exercises.map(s => esc(C.exercises[s.key].name)).join('、')}</p>`).join('')}</details>`}
    <div class="card"><h2>訓練紀錄</h2>
      ${hist.length ? hist.map(w => `<div class="list-item"><div><b>${fmtDate(w.date)}</b> ${esc(workoutName(w))}${w.together ? ' 👫' : ''}<div class="small muted">${w.quick ? '快速記錄' : `${(w.exercises || []).filter(e => e.sets.some(s => s.done)).length} 個動作`}${w.minutes ? ` · ${w.minutes} 分鐘` : ''}${w.note ? ' · ' + esc(w.note) : ''}</div></div>
        <button class="btn sm ghost" data-act="delWorkout" data-id="${w.id}">刪除</button></div>`).join('') : '<p class="muted">未有紀錄。第一次永遠最難，做完就係贏咗。</p>'}
    </div>`;
}
const workoutName = w => (w.template && w.type === 'home' ? C.workouts[w.template].name + '（屋企）' : C.workouts[w.type] ? C.workouts[w.type].name : { home: '屋企循環', recovery: '恢復' }[w.type] || w.type) + (w.mode === 'return' ? '（回歸）' : w.mode === 'short' ? '（精簡）' : w.mode === 'commute' ? '（踩返屋企＋精簡）' : '');

// 組數：基本跟計劃；有 60 分鐘又唔攰嘅日子，複合動作加 1 組（第 1 階段最多 3 組，第 2 階段最多 4 組）
function setsFor(s, t, mode, ci) {
  const ph = phase();
  let n = (ph === 1 && C.workouts[t].phase === 2) ? 2 : s.sets;
  if (mode === 'return') return Math.max(1, n - 1);
  if (C.rotation?.includes(t)) return n;
  ci = ci || day().checkin || {};
  if (mode === 'normal' && ci.time >= 60 && ci.energy !== 'low' && C.exercises[s.key].type === 'compound') n = Math.min(n + 1, ph === 1 ? 3 : 4);
  return n;
}
function gymCardio(mode, ci) {
  ci = ci || day().checkin || {};
  const G = C.gymExtras.cardio;
  let lv = 'normal';
  if (mode === 'return' || mode === 'short' || ci.energy === 'low' || (ci.time && ci.time <= 30)) lv = 'easy';
  else if (ci.time >= 60) lv = 'hard';
  const c = Object.assign({ level: lv }, G[lv]);
  if ((ci.pain || 'none') === 'knee' && c.kind === 'walk') Object.assign(c, { kind: 'cycle', key: 'bike', text: C.gymExtras.kneeText });
  return c;
}
// 大約時間：熱身 + 每組（連休息）複合 2.5 分、其他 2 分 + 帶氧 + 換機
function gymMinutes(list, cardio) {
  const setsMin = sum(list.map(x => x.n * (C.exercises[x.key].type === 'compound' ? 2.5 : 2)));
  return Math.round((C.gymExtras.warmup.minutes + setsMin + (cardio ? cardio.minutes : 0) + list.length) / 5) * 5;
}

function startGym(t, mode, location = splitPct()) {
  const pain = (day().checkin || {}).pain || 'none';
  const ph = phase();
  const A = adj();
  let list = C.workouts[t].exercises.filter(s => !A.skip[s.key]);
  if (mode === 'short' || mode === 'commute') list = list.slice(0, 4);
  const items = [];
  const pct = mode === 'commute' ? 0 : location;
  (mode === 'commute' ? planItems(list, pain) : placedItems(list, pain, pct)).forEach(({ s, key, from, gymFrom, place }) => {
    if (!key) return;
    const r = { key, from }, g = { gymFrom };
    const sets = setsFor(s, t, mode);
    const reps = repsOf(s, r.key), prog = progression(r.key, reps);
    let w = prog.w;
    if (mode === 'return' && w) w = roundTo(w * 0.85, C.exercises[r.key].inc);
    else if (A.deload[r.key] && w) w = roundTo(w * 0.9, C.exercises[r.key].inc);
    w = dbCap(r.key, place === 'home' ? homeGym() : curGym(), w);
    items.push({ slot: s.key, key: r.key, subFrom: r.from || null, gymFrom: g.gymFrom || null, place: place || undefined, altUsed: false, reps, slotReps: s.reps, note: '',
                 sets: Array.from({ length: sets }, () => ({ w: w ?? '', r: '', rpe: '', done: false })) });
  });
  if (!items.length) { toast('呢個組合冇合適動作，請檢查器材或地點'); return; }
  const homeOnly = items.every(it => it.place === 'home');
  S.active = { id: uid(), template: C.rotation?.includes(t) ? t : undefined, type: homeOnly && C.rotation ? 'home' : t, mode, date: today(), startedAt: Date.now(), items, pain, gym: homeOnly ? homeGym()?.name : (curGym() || {}).name || '', split: pct ? { pct, home: homeGym().name } : undefined,
               warm: mode === 'commute' ? null : { done: false }, cardio: mode === 'commute' || items.some(it => it.place === 'home') ? null : Object.assign({ done: false }, gymCardio(mode)) };
  save(); UI.tab = 'train'; render(); window.scrollTo(0, 0);
}

function vSession() {
  const a = S.active;
  const ph = phase();
    const mins = Math.round((Date.now() - a.startedAt) / 60000);
  return `<div class="card hero">
    <div class="big">${esc(workoutName(a))}</div>
    ${a.gym ? `<p class="small">🏢 ${esc(a.gym)}</p>` : ''}<p class="small">目標 RPE ${a.mode === 'return' ? 6 : C.phases[ph].rpe}${ph === 1 ? '（頭 4 週唔好做到力竭）' : ''} · 已經 ${mins} 分鐘</p>
    <p class="small muted">每組做完撳 ✓，會自動開始休息計時。RPE 10 = 一下都做唔到；7 = 仲有 3 下。</p>${rpeHelp}
    ${weightGuideHtml(!gymWorkouts().length)}
    <button class="btn block" data-act="guidedOn">▶️ 引導模式（一個一個動作帶住做）</button>
    ${a.pain && a.pain !== 'none' ? `<p class="small" style="color:var(--warn)">${esc(C.painAdvice[a.pain])}</p>` : ''}
  </div>
  ${a.mode === 'commute' ? bikeCard(a) : ''}${warmCard(a)}
  <div class="card">${a.items.map((it, i) => {
    const ex = C.exercises[it.key];
    const prog = progression(it.key, it.reps);
    if (adj().deload[it.key]) prog.text = '🔧 教練調整：今次減 10% 重量，專心做足次數同姿勢，之後再慢慢加返。';
    const unit = ex.unit === 'sec' ? '秒' : '下';
    const wPlaceholder = ex.unit === 'kg' ? 'kg' : '—';
    const boundary = it.place === 'home' && a.items[i - 1]?.place === 'gym';
    return `${boundary ? '<h2>🏠 返屋企繼續</h2><p>保留今次訓練，返到屋企先做以下動作。兩邊做完先撳完成。</p>' : ''}<div class="ex">
      <div class="row" style="align-items:flex-start;flex-wrap:nowrap"><button class="thumbbtn" data-act="exInfo" data-k="${it.key}" aria-label="睇示範">${animHtml(it.key, 'sm')}</button>
        <div class="grow"><div class="ex-name">${exLink(it.key, esc(ex.name))}</div>${it.subFrom ? '<span class="chip warn">因痛替代</span>' : ''}${gymFromChip(it.gymFrom)}${placeChip(it.place)}
      <div class="small muted">${it.sets.length} 組 × ${it.reps[0]}–${it.reps[1]} ${unit} · 休息 ${esc(ex.rest)}</div>${musclesOf(it.key) ? `<div class="small">💪 練：${esc(musclesOf(it.key))}</div>` : ''}<button class="btn sm ghost" style="margin-top:4px" data-act="muscleMap" data-i="${i}">${it.sets.some(x => x.done) ? '🧍 睇練邊度' : '🔄 換動作／睇練邊度'}</button></div></div>
      ${C.workouts[a.template || a.type]?.exercises.find(s => s.key === it.slot && s.note) ? `<div class="small muted">${esc(C.workouts[a.template || a.type]?.exercises.find(s => s.key === it.slot).note)}</div>` : ''}
      <div class="sug">${esc(prog.text)}${warmupText(it.key, prog.w) ? '<br>' + esc(warmupText(it.key, prog.w)) : ''}</div>
      <details><summary>姿勢提示／冇器材點算</summary><p class="small">✅ ${esc(ex.cue)}</p><p class="small">🔁 替代：${esc(ex.sub)}</p>
        <label class="row small"><input type="checkbox" data-alt="${i}" ${it.altUsed ? 'checked' : ''}> 今次用咗替代動作（唔計入加重建議）</label></details>
      <div class="sethead"><span>組</span><span>${ex.unit === 'kg' ? '重量 kg' : '—'}</span><span>${unit}數</span><span>RPE</span><span></span></div>
      ${it.sets.map((s, j) => `<div class="setrow">
        <span class="n">${j + 1}</span>
        <input type="number" inputmode="decimal" step="0.5" placeholder="${wPlaceholder}" ${ex.unit === 'kg' ? '' : 'disabled'} data-set="${i},${j},w" value="${esc(s.w)}">
        <input type="number" inputmode="numeric" placeholder="${it.reps[1]}" data-set="${i},${j},r" value="${esc(s.r)}">
        <select data-set="${i},${j},rpe">${rpeOpts.map(v => `<option value="${v}" ${String(s.rpe) === String(v) ? 'selected' : ''}>${v === '' ? 'RPE' : rpeLabel(v)}</option>`).join('')}</select>
        <button class="setbtn ${s.done ? 'on' : ''}" data-act="doneSet" data-i="${i}" data-j="${j}">✓</button>
      </div>`).join('')}
      <div class="row"><button class="btn sm ghost" data-act="addSet" data-i="${i}">＋ 加一組</button>${curSet(it) >= 0 ? `<button class="btn sm ghost" data-act="exSkip" data-i="${i}">⏭ 跳過</button>` : ''}
        <input class="grow" placeholder="備註（例如：座位調第 4 格）" data-note="${i}" value="${esc(it.note)}" style="margin:0;padding:8px"></div>
    </div>`;
  }).join('')}</div>
  ${cardioCard(a)}
  ${togetherBox(a)}
  <button class="btn block" data-act="finishGym">完成訓練 🎉</button>
  <div style="height:8px"></div>
  <button class="btn block danger" data-act="cancelGym">放棄今次（唔儲存）</button>`;
}

const curSet = it => it.sets.findIndex(x => !x.done);
const weightGuideHtml = open => `<details ${open ? 'open' : ''}><summary>⚖️ 點樣睇／揀重量？</summary><ul class="clean small">${C.weightGuide.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
// 踩返屋企 + 精簡 gym：踩單車當熱身同帶氧，喺「活動」紀錄度填 km／分鐘
const commuteBike = d => S.activities.find(x => x.date === d && x.kind === 'cycle' && x.commute);
function bikeCard(a) {
  if (a.bikeSkip) return '';
  const b = commuteBike(a.date);
  return `<div class="card ${b ? '' : 'hero'}"><div class="row between"><h2>🚲 踩返屋企（當熱身＋帶氧）</h2>${b ? '<span class="chip ok">✓ 已記錄</span>' : ''}</div>
    ${b ? `<p class="small">${b.km ? b.km + ' km · ' : ''}${b.minutes} 分鐘${b.kmh ? ` · ${b.kmh} km/h` : ''}${actKcal(b) ? ` · 約 ${actKcal(b)} kcal` : ''}</p>`
        : `<p class="small">踩完單車已經熱咗身，唔使再熱身同做 gym 帶氧，直接做 4 個器械動作。第一組用輕少少重量試。</p>
    <div class="grid2"><button class="btn" data-act="logAct" data-kind="cycle" data-min="${C.commute.minutes.cycle}" data-km="${C.rules.commuteKm}" data-commute="1">記錄踩單車</button><button class="btn ghost" data-act="bikeSkip">⏭ 跳過</button></div>`}</div>`;
}
function warmCard(a) {
  if (!a.warm) return '';
  const home = a.type === 'home' || a.items.every(it => it.place === 'home');
  return `<div class="card ${a.warm.done ? '' : 'hero'}"><div class="row between"><h2>🔥 熱身 ${home ? 5 : C.gymExtras.warmup.minutes} 分鐘</h2>${a.warm.done ? '<span class="chip ok">✓ 完成</span>' : ''}</div>
    ${home ? '<p class="small">屋企原地踏步、活動肩膊同髖關節，再用徒手或輕重量試第一個動作。</p>' : `${a.warm.done ? '' : `<div class="opts">${choicesFor(C.gymExtras.warmupChoices).map(([k, v]) => `<button class="opt ${a.warm.choice === k ? 'on' : ''}" data-act="warmPick" data-k="${k}">${esc(v.label)}</button>`).join('')}</div>`}
    <p class="small">${a.warm.choice ? esc(C.gymExtras.warmupChoices[a.warm.choice].text) + ' → 第一部機用好輕重量做 1 組 × 12 先。' : esc(C.gymExtras.warmup.text)}</p>${exLink(a.warm.choice === 'walk' ? 'treadmill' : 'bike', a.warm.choice === 'walk' ? '跑步機點用' : '單車點用')}`}
    ${a.warm.done ? '' : '<div class="grid2" style="margin-top:8px"><button class="btn" data-act="warmDone">✓ 熱身完成</button><button class="btn ghost" data-act="warmSkip">⏭ 跳過</button></div>'}</div>`;
}
function cardioCard(a) {
  const c = a.cardio;
  if (!c) return '';
  if (c.skip) return `<div class="card"><div class="row between"><h2>🏃 帶氧收尾</h2><span class="chip">⏭ 已跳過</span></div><button class="btn sm ghost" data-act="cardioSkip">還原</button></div>`;
  return `<div class="card"><div class="row between"><h2>🏃 帶氧收尾：${esc(c.title)}</h2>${c.done ? '<span class="chip ok">✓ 完成</span>' : ''}</div>
    ${c.done ? '' : `<p class="small muted" style="margin:4px 0">揀部機（時間同強度跟今日狀態）：</p><div class="opts">${choicesFor(C.gymExtras.cardioChoices).map(([k, v]) => `<button class="opt ${c.choice === k ? 'on' : ''}" data-act="cardioPick" data-k="${k}">${esc(v.label)}</button>`).join('')}</div>`}
    <p class="small">${esc(c.text)}</p>${c.key ? exLink(c.key, c.key === 'bike' ? '單車點用' : '跑步機點用') : ''}
    <p class="small muted">燃脂、練心肺都靠呢部分；做完會自動記入本週帶氧（${c.minutes} 分鐘）。</p>
    ${c.done ? '<button class="btn block ghost" data-act="cardioDone" style="margin-top:8px">取消</button>' : '<div class="grid2" style="margin-top:8px"><button class="btn" data-act="cardioDone">✓ 帶氧做完</button><button class="btn ghost" data-act="cardioSkip">⏭ 跳過</button></div>'}</div>`;
}
const rpeOpts = ['', 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
// 換動作：同一部位、仲未開始做先可以換
// 練同樣部位嘅其他動作（gym 有嘅機／啞鈴），按重疊部位排：主要部位一樣最先
// bw = true：連徒手動作都揀（冇器材可以換先用）
function swapOptions(key, gy = curGym(), bw) {
  const ok = k => bw ? C.exercises[k].unit === 'bw' : C.exercises[k].unit !== 'bw';
  const m = C.sore.map[key] || [], main = m[0];
  if (!m.length) { const g = (L.items[key] || {}).group; return Object.keys(C.exercises).filter(k => k !== key && L.items[k] && L.items[k].group === g && ok(k) && gymHas(k, gy)); }
  return Object.keys(C.exercises).filter(k => k !== key && L.items[k] && ok(k) && gymHas(k, gy))
    .map(k => { const o = C.sore.map[k] || []; return { k, has: o.includes(main), sc: (o[0] === main ? 3 : 1) + o.filter(r => r !== main && m.includes(r)).length }; })
    .filter(x => x.has && x.sc >= 2).sort((a, b) => b.sc - a.sc).slice(0, 6).map(x => x.k);
}
// ---------- 每間 gym 有咩機：冇嘅機自動換做練同樣部位嘅動作 ----------
const curGym = () => (S.gyms || []).find(g => g.id === (S.gymSel || {}).id) || (S.gyms || [])[0] || null;
function gymHas(k, g = curGym()) { return !g || ((C.exerciseEquip || {})[k] || []).every(r => Array.isArray(r) ? r.some(x => g.eq[x]) : !!g.eq[r]); }
function gymResolve(k, g = curGym(), used) {
  if (!k || gymHas(k, g)) return { key: k };
  const free = x => !used || !used.has(x);
  return { key: swapOptions(k, g).find(free) || swapOptions(k, g, true).find(free) || null, gymFrom: k };
}
// 一日嘅動作：先按痛症換，再按 gym 有冇機換；同一日唔會換到重複動作
function planItems(exs, pain, g = curGym()) {
  const used = new Set(exs.map(s => s.key).filter(k => gymHas(k, g)));
  return exs.map(s => {
    const r = pain ? resolveEx(s.key, pain) : { key: s.key };
    if (!r.key) return { s, key: null, from: r.from };
    const x = gymResolve(r.key, g, used);
    if (x.key) used.add(x.key);
    return { s, key: x.key, from: r.from, gymFrom: x.gymFrom };
  });
}
// 屋企啞鈴有上限（例如 2 × 10kg）：建議重量唔會超過，做多啲下就得
const usesDb = k => ((C.exerciseEquip || {})[k] || []).some(r => r === 'dumbbells' || (Array.isArray(r) && r.includes('dumbbells')));
const DB_ONE = ['gobletSquat', 'dbRow'];   // 只用一隻啞鈴：可以將兩隻嘅片都放上去
// 有啞鈴片：計出做到嘅重量（手柄 = 最重 − 一隻上晒片），揀唔超過建議嘅最接近重量
function dbWeights(g, one) {
  if (!g.plates || !g.dbKg) return null;
  const side = g.plates.flatMap(([kg, n]) => Array(Math.floor(n / 4)).fill(kg)), handle = g.dbKg - 2 * sum(side);
  const per = one ? side.concat(side) : side, out = new Set();
  for (let m = 0; m < 1 << per.length; m++) out.add(Math.round((handle + 2 * per.reduce((t, kg, i) => t + (m >> i & 1 ? kg : 0), 0)) * 100) / 100);
  return [...out].sort((a, b) => a - b);
}
function dbCap(k, g, w) {
  if (!g || !g.dbKg || !usesDb(k) || w == null || w === '') return w;
  const one = DB_ONE.includes(k), ws = dbWeights(g, one), max = one && ws ? ws[ws.length - 1] : g.dbKg;
  if (!ws) return Math.min(w, max);
  return ws.filter(x => x <= w).pop() ?? ws[0];
}
// ---------- 🏢＋🏠 gym／屋企時間分配：gym 做器械，屋企用啞鈴／徒手做埋其餘 ----------
const SPLITS = [...(C.rotation ? [[-2, '器械喺 gym，啞鈴同墊上動作返屋企']] : []), [0, '🏢 全部喺 gym'], [25, 'gym 為主＋屋企少少'], [50, 'gym 一半＋屋企一半'], [75, '屋企為主＋gym 少少'], [100, '🏠 全部喺屋企']];
const homeGym = () => { const h = (S.split || {}).homeId; return h ? (S.gyms || []).find(g => g.id === h) || null : null; };
const splitOn = () => { const h = homeGym(), g = curGym(); return !!(h && g && h.id !== g.id); };
const splitPct = () => splitOn() ? (C.rotation && !S.split.chosen ? -2 : (S.split.pct || 0)) : 0;
const splitLabel = (pct, t) => { const l = (SPLITS.find(x => x[0] === pct) || SPLITS[0])[1]; if (!t || pct <= 0 || pct === 100) return l;
  const h = Math.round(t * pct / 100 / 5) * 5; return `${l}（gym ${t - h}＋屋企 ${h} 分）`; };
const placeChip = p => p === 'home' ? ' <span class="chip ok">🏠 屋企</span>' : p === 'gym' ? ' <span class="chip">🏢 gym</span>' : '';
// 每個動作決定喺邊度做：做唔到嘅自動去另一邊；其餘按比例分，屋企優先做單關節／核心同唔使換動作嗰啲
function equipmentOrder(items) {
  return items.sort((a, b) => Number(a.place === 'home') - Number(b.place === 'home'));
}
function prefersHome(key) {
  return usesDb(key) || C.exercises[key]?.type === 'core' && !C.exerciseEquip[key];
}
function placedItems(list, pain, pct = splitPct()) {
  const g = curGym(), h = homeGym();
  const allHome = pct === 100 || (h && g?.id === h.id);
  if (C.rotation && (pct === -2 || allHome)) {
    const used = new Set();
    const rows = list.map(s => {
      const candidates = allHome ? [s.home || s.key] : [...new Set([s.key, s.home].filter(Boolean))];
      for (const candidate of candidates) {
        const resolved = resolveEx(candidate, pain);
        if (!resolved.key) continue;
        const home = allHome || prefersHome(resolved.key);
        const room = home ? h : g;
        const options = [resolved.key, ...swapOptions(resolved.key, room), ...swapOptions(resolved.key, room, true)];
        const key = options.find(k => !used.has(k) && !adj().skip[k] && gymHas(k, room) &&
          !C.exercises[k].avoid.includes(pain) && (allHome || prefersHome(k) === home) &&
          (k === resolved.key || candidates.length === 1 || candidate === candidates.at(-1)));
        if (!key) continue;
        used.add(key);
        return { s, key, from: resolved.from, place: home ? 'home' : 'gym' };
      }
      return { s, key: null };
    });
    return equipmentOrder(rows);
  }
  const base = planItems(list, pain, g).map(x => Object.assign({ place: pct ? 'gym' : undefined }, x));
  if (!pct || !splitOn()) return base;
  const hm = planItems(list, pain, h);
  const mins = x => x.s.sets * (C.exercises[x.key].type === 'compound' ? 2.5 : 2);
  const rows = base.map((gx, i) => ({ gx, hx: Object.assign({ place: 'home' }, hm[i]) }));
  const pickHome = new Set();
  let total = 0, homeMin = 0;
  rows.forEach((r, i) => {
    const gOk = !!r.gx.key, hOk = !!r.hx.key;
    if (gOk || hOk) total += mins(gOk ? r.gx : r.hx);
    if ((!gOk && hOk) || (pct === 100 && hOk)) { pickHome.add(i); homeMin += mins(r.hx); }
  });
  const flex = rows.map((r, i) => ({ r, i })).filter(({ r, i }) => r.gx.key && r.hx.key && !pickHome.has(i))
    .map(x => { const t = C.exercises[x.r.hx.key].type; return Object.assign(x, { sc: (x.r.hx.key === x.r.gx.key ? 2 : 0) + (t === 'compound' ? 0 : 1) - (x.r.gx.key !== x.r.hx.key && C.exercises[x.r.gx.key].type === 'compound' ? 1 : 0) }); })
    .sort((a, b) => b.sc - a.sc || b.i - a.i);
  const target = total * pct / 100;
  flex.forEach(({ r, i }) => { if (homeMin + mins(r.hx) / 2 <= target) { pickHome.add(i); homeMin += mins(r.hx); } });
  // 同一日唔好兩邊做同一個動作
  const seen = new Set(), out = rows.map((r, i) => pickHome.has(i) ? r.hx : r.gx);
  out.forEach(x => { if (!x.key) return; if (seen.has(x.key)) x.key = null; else seen.add(x.key); });
  return [...out.filter(x => x.place === 'gym'), ...out.filter(x => x.place === 'home')];
}
function splitBox(mode) {
  if (!splitOn() || mode === 'commute') return '';
  const t = (day().checkin || {}).time, cur = splitPct();
  if (!UI.splitOpen) return `<div class="row between small" style="margin:6px 0;flex-wrap:nowrap;gap:6px"><span>🏢＋🏠 ${esc(splitLabel(cur, t))}</span><button class="btn sm ghost" data-act="splitToggle">改</button></div>`;
  return `<div class="small" style="margin:8px 0 4px">🏢＋🏠 今日點分（🏠 = ${esc(homeGym().name)}）：</div><div class="opts">${SPLITS.map(([v]) =>
    `<button class="opt ${v === cur ? 'on' : ''}" data-act="splitPick" data-v="${v}">${esc(splitLabel(v, t))}</button>`).join('')}</div>`;
}
const choiceOk = k => { const g = curGym(), e = (C.choiceEquip || {})[k]; return !g || !e || !!g.eq[e]; };
const choicesFor = o => { const e = Object.entries(o).filter(([k]) => choiceOk(k)); return e.length ? e : Object.entries(o); };
const gymBar = () => { const g = curGym(); return `<div class="row between small" style="margin:6px 0;flex-wrap:nowrap;gap:6px"><span>🏢 ${esc(g ? g.name : '未揀 gym')}</span><button class="btn sm ghost" data-act="openGyms">轉 gym／部機清單</button></div>`; };
const gymFromChip = k => k ? ` <span class="chip warn">🏢 冇${esc(C.exercises[k].name.split(' ')[0])}，已換</span>` : '';
// 動作練邊度：主要部位紅、輔助部位橙
const exLv = k => { const lv = {}; (C.sore.map[k] || []).forEach((r, i) => { lv[r] = i === 0 ? 2 : 1; }); return lv; };
function swapItem(i, k) {
  const it = S.active.items[i], old = it.key;
  it.key = k; it.swapFrom = it.swapFrom || old; it.subFrom = null;
  it.reps = repsOf({ key: it.slot, reps: it.slotReps || it.reps }, k);
  const w = progression(it.key, it.reps).w;
  it.sets.forEach(x => { if (!x.done) x.w = w ?? ''; });
  save(); render(); toast(`已換做「${C.exercises[it.key].name}」`);
}
// ---------- 🏢 gym 清單：揀今日去邊間、剔部機、複製對方、問 Claude ----------
function gymCoverage(g) {
  const rot = C.phases[phase()].rotation, its = rot.flatMap(t => planItems(C.workouts[t].exercises, null, g));
  const keys = [...new Set(its.map(x => x.s.key))], fin = new Set(its.map(x => x.key).filter(Boolean));
  const sw = new Map(), miss = new Set();
  its.forEach(x => { if (!x.gymFrom) return; const nm = C.exercises[x.gymFrom].name.split(' ')[0]; if (x.key) sw.set(nm + ' → ' + C.exercises[x.key].name.split(' ')[0], 1); else miss.add(nm); });
  const swaps = [...sw.keys()].filter(t => !miss.has(t.split(' → ')[0])), missL = [...miss];
  const extra = Object.keys(C.exerciseEquip || {}).filter(k => !keys.includes(k) && !fin.has(k) && L.items[k] && gymHas(k, g)).map(k => C.exercises[k].name.split(' ')[0]);
  return `<p class="small">計劃 ${keys.length} 個動作：${keys.filter(k => gymHas(k, g)).length} 個照做${swaps.length ? `；<b>自動換</b>：${esc(swaps.join('、'))}` : ''}${missL.length ? `；<b style="color:var(--warn)">冇得換（會略過）</b>：${esc(missL.join('、'))}` : ''}</p>
    ${extra.length ? `<p class="small muted">呢間做得到、但計劃未用嘅動作：${esc(extra.join('、'))}（訓練時可以用「🧍 睇練邊度」換）</p>` : ''}`;
}
function gymsModal() {
  const cur = curGym(), ed = UI.gymEdit && (S.gyms || []).find(g => g.id === UI.gymEdit);
  if (ed) {
    const cats = [...new Set(Object.values(C.equipment).map(e => e.cat))];
    const n = Object.keys(C.equipment).filter(k => ed.eq[k]).length;
    modal(`<h2>🏢 ${esc(ed.name)}</h2>
      <label class="f">名<input id="gName" value="${esc(ed.name)}" maxlength="30"></label>
      <p class="small muted">撳相剔返呢間 gym 有嘅機（✓ = 有）。已揀 <b id="gCount">${n}</b> 樣。</p>
      ${cats.map(c => `<h3>${esc(c)}</h3><div class="eq-grid">${Object.entries(C.equipment).filter(([, e]) => e.cat === c).map(([k, e]) =>
        `<button class="eq-tile ${ed.eq[k] ? 'on' : ''}" data-act="eqToggle" data-k="${k}"><img src="${e.img}" alt="" loading="lazy"><span>${ed.eq[k] ? '✓ ' : ''}${esc(e.name)}</span></button>`).join('')}</div>`).join('')}
      <label class="f">啞鈴最重幾 kg（一隻；冇就留空）<input id="gDb" type="number" inputmode="decimal" value="${esc(ed.dbKg ?? '')}" placeholder="例如 10"></label>
      <div class="card" style="margin-top:12px" id="gSum">${gymCoverage(ed)}</div>
      <button class="btn block" data-act="gymSaveName">✅ 完成</button>
      ${S.gyms.length > 1 ? '<div style="height:8px"></div><button class="btn block danger" data-act="gymDel">刪除呢間 gym</button>' : ''}`);
    return;
  }
  const pg = ((PT.data && PT.data.gyms) || []).filter(x => !(S.gyms || []).some(g => g.name === x.name));
  modal(`<h2>🏢 我嘅 gym</h2>
    <p class="small muted">揀今日去邊間。撳「部機」剔返嗰間有咩機：計劃入面冇嘅機，App 會自動換做練同樣部位嘅動作。</p>
    ${(S.gyms || []).map(g => `<div class="row" style="margin:6px 0;flex-wrap:nowrap;gap:6px">
      <button class="btn sm ${cur && g.id === cur.id ? '' : 'ghost'} grow" style="text-align:left" data-act="gymPick" data-id="${g.id}">${cur && g.id === cur.id ? '✓ ' : ''}${esc(g.name)}<br><span class="small">${Object.keys(C.equipment).filter(k => g.eq[k]).length} 樣器材</span></button>
      <button class="btn sm ghost" data-act="gymEdit" data-id="${g.id}">部機</button></div>`).join('')}
    <div class="row" style="flex-wrap:nowrap;gap:6px"><input id="gNew" placeholder="新 gym，例如：大埔體育館健身室／屋企" style="margin:0;flex:1"><button class="btn sm" data-act="gymAdd">＋ 新增</button></div>
    <h3 style="margin-top:14px">🏠 邊間係屋企？</h3>
    <p class="small muted">揀咗之後，今日建議會出「gym／屋企點分」：gym 做器械，屋企用你有嘅器材做埋其餘。屋企冇凳都得（地板臥推、企住肩推、俯身反向飛鳥、單手划船）。</p>
    <div class="opts"><button class="opt ${homeGym() ? '' : 'on'}" data-act="setHome" data-id="">冇／唔分</button>${(S.gyms || []).map(g => `<button class="opt ${homeGym() && homeGym().id === g.id ? 'on' : ''}" data-act="setHome" data-id="${g.id}">${esc(g.name)}</button>`).join('')}</div>
    ${pg.length ? `<h3 style="margin-top:14px">📥 複製${esc(partnerNick())}嘅 gym</h3>${pg.map(g => `<button class="btn sm ghost block" style="margin:4px 0" data-act="gymCopy" data-id="${g.id}">${esc(g.name)}（${Object.keys(C.equipment).filter(k => (g.eq || {})[k]).length} 樣器材）</button>`).join('')}` : ''}
    <div style="height:8px"></div><button class="btn block ghost" data-act="closeModal">關閉</button>`);
}
function aiPrompt(full) {
  const g = curGym(), ph = phase(), rot = C.phases[ph].rotation;
  const has = g ? Object.keys(C.equipment).filter(k => g.eq[k]).map(k => C.equipment[k].name) : [];
  const not = g ? Object.keys(C.equipment).filter(k => !g.eq[k]).map(k => C.equipment[k].name) : [];
  const plan = rot.map(t => { const w = C.workouts[t]; return `- ${w.name}：` + placedItems(w.exercises).map(({ s, key }) => { const nm = C.exercises[s.key].name, rp = repsOf(s, key); const set = `${setsFor(s, t, 'normal')}×${rp[0]}–${rp[1]}`;
    return key === s.key ? `${nm} ${set}` : key ? `${nm}（冇機 → App 換咗做 ${C.exercises[key].name}）${set}` : `${nm}（冇機，略過）`; }).join('；'); });
  const keys = [...new Set(rot.flatMap(t => placedItems(C.workouts[t].exercises).flatMap(x => [x.s.key, x.key])).filter(Boolean))];
  const lastW = keys.map(k => { const l = lastSetsFor(k); return l ? `- ${C.exercises[k].name}（${l.date}）：${l.sets.map(x => `${x.w != null && x.w !== '' ? x.w + 'kg' : ''}×${x.r ?? '?'}${x.rpe ? ' RPE' + x.rpe : ''}`).join('、')}` : null; }).filter(Boolean);
  const weeks = weeklySummaries(4).map(w => `- ${w.weekStart} 嗰週：gym ${w.gym} 次、帶氧 ${w.cardio} 分鐘${w.avgWeight ? `、平均體重 ${w.avgWeight}kg` : ''}`);
  const from = addDays(today(), -14);
  const sore = Object.entries(S.days).filter(([d, v]) => d >= from && v.sore && Object.keys(v.sore.r || {}).length).map(([d, v]) => `- ${d}：${Object.entries(v.sore.r).map(([k, l]) => SORE[k] + (l >= 2 ? '（好酸）' : '')).join('、')}`);
  const gymLines = g ? [`而家去嘅 gym：${g.name}`, `有：${has.join('、') || '（未剔）'}`, `冇：${not.join('、')}`] : ['未揀 gym'];
  const ask = ['請根據呢間 gym 嘅器材：', '1. 評估我而家嘅計劃，有咩動作應該換、點換（只用呢間有嘅器材）。', '2. 建議每週 2–3 次嘅全身計劃：動作、組數、次數、休息時間，用表格。', '3. 新機要注意嘅姿勢重點（每部 1–2 句）。', '答案簡短，用繁體中文（香港口語）。'];
  if (!full) return ['（延續之前嘅背景）', ...gymLines, '', '而家嘅計劃：', ...plan, '', '最近重量：', ...(lastW.length ? lastW : ['- 未有紀錄']), ...(sore.length ? ['', '最近酸痛：', ...sore] : []), '', '請按呢間 gym 嘅器材，話我下次點練（動作、組數、次數），用表格，簡短。'].join('\n');
  const lw = latestWeight(), comp = S.body.filter(b => b.fat != null || b.muscle != null).sort((a, b) => a.date.localeCompare(b.date)).pop();
  const me = [S.profile.heightCm ? `身高 ${S.profile.heightCm}cm` : '', lw ? `最近體重 ${lw}kg` : '', comp ? `身體組成（${comp.date}）：${comp.fat != null ? '體脂 ' + comp.fat + '%' : ''}${comp.muscle != null ? '、肌肉量 ' + comp.muscle + 'kg' : ''}` : ''].filter(Boolean).join('；');
  return ['你係我嘅健身教練。我用緊一個自己整嘅健身 App 記錄訓練，以下係背景同最新資料，之後我會喺同一個對話再問你。', '',
    '## 背景', `- ${C.aiBackground || ''}`, me ? `- ${me}` : '', `- 開始日期 ${S.profile.startDate}，而家第 ${weekNo()} 週，${C.phases[ph].name}，目標 RPE ${C.phases[ph].rpe}`,
    '', '## 原則（一定要跟）', ...(C.aiRules || []).map(x => '- ' + x),
    '', '## Gym', ...gymLines.map(x => '- ' + x),
    '', '## 而家嘅計劃（輪流做）', ...plan,
    '', '## 最近 4 週', ...weeks,
    '', '## 每個動作最近一次', ...(lastW.length ? lastW : ['- 未有紀錄']),
    ...(sore.length ? ['', '## 最近 2 週酸痛', ...sore] : []),
    '', '## 想你做', ...ask].filter(x => x !== '').join('\n').replace(/\n## /g, '\n\n## ');
}
// ---------- 🤖 App 內問 AI（DeepSeek／Qwen）：key 只存喺呢部機，唔會同步、唔會匯出 ----------
const AI_KEY = 'fc_ai';
// 香港用得、准網頁直接連（CORS）嘅 AI；Gemini API 唔支援香港
const AI_PROVIDERS = {
  deepseek: { name: 'DeepSeek', url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-v4-pro', site: 'platform.deepseek.com' },
  qwen: { name: '阿里雲 Qwen（國際版）', url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus', site: 'modelstudio.console.alibabacloud.com' }
};
const aiCfg = () => { try { return JSON.parse(localStorage.getItem(AI_KEY) || '{}'); } catch (e) { return {}; } };
const aiProv = () => AI_PROVIDERS[aiCfg().provider] || null;
const aiReady = () => !!(aiCfg().key && aiProv());
function aiContext() {
  const base = aiPrompt(true).split('\n\n## 想你做')[0];
  const g = curGym(), h = homeGym(), d = today(), x = day(), ci = x.checkin;
  const where = k => [gymHas(k, g) ? 'gym' : '', h && gymHas(k, h) ? '屋企' : ''].filter(Boolean).join('＋') || '兩邊都做唔到';
  const cat = Object.entries(C.exercises).map(([k, e]) => `- ${k}｜${e.name}｜${e.type}｜單位 ${e.unit}｜練：${(C.sore.map[k] || []).map(r => SORE[r]).join('、') || '—'}｜做得到：${where(k)}${e.avoid.length ? '｜痛呢度唔做：' + e.avoid.map(p => PAIN[p] || p).join('、') : ''}`);
  const from = addDays(d, -14);
  const wk = S.workouts.filter(w => w.date >= from).map(w => `- ${w.date} ${workoutName(w)} ${w.minutes} 分鐘：` + (w.exercises || []).map(e => `${e.key}${e.place === 'home' ? '(屋企)' : ''} ${e.sets.filter(s => s.done).map(s => `${s.w ?? ''}${s.w != null ? 'kg' : ''}×${s.r ?? '?'}`).join('/')}`).join('；'));
  const acts = S.activities.filter(a => a.date >= from).map(a => `- ${a.date} ${a.kind} ${a.minutes} 分鐘（${a.intensity || ''}）`);
  const plan = planDays(d, 7).map(p => `- ${p.date}：${planText(p)}`);
  const week = weekStart(d);
  const stats = weekStats(week);
  const clock = new Date().toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', hour12: false });
  const asked = recentChat().map(a => `- ${a.date} 用戶：${a.q}`);
  const next = nextTemplate();
  const schedule = C.rotation ? placedItems(C.workouts[next].exercises, ci?.pain, ci?.pref === 'home' && homeGym() ? 100 : splitPct()).filter(x => x.key)
    .map(x => `${x.place || 'gym'} ${x.key} ${setsFor(x.s, next, 'normal')}組`).join('、') : '';
  return [base, '',
    schedule ? `下一課 ${C.workouts[next].name}：${schedule}。優先跟呢份輪替，同最近實際動作對照，避免連續重複成課。按用戶最新地點調整。分兩地時先 gym 器械同鋼索，後屋企啞鈴同墊上動作。鋼索側平舉用 cableSide。全屋企可用 ${C.workouts[next].exercises.map(s => s.home).join('、')}，核對器材。` : '',
    `香港時間 ${clock}，凌晨 4 點換訓練日。今週 ${week} 至 ${addDays(week, 6)}，已記錄 gym ${stats.gym} 次、屋企 ${stats.home} 次${(C.rotation || noGym()) ? '（屋企已計入 gym）' : ''}。最近七日同今週分開計。`,
    `今日班表：${C.shifts[rosterShift(d)]?.name || '未知'}。用戶最新講嘅放假、地點、精神同時間優先。凌晨只係時間，唔可以推斷要返工。夜班水量可能同日計重疊，唔好相加。`,
    '## 今日', `- 日期 ${d}（星期${WD[pd(d).getDay()]}）`, ci ? `- 問答：班次 ${(C.shifts[ci.shift] || {}).name || ci.shift}、精神 ${ci.energy}、瞓 ${ci.sleepQ}、痛 ${PAIN[ci.pain] || ci.pain}、有 ${ci.time} 分鐘、想做 ${ci.pref}` : '- 今日未答問答',
    x.sleepH != null ? `- 尋晚瞓 ${x.sleepH} 小時` : '', x.sore && Object.keys(x.sore.r || {}).length ? `- 今日酸：${Object.keys(x.sore.r).map(k => SORE[k]).join('、')}` : '',
    '', '## 琴日同今日嘅紀錄（未記錄 = 冇輸入，唔係 0）', dayFacts(addDays(d, -1)), dayFacts(d),
    '', '## 兩個地方', `- gym：${g ? g.name : '未揀'}`, h ? `- 屋企（${h.name}）有：${Object.keys(C.equipment).filter(k => h.eq[k]).map(k => C.equipment[k].name).join('、') || '乜都冇（只可以徒手）'}${h.dbKg ? `；啞鈴一隻上晒片最重 ${h.dbKg}kg${h.plates ? `（啞鈴片：${h.plates.map(([kg, n]) => kg + 'kg×' + n).join('、')}；兩隻做到：${(dbWeights(h) || []).join('／')}kg；單手一隻上晒兩隻嘅片做到：${(dbWeights(h, true) || []).slice(-4).join('／')}kg，適合高腳杯深蹲、單手划船）` : ''}，重量唔夠就加次數或者放慢落` : ''}` : '- 未設定屋企器材',
    splitOn() ? `- 用戶揀咗嘅分配：${splitLabel(splitPct(), ci && ci.time)}` : '',
    '', '## 教練（Claude）建議，一定要跟', ...(C.coachNotes || []).map(n => '- ' + n),
    '', '## 未來 7 日計劃（App 預設；用戶講咗唔同就跟用戶）', ...plan,
    '', '## 最近 14 日 gym', ...(wk.length ? wk : ['- 冇']), '', '## 最近 14 日帶氧／活動', ...(acts.length ? acts : ['- 冇']),
    ...(asked.length ? ['', '## 之前問過 AI', ...asked] : []),
    '', '## 動作清單（key｜名｜類型｜單位｜練邊度｜邊度做得到）— plan 只可以用呢度嘅 key', ...cat
  ].filter(v => v !== '').join('\n');
}
// 同一餐嘅相（冇寫名）同文字紀錄（3 個鐘內）：將名放入相嗰條，刪走文字嗰條
function mealMate(date, slot, at, wantText) {
  return (S.meals || []).filter(m => m.date === date && m.slot === slot && !(S.deleted || {})[m.id] && Math.abs(m.at - at) <= 3 * 3600e3
    && (wantText ? m.text && m.note : !m.text && !m.note)).sort((a, b) => b.at - a.at)[0];
}
function mergeMeals() {
  (S.meals || []).filter(m => !m.text && !m.note && !(S.deleted || {})[m.id]).forEach(ph => {
    const t = mealMate(ph.date, ph.slot, ph.at, true); if (!t) return;
    ph.note = t.note; if (ph.protein == null) ph.protein = t.protein; ph.upd = Date.now();
    S.deleted[t.id] = Date.now(); S.meals = S.meals.filter(m => m.id !== t.id);
  });
}
// 底部 tab 列：漸變色 pill 彈去而家嗰個 tab
function movePill() {
  const nav = $('.tabs'); if (!nav) return;
  let p = nav.querySelector('.tab-pill');
  if (!p) { p = document.createElement('div'); p.className = 'tab-pill'; p.innerHTML = '<i></i>'; nav.prepend(p); }
  const on = nav.querySelector('.tab.on');
  p.style.opacity = on ? 1 : 0; if (!on) return;
  const x = on.offsetLeft, first = !p.dataset.x;
  if (first) p.style.transition = 'none';
  else if (p.dataset.x !== String(x)) { p.classList.remove('go'); void p.offsetWidth; p.classList.add('go'); }
  p.dataset.x = x; p.style.width = on.offsetWidth + 'px'; p.style.transform = `translateX(${x}px)`;
  if (first) requestAnimationFrame(() => requestAnimationFrame(() => { p.style.transition = ''; }));
}
addEventListener('resize', () => { const p = $('.tab-pill'); if (p) delete p.dataset.x; movePill(); });
// 外觀：auto（跟手機）／light／dark，只存喺呢部機
function themePref() { try { return localStorage.getItem('fc_theme') || 'auto'; } catch (e) { return 'auto'; } }
function applyTheme() {
  const t = themePref(), r = document.documentElement;
  if (t === 'auto') delete r.dataset.theme; else r.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? '#0e0b1f' : '#eef0fb';
}
applyTheme();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}
// 一日嘅紀錄：冇輸入就寫「未記錄」，AI 唔會當做 0
function dayFacts(d) {
  const x = S.days[d] || {}, NA = '未記錄', ci = x.checkin;
  const wk = S.workouts.filter(w => w.date === d), ac = S.activities.filter(a => a.date === d), ml = (S.meals || []).filter(m => m.date === d && !(S.deleted || {})[m.id]);
  return [`### ${d}（星期${WD[pd(d).getDay()]}）${x.restDay ? '：用戶揀咗休息日' : ''}`,
    `- 問答：${ci ? `班次 ${(C.shifts[ci.shift] || {}).name || ci.shift}、精神 ${ci.energy}、瞓 ${ci.sleepQ}、痛 ${PAIN[ci.pain] || ci.pain}、有 ${ci.time} 分鐘、想做 ${ci.pref}` : NA}`,
    `- gym：${wk.length ? wk.map(w => `${workoutName(w)}${w.minutes ? ' ' + w.minutes + ' 分鐘' : ''}：` + ((w.exercises || []).map(e => `${e.key} ${e.sets.filter(s => s.done).map(s => `${s.w ?? ''}${s.w != null ? 'kg' : ''}×${s.r ?? '?'}`).join('/')}`).join('；') || '（快速記錄，冇逐組）')).join(' | ') : NA}`,
    `- 活動：${ac.length ? ac.map(a => `${ACT_KINDS[a.kind] || a.kind} ${a.minutes} 分鐘`).join('、') : NA}`,
    `- 飲食：${ml.length ? ml.map(m => `${MEAL_SLOTS[m.slot] || ''} ${m.note || (m.ai && m.ai.desc) || '（有相，但你睇唔到相；冇寫食咩）'}${m.ai && m.ai.protein != null ? `（蛋白質約 ${m.ai.protein}g）` : ''}`).join('；') : NA}`,
    `- 瞓覺：${x.sleepH != null ? x.sleepH + ' 小時' : NA}；飲水：${x.waterMl ? x.waterMl + 'ml' : NA}；步數：${x.steps != null ? x.steps : NA}`,
    ...(x.nightWater?.length ? [`- 呢日開更嘅夜班飲水：${nightWaterTotal(d)} mL（獨立於日計）`] : []),
    `- 酸痛：${x.sore && Object.keys(x.sore.r || {}).length ? Object.keys(x.sore.r).map(k => SORE[k]).join('、') : NA}`].join('\n');
}
const AI_SYS = `你係用戶嘅健身教練，喺佢自己整嘅健身 App 入面回答。用繁體中文（香港口語），簡短、鼓勵，唔講「失敗」。
引導模式係 App 功能。提供、修改、延長或重發力量訓練時，必須附完整 plan（type=gym，包括屋企），逐個動作填 key、place、sets、reps（兩個整數，固定次數就填相同數字），沿用仍適用嘅地點同器材。用戶要撳計劃卡先開始。禁止聲稱已啟動、逐句扮引導或聲稱已寫入紀錄。只記最新訊息新報告嘅事，歷史對話只供參考。
一定要跟「原則」同「教練（Claude）建議」；唔可以建議力竭、大熱量赤字、跑步做帶氧或者游水；有痛就避開相關動作，痛持續叫佢睇醫生／物理治療師。
如果用戶想今日點練（例如時間、地點、痛、精神），就出一個今日計劃：只用「動作清單」入面嘅 key，place 只可以係 "gym" 或 "home"，要揀嗰個地方「做得到」嘅動作；gym 嘅動作排先，屋企排後；時間要夾到佢講嘅分鐘數（熱身 5 分鐘、每組連休息複合約 2.5 分鐘、其他 2 分鐘）。
重量建議參考「每個動作最近一次」同「最近 14 日 gym」，寫喺 note（例如「試 30kg」）；屋企啞鈴重量要按佢有嘅器材。
寫住「未記錄」或者冇出現嘅資料＝用戶冇輸入，唔好當做 0、唔好話佢冇做、唔好叫佢補記，只根據有記錄嘅資料講。
你睇唔到相。「飲食」有寫食咩就係已經記低咗（有相都一樣，同一餐唔好當兩餐）；寫住「有相…冇寫食咩」就直接講你睇唔到相，叫用戶講食咗咩（Claude 檢討時會睇相）。
如果建議今日唔去 gym，可以出帶氧／活動計劃（type "activity"，kind 只可以係 walk、cycle、hike、run、other）。
用戶講咗佢食咗咩、做咗咩運動、飲水、瞓覺、步數或者體重（或者叫你記錄），就放入 "log"，App 會自動記入；冇就 "log":null。只記用戶講咗嘅嘢，唔好估；運動唔知幾多分鐘就唔好記，喺 reply 問返佢；「動作清單／今日」已經有嘅唔好重複記。冇放入 log 就唔好講「記低咗」。
${USER === 'me' ? '用戶講夜班期間飲嘅水，只記 log.nightWater={date:開更日期,ml:毫升數,mode:"add"或"total"}。全更共飲用 total，單次新增用 add。相同水量唔好再放入 day。' : ''}
飲品（水、茶、檸茶、奶、豆奶、湯，酒唔計）一定要計入飲水：用 day.waterAddMl 寫今次飲多咗幾多 ml（App 會自己加落今日總數）；用戶講今日總數先用 day.waterMl。冇講份量就按常見份量估（一支約 500ml、茶餐廳凍飲約 400ml、一杯／一罐約 330ml、一碗湯約 250ml），喺 reply 講係估。食物入面嘅飲品照樣記喺 meals，同時計入飲水。App 記唔到嘅（例如器材、左右力度）就話佢知 Claude 檢討時會睇到對話。
出計劃前睇「今日」嘅 gym 紀錄：今日已經做咗嘅動作唔好再排。
用戶最新講嘅嘢最重要：佢改咗計劃、時間或者想法（例如聽日唔去 gym），就跟佢重新諗，唔好照舊用「未來 7 日計劃」或者你之前講過嘅建議。reply 第一句直接答佢問嘅問題；今日對話講過嘅嘢（例如放工時間、伸展提醒、重量）唔好再重複。
log 格式：{"meals":[{"date":"YYYY-MM-DD","slot":"breakfast|lunch|dinner|snack","note":"食咗咩"}],"activities":[{"date":"YYYY-MM-DD","kind":"walk|cycle|hike|run|badminton|recovery|other","minutes":20,"intensity":"light|moderate|vigorous","commute":false,"note":""}],"day":{"date":"YYYY-MM-DD","waterAddMl":900,"waterMl":當日總數（只係用戶講總數先用）,"sleepH":7,"steps":8000},"weight":63.5}（唔使嘅欄位唔好寫）
只回覆一個 JSON 物件，唔好有其他字：{"reply":"俾用戶睇嘅解釋（2–5 句，追問就答短啲）","log":null 或者上面格式,"plan":null 或 {"type":"gym","title":"計劃名","warmup":true,"items":[{"key":"legPress","place":"gym","sets":2,"reps":[10,12],"note":"重量／提醒"}],"cardioMin":10} 或 {"type":"activity","title":"計劃名","kind":"walk","minutes":30,"note":"點做"}}`;
function aiParse(t, strict = false) {
  t = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  const reply = String(o.reply || '').slice(0, 3000), log = o.log && typeof o.log === 'object' ? o.log : null;
  let plan = null;
  if (o.plan && o.plan.type === 'activity' && ACT_KINDS[o.plan.kind]) {
    const m = Math.round(Number(o.plan.minutes) || 30);
    return { reply, log, plan: { type: 'activity', title: String(o.plan.title || ACT_KINDS[o.plan.kind]).slice(0, 60), kind: o.plan.kind, minutes: Math.min(240, Math.max(5, m)), note: String(o.plan.note || '').slice(0, 200) } };
  }
  if (strict && o.plan && (!Array.isArray(o.plan.items) || !o.plan.items.length)) return { reply, log, plan: null, invalidPlan: true };
  if (o.plan && Array.isArray(o.plan.items)) {
    if (strict && (o.plan.items.length > 10 || !o.plan.items.every(it =>
      it && C.exercises[it.key] && ['home', 'gym'].includes(it.place) &&
      Number.isInteger(it.sets) && it.sets >= 1 && it.sets <= 5 &&
      Array.isArray(it.reps) && it.reps.length === 2 && it.reps.every(n => Number.isInteger(n) && n > 0 && n < 200) &&
      it.reps[0] <= it.reps[1]))) return { reply, log, plan: null, invalidPlan: true };
    const items = o.plan.items.filter(it => it && C.exercises[it.key]).slice(0, 10).map(it => {
      const r = Array.isArray(it.reps) ? it.reps.map(Number).filter(n => n > 0 && n < 200).slice(0, 2) : [];
      return { key: it.key, place: it.place === 'home' ? 'home' : 'gym', sets: Math.min(5, Math.max(1, Math.round(Number(it.sets) || 2))),
        reps: r.length === 2 ? r : r.length === 1 ? [r[0], r[0]] : repsFor(it.key), note: String(it.note || '').slice(0, 200) };
    });
    if (items.length) plan = { type: 'gym', warmup: o.plan.warmup !== false, title: String(o.plan.title || 'AI 今日計劃').slice(0, 60), items, cardioMin: Math.min(40, Math.max(0, Math.round(Number(o.plan.cardioMin) || 0))) };
  }
  if (plan && strict && C.rotation && splitPct() === -2 && plan.items.some(it => it.place === 'gym')) {
    for (const it of plan.items) {
      if (prefersHome(it.key) && gymHas(it.key, homeGym())) it.place = 'home';
    }
    equipmentOrder(plan.items);
  }
  return { reply, log, plan };
}
// AI 幫手記錄：食物、活動、飲水／瞓覺／步數、體重（只限最近 7 日）
function aiApplyLog(L) {
  if (!L) return [];
  const t = today(), okD = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= t && d >= addDays(t, -7)) ? d : t, done = [];
  (Array.isArray(L.meals) ? L.meals : []).slice(0, 6).forEach(m => {
    const note = String((m && m.note) || '').trim().slice(0, 200); if (!note) return;
    const date = okD(m.date), slot = MEAL_SLOTS[m.slot] ? m.slot : mealSlotNow();
    if ((S.meals || []).some(x => x.date === date && x.note === note && !(S.deleted || {})[x.id])) return;
    const ml = { id: uid(), date, at: Date.now(), slot, note, text: true, up: false, upd: Date.now(), protein: mealProtein(note), by: 'ai' };
    (S.meals = S.meals || []).push(ml); syncProtein(date);
    done.push(`${MEAL_SLOTS[slot]} ${note}`);
  });
  (Array.isArray(L.activities) ? L.activities : []).slice(0, 4).forEach(a => {
    const minutes = Math.round(Number(a && a.minutes)); if (!a || !ACT_KINDS[a.kind] || !(minutes > 0 && minutes <= 300)) return;
    const date = okD(a.date);
    if (S.activities.some(x => x.date === date && x.kind === a.kind && x.minutes === minutes)) return;
    const n = { id: uid(), at: Date.now(), date, kind: a.kind, minutes, intensity: INTENSITY[a.intensity] ? a.intensity : 'light', commute: !!a.commute, note: String(a.note || '').slice(0, 200), by: 'ai' };
    const e = actEstimate(n); if (e.kmh) n.kmh = e.kmh; if (e.kcal) n.kcal = e.kcal;
    S.activities.push(n); done.push(`${ACT_KINDS[a.kind]} ${minutes} 分鐘`);
  });
  const nw = USER === 'me' && L.nightWater;
  if (nw && ['add', 'total'].includes(nw.mode) && Number.isSafeInteger(nw.ml) && nw.ml >= 0 && nw.date === okD(nw.date)) {
    if (nw.mode !== 'total' || nightWaterTotal(nw.date) !== nw.ml) recordNightWater(nw.date, nw.ml, nw.mode);
    done.push(`夜班 ${nw.date} 共 ${nightWaterTotal(nw.date)} mL`);
  }
  const D = L.day && typeof L.day === 'object' ? L.day : null;
  if (D) {
    const date = okD(D.date), x = day(date), w = Math.round(Number(D.waterMl)), sl = Number(D.sleepH), st = Math.round(Number(D.steps));
    const add = Math.round(Number(D.waterAddMl));
    if (w > 0 && w <= 8000 && w !== x.waterMl) { x.waterMl = w; touch(x, 'waterMl'); done.push(`飲水 ${w}ml`); }
    else if (add > 0 && add <= 3000) { x.waterMl = Math.min(8000, (x.waterMl || 0) + add); touch(x, 'waterMl'); done.push(`飲水 +${add}ml（今日 ${x.waterMl}ml）`); }
    if (sl > 0 && sl <= 16 && Math.round(sl * 2) / 2 !== x.sleepH) { x.sleepH = Math.round(sl * 2) / 2; touch(x, 'sleepH'); done.push(`瞓 ${x.sleepH} 小時`); }
    if (st >= 0 && st <= 80000 && D.steps != null && D.steps !== '' && st !== x.steps) { x.steps = st; touch(x, 'steps'); done.push(`${st} 步`); }
  }
  const kg = Number(L.weight);
  const exB = S.body.find(b => b.date === t);
  if (kg >= 30 && kg <= 200 && !(exB && exB.weight === kg)) {
    const ex = exB;
    if (ex) { ex.weight = kg; ex.upd = Date.now(); } else S.body.push({ id: uid(), date: t, weight: kg, waist: null, upd: Date.now() });
    done.push(`體重 ${kg}kg`);
  }
  return done;
}
async function aiCall(user, { reasoning = true, guided = false } = {}) {
  const c = aiCfg(), P = aiProv(), model = (c.model || P.model).trim();
  const chat = Array.isArray(user);
  const body = { model, temperature: 0.4, max_tokens: 3000, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: AI_SYS }, ...(chat ? user : [{ role: 'user', content: user }])] };
  if (c.provider === 'deepseek' && model === 'deepseek-v4-pro') {
    body.thinking = { type: reasoning ? 'enabled' : 'disabled' };
    if (reasoning) { body.reasoning_effort = 'low'; body.max_tokens = 8192; }
  }
  let repairing = false;
  let originalLog = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(P.url, { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.key }, body: JSON.stringify(body) });
      if (!r.ok) {
        const error = await r.json().catch(() => ({}));
        throw new Error('HTTP ' + r.status + ' ' + (error.error?.message || error.message || ''));
      }
      const j = await r.json();
      const choice = j.choices?.[0];
      if (choice?.finish_reason === 'length') {
        if (attempt === 0) { body.max_tokens *= 2; continue; }
        throw new Error('AI 回覆超出長度上限');
      }
      const txt = choice?.message?.content?.trim();
      if (txt) {
        const result = aiParse(txt, true);
        const describesWorkout = /(?:深蹲|胸推|划船|肩推|硬拉|平板).{0,90}(?:組|×)|(?:每個|各做|每項|每個動作).{0,12}組|熱身[\s\S]*組|引導模式.{0,6}開始|第一個動作|(?:sets? of |sets? each)/i.test(result.reply);
        const needsClarification = !result.plan && !describesWorkout && /[？?]|休息|暫停/.test(result.reply);
        if (((guided && !needsClarification) || repairing || result.invalidPlan || describesWorkout) && result.plan?.type !== 'gym') {
          if (attempt) throw new Error('未能產生完整引導卡。請重試，或者講返想做嘅地點同時間。');
          repairing = true;
          originalLog = result.log;
          body.messages.push({ role: 'assistant', content: txt },
            { role: 'user', content: '請將啱啱嗰份訓練完整補成可撳嘅 plan，type=gym，沿用最新地點、全部動作同組數，reps 要兩個整數。回覆 JSON，log 留空。' });
          continue;
        }
        if (repairing) result.log = originalLog;
        if (result.plan?.type === 'gym' && guided) result.reply = '撳下面「開始（引導模式）」就會入訓練畫面。';
        if (result.reply.trim()) return Object.assign(result, { model });
      }
    }
    throw new Error('AI 傳返空白回覆');
  } catch (err) {
    if (controller.signal.aborted) throw new Error('等咗兩分鐘，AI 仍未完成回覆');
    if (err instanceof SyntaxError) throw new Error('AI 傳返嘅格式未能讀取');
    throw err;
  } finally { clearTimeout(timer); }
}
function recentChat() {
  const since = addDays(today(), -3);
  return (S.aiLog || []).filter(a => a.date >= since && a.date <= today() && a.reply &&
    (!a.type || a.type === 'report') && a.q !== DAILY_Q).sort((a, b) => a.at - b.at).slice(-16);
}
function aiAsk(q, guided) {
  const msgs = [];
  for (const a of recentChat()) {
    msgs.push({ role: 'user', content: `[${a.date}] ${a.q}` },
      { role: 'assistant', content: JSON.stringify({ reply: a.reply, plan: a.plan || null, used: !!a.used }) });
  }
  msgs.push({ role: 'user', content: q });
  msgs[0].content = aiContext() + '\n\n以下係按日期排列嘅對話，只處理最後一問，用 JSON 回覆。\n' + msgs[0].content;
  const reasoning = guided || /gym|plan|workout|train|訓練|計劃|安排|點練|做咩|做多|加重|換動作|放假|夜班|通宵|凌晨|痛|引導/i.test(q);
  return aiCall(msgs, { reasoning, guided });
}
// 只重開現有卡。涉及修改嘅要求交俾模型重新排。
function showGuidedPlan() {
  if (S.active) {
    closeModal(); UI.tab = 'train';
    if (!S.active.guided) actions.guidedOn();
    else { render(); window.scrollTo(0, 0); }
    return true;
  }
  const last = recentChat().filter(a => a.type !== 'report').at(-1);
  if (!last || last.date !== today() || last.used || last.plan?.type !== 'gym') return false;
  UI.aiQ = ''; UI.aiErr = ''; aiModal();
  const button = Array.from(document.querySelectorAll('#aiChat [data-act="aiUse"]')).find(el => el.dataset.id === last.id);
  if (!button) return false;
  button.scrollIntoView({ block: 'center' });
  button.focus({ preventScroll: true });
  return true;
}
// 🌅 每日小檢討：過咗 4 點第一次開 App 自動做一次（有 AI key 先做）
const DAILY_Q = '🌅 每日小檢討';
let dailyBusy = false;
async function aiDaily(force) {
  const d = today();
  if (!aiReady() || dailyBusy || !navigator.onLine || !S.profile.onboarded) return;
  if (!force && (S.aiLog || []).some(a => a.type === 'daily' && a.date === d)) return;
  dailyBusy = true; if (UI.tab === 'today') render();
  try {
    const r = await aiCall(aiContext() + `\n\n## 請做每日小檢討（用 JSON 回覆）\n睇琴日（${addDays(d, -1)}）同最近 7 日：reply 用 3–4 句講做得好嘅地方、一樣可以改善嘅嘢，同今日建議做咩（考慮今日班次、精神、痛同時間；今日未答問答就按班表同最近紀錄估）。如果今日適合做運動，就出今日計劃（gym 或者 activity）；應該休息就 plan 用 null。每日檢討唔會記錄任何嘢：log 一定用 null，唔好講「記低咗」或者「幫你計埋」；見到漏記就叫用戶喺 AI 對話講返。`);
    (S.aiLog = S.aiLog || []).push({ id: uid(), at: Date.now(), upd: Date.now(), date: d, type: 'daily', q: DAILY_Q, reply: r.reply, plan: r.plan, model: r.model, used: false });
    save();
  } catch (e) { UI.dailyErr = String(e.message || e).slice(0, 120); }
  dailyBusy = false; render();
}
function dailyCard() {
  if (!aiReady()) return '';
  const e = (S.aiLog || []).filter(a => a.type === 'daily' && a.date === today()).pop();
  if (!e) return `<div class="card"><h2>🌅 AI 每日小檢討</h2><p class="small muted">${dailyBusy ? '🤖 諗緊…' : UI.dailyErr ? 'AI 出錯：' + esc(UI.dailyErr) : '未做'}</p>${dailyBusy ? '' : '<button class="btn sm ghost" data-act="aiDailyNow">而家做</button>'}</div>`;
  return `<div class="card"><div class="row between"><h2>🌅 AI 每日小檢討</h2><button class="btn sm ghost" data-act="aiOpen">💬 傾多啲</button></div>
    <p class="small">${esc(e.reply).replace(/\n/g, '<br>')}</p>${aiPlanHtml(e)}</div>`;
}
function aiPlanHtml(e) {
  if (!e.plan) return '';
  if (e.plan.type === 'activity') return `<div class="card" style="margin:4px 0 0"><b>📋 ${esc(e.plan.title)}</b><p class="small">${esc(ACT_KINDS[e.plan.kind] || e.plan.kind)} ${e.plan.minutes} 分鐘${e.plan.note ? '：' + esc(e.plan.note) : ''}</p>
    ${e.used || S.activities.some(a => a.date === e.date && a.kind === e.plan.kind) ? '<p class="small muted">✅ 已記錄</p>' : `<button class="btn sm block" data-act="aiUse" data-id="${e.id}">✓ 做完，記錄</button>`}</div>`;
  return `<div class="card" style="margin:4px 0 0"><b>📋 ${esc(e.plan.title)}</b><ul class="clean small">${e.plan.items.map(it => `<li>${exLink(it.key, esc(C.exercises[it.key].name))}${placeChip(it.place)} <span class="muted">${it.sets} × ${it.reps[0]}–${it.reps[1]}${C.exercises[it.key].unit === 'sec' ? ' 秒' : ''}</span>${it.note ? `<br><span class="muted">${esc(it.note)}</span>` : ''}</li>`).join('')}</ul>
    ${e.plan.cardioMin ? `<p class="small">🏃 最後帶氧 ${e.plan.cardioMin} 分鐘</p>` : ''}
    ${e.used ? '<p class="small muted">✅ 已用呢個計劃</p>' : S.active ? '<p class="small muted">而家有訓練進行緊，完成或者取消咗先用得。</p>' : `<button class="btn sm block" data-act="aiUse" data-id="${e.id}">▶️ 開始（引導模式）</button>`}</div>`;
}
const hhmm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const daySep = d => `<div class="daysep">—— ${fmtDate(d)} ——</div>`;
const chatHtml = e => `<div class="bub me">${esc(e.q)}<div class="btime">${hhmm(e.at)}</div></div><div class="bub ai">${esc(e.reply).replace(/\n/g, '<br>')}${e.logged ? `<p class="small" style="margin:6px 0 0">📝 已記入 App：${e.logged.map(esc).join('、')}</p>` : ''}${aiPlanHtml(e)}<div class="btime">${hhmm(e.at)}</div></div>`;
function aiModal() {
  if (!aiReady()) { modal(`<h2>🤖 問 AI</h2><p>未設定 AI key：去「⚙︎ 設定 → ⚙️ 進階設定 → 問 AI」貼上 key。</p><button class="btn block" data-act="openSettings">去設定</button><div style="height:8px"></div><button class="btn block ghost" data-act="closeModal">關閉</button>`); return; }
  const t = today(), log = (S.aiLog || []).slice().sort((a, b) => a.at - b.at);
  const today_ = log.filter(a => a.date === t), past = log.filter(a => a.date < t);
  const pastDays = [...new Set(past.map(a => a.date))].slice(-7);
  const ideas = ['今日得 40 分鐘，gym 半個鐘、其餘返屋企做', '膊頭有啲痛，今日點練？', '好攰，做個輕鬆版', '部機有人用緊，幫我換'];
  modal(`<div class="row between" style="flex-wrap:nowrap"><h2 style="margin:0">🤖 問 AI</h2><button class="btn sm ghost" data-act="closeModal">✕</button></div>
    <p class="small muted" style="margin:4px 0">AI 睇晒你嘅紀錄同 Claude 嘅建議；對話會記錄俾 Claude 檢查。只供參考，有痛就停。</p>
    ${pastDays.length ? (UI.aiHist ? pastDays.map(d => daySep(d) + `<div class="chat">${past.filter(a => a.date === d).map(chatHtml).join('')}</div>`).join('') + '<button class="btn sm ghost block" data-act="aiHist">收埋之前嘅對話</button>'
      : '<button class="btn sm ghost block" data-act="aiHist">📜 睇之前嘅對話</button>') : ''}
    ${daySep(t)}
    <div class="chat" id="aiChat">${today_.length ? today_.map(chatHtml).join('')
      : `<div class="bub ai">你好！想今日點練、換動作、問食咩都得 💪<div class="opts" style="margin-top:6px">${ideas.map(x => `<button class="opt" data-act="aiIdea" data-t="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`}</div>
    ${UI.aiBusy ? '<p role="status">🤖 處理緊你嘅訊息，請稍候…</p>' : ''}
    ${UI.aiErr ? `<p role="alert">AI 出錯：${esc(UI.aiErr)}</p>` : ''}
    <div class="row" style="flex-wrap:nowrap;gap:6px;align-items:flex-end"><textarea ${UI.aiBusy ? 'readonly' : ''} id="aiQ" rows="2" style="margin:0;flex:1" placeholder="問 AI…">${esc(UI.aiQ || '')}</textarea><button class="btn" data-act="aiSend" id="aiSendBtn" style="width:auto" ${UI.aiBusy ? 'disabled' : ''}>${UI.aiBusy ? '諗緊…' : UI.aiErr ? '重試' : '送出'}</button></div>`);
  const box = $('#modalBox'); if (box) box.scrollTop = box.scrollHeight;
}
function aiWorkoutItem(it) {
  const prog = progression(it.key, it.reps), w = dbCap(it.key, it.place === 'home' ? homeGym() : curGym(), prog.w);
  return { slot: it.key, key: it.key, subFrom: null, gymFrom: null, place: splitOn() || it.place === 'home' ? it.place : undefined,
    altUsed: false, reps: it.reps, slotReps: it.reps, note: it.note || '',
    sets: Array.from({ length: it.sets }, () => ({ w: w ?? '', r: '', rpe: '', done: false })) };
}
function startAiPlan(e) {
  let t = e.plan.items.every(it => it.place === 'home') ? 'home' : nextTemplate(), pain = (day().checkin || {}).pain || 'none';
  const items = e.plan.items.map(aiWorkoutItem);
  const template = C.rotation ? matchTemplate(items.map(it => it.key), nextTemplate()) : undefined;
  if (template && t !== 'home') t = template;
  const cardio = e.plan.cardioMin ? Object.assign({ done: false }, gymCardio('normal'), { minutes: e.plan.cardioMin }) : null;
  S.active = { id: uid(), type: t, template, mode: 'normal', date: today(), startedAt: Date.now(), items, pain, gym: (curGym() || {}).name || '', ai: e.id,
    split: items.some(i => i.place === 'home') && homeGym() ? { pct: -1, home: homeGym().name } : undefined, warm: e.plan.warmup === false ? null : { done: false }, cardio, guided: true };
  e.used = true; e.upd = Date.now(); UI.gi = null;
  save(); closeModal(); UI.tab = 'train'; keepAwake(true); render(); window.scrollTo(0, 0);
}
// 🔄 換動作頁：大人體圖、同部位替代（有相）、AI 幫你揀
const itemGym = it => it.place === 'home' ? homeGym() : curGym();
const thumb = k => { const l = L.items[k]; return l && l.img === 'photo' ? `<img src="img/ex/${l.imgKey || k}-0.jpg" alt="" loading="lazy" style="width:64px;height:64px;object-fit:cover;border-radius:10px;flex:0 0 64px">` : '<div class="mealph">🏋️</div>'; };
function muscleModal() {
  const { i, k } = UI.mm, it = S.active.items[i], lv = exLv(k), canSwap = !it.sets.some(x => x.done), g = itemGym(it);
  const used = new Set(S.active.items.map(x => x.key));
  const alts = [...swapOptions(it.key, g), ...swapOptions(it.key, g, true)].filter(a => !used.has(a));
  const ai = UI.mmAi && UI.mmAi.i === i ? UI.mmAi : null;
  const row = a => `<div class="row" style="margin:8px 0;flex-wrap:nowrap;gap:8px;align-items:center">${thumb(a)}
      <button class="btn sm ghost grow" style="text-align:left" data-act="mmPreview" data-k="${a}">${a === k ? '👁 ' : ''}${esc(C.exercises[a].name)}<br><span class="small muted">${esc(musclesOf(a))}</span></button>
      ${canSwap ? `<button class="btn sm" data-act="mmSwap" data-k="${a}">換</button>` : ''}</div>`;
  modal(`<div class="row between" style="flex-wrap:nowrap"><h2 style="margin:0">${canSwap ? '🔄 換動作' : '🧍 練邊度'}</h2><button class="btn sm ghost" data-act="closeModal">✕</button></div>
    <p class="small" style="margin:6px 0">${k === it.key ? '而家做緊' : '👁 預覽'}：<b>${esc(C.exercises[k].name)}</b>${placeChip(it.place)}</p>
    ${animHtml(k)}
    <div class="body-pair sm"><div>${bodySvg('front', lv, false)}<div class="small muted" style="text-align:center">前面</div></div><div>${bodySvg('back', lv, false)}<div class="small muted" style="text-align:center">背面</div></div></div>
    <p class="small muted">🟥 主要練 · 🟧 輔助 · 💪 ${esc(musclesOf(k))}</p>
    ${k !== it.key ? `<div class="grid2">${canSwap ? `<button class="btn" data-act="mmSwap" data-k="${k}">✓ 換做呢個</button>` : ''}<button class="btn ghost" data-act="mmPreview" data-k="${it.key}">↩︎ 返去而家個動作</button></div>` : ''}
    ${canSwap ? `<h3 style="margin-top:14px">練同樣部位（${esc(g ? g.name : '')}做得到）</h3>
    ${alts.length ? alts.map(row).join('') : '<p class="small muted">呢度冇其他練同樣部位嘅動作，試吓問 AI。</p>'}
    <h3 style="margin-top:14px">🤖 唔知揀邊個？</h3>
    <div class="opts">${['部機有人用', '冇呢部機', '唔鍾意／做得唔舒服', '有啲痛'].map(t => `<button class="opt ${UI.mmWhy === t ? 'on' : ''}" data-act="mmWhy" data-t="${t}">${t}</button>`).join('')}</div>
    <button class="btn block ghost" data-act="mmAsk" ${UI.mmBusy ? 'disabled' : ''} style="margin-top:6px">${UI.mmBusy ? '🤖 諗緊…' : '🤖 AI 幫我揀替代動作'}</button>
    ${ai ? `<div class="sug small" style="margin-top:8px">${esc(ai.reply)}</div>${ai.keys.map(row).join('')}` : ''}`
    : '<p class="small muted">呢個動作已經做咗組，唔可以再換。</p>'}
    <div style="height:8px"></div><button class="btn block ghost" data-act="closeModal">關閉</button>`);
}
async function mmAsk() {
  const { i } = UI.mm, it = S.active.items[i], g = itemGym(it);
  if (!aiReady()) { toast('要先喺 ⚙︎ 設定 → 進階設定 → 問 AI 貼 key'); return; }
  UI.mmBusy = true; muscleModal();
  try {
    const others = S.active.items.filter((x, k) => k !== i).map(x => x.key).join('、');
    const q = `我而家喺${it.place === 'home' ? '屋企' : (g ? g.name : 'gym')}做緊「${C.exercises[it.key].name}」（${it.key}，練：${musclesOf(it.key)}），想換，原因：${UI.mmWhy || '冇講'}。今日其他動作：${others}（唔好揀重複）。請喺動作清單揀 1–3 個喺呢度「做得到」、練同樣主要部位嘅替代動作，放入 plan.items（type "gym"，place "${it.place === 'home' ? 'home' : 'gym'}"，sets ${it.sets.length}），reply 用 1–2 句講點解揀佢。`;
    const r = await aiAsk(q);
    const main = (C.sore.map[it.key] || [])[0];
    const keys = ((r.plan && r.plan.items) || []).map(x => x.key).filter(k => k !== it.key && C.exercises[k] && gymHas(k, g) && (!main || (C.sore.map[k] || []).includes(main)));
    UI.mmAi = { i, reply: r.reply || '', keys: [...new Set(keys)] };
    (S.aiLog = S.aiLog || []).push({ id: uid(), at: Date.now(), upd: Date.now(), date: today(), type: 'swap', q: `換動作：${C.exercises[it.key].name}（${UI.mmWhy || '冇講原因'}）`, reply: r.reply, plan: r.plan, model: r.model, used: false });
    persist();
    if (!UI.mmAi.keys.length) UI.mmAi.reply += '（AI 揀嘅動作呢度做唔到或者唔係練同一個部位，試吓上面嘅選擇）';
  } catch (e) { toast('AI 出錯：' + String(e.message || e).slice(0, 120)); }
  UI.mmBusy = false; if (UI.mm) muscleModal();
}
const musclesOf = k => (L.items[k] || {}).muscles || '';
const togetherBox = a => `<label class="row f" style="margin:0 0 10px"><input type="checkbox" data-together="1" ${a.together ? 'checked' : ''}> 👫 今次同${esc(C.partner.name)}一齊做</label>`;
// RPE 選項文字：顯示仲剩幾多下
const rpeLabel = v => v === '' ? '—' : v === 10 ? '10 力竭' : Number.isInteger(v) ? `${v}（剩${10 - v}下）` : `${v}（剩${Math.floor(10 - v)}–${Math.ceil(10 - v)}下）`;
const rpeHelp = `<details><summary>❓ RPE 係咩？</summary><p class="small">RPE = 自覺辛苦程度（1–10）。做完一組問自己：「仲可以做多幾下標準動作？」</p><ul class="clean small"><li>10：一下都做唔到（力竭）</li><li>9：仲做到 1 下</li><li>8：仲做到 2 下</li><li>7：仲做到 3 下 ← 頭 4 週目標</li><li>6 或以下：好輕鬆，下次可以加重</li></ul><p class="small muted">唔肯定可以唔揀；App 會用 RPE 判斷下次加重定減重。</p></details>`;
function vGuided() {
  const a = S.active, n = a.items.length;
  if (!n) return vSession();
  const started = a.items.some(x => x.sets.some(y => y.done));
  if (a.warm && !a.warm.done && !started) return `${warmCard(a)}<div class="grid2"><button class="btn ghost" data-act="guidedOff">📋 睇成個清單</button><span></span></div>`;
  if (UI.gi == null || UI.gi >= n) { const k = a.items.findIndex(x => curSet(x) >= 0); UI.gi = k < 0 ? n - 1 : k; }
  const i = UI.gi, it = a.items[i], ex = C.exercises[it.key], j = curSet(it), s = j >= 0 ? it.sets[j] : null;
  const total = sum(a.items.map(x => x.sets.length)), done = sum(a.items.map(x => x.sets.filter(y => y.done).length));
  const allDone = done === total;
  const prog = progression(it.key, it.reps);
  if (adj().deload[it.key]) prog.text = '🔧 教練調整：今次減 10% 重量，專心做足次數同姿勢。';
  const unit = ex.unit === 'sec' ? '秒' : '下';
    const prev = j > 0 ? it.sets[j - 1] : null;
  const nextIt = a.items.slice(i + 1).find(x => curSet(x) >= 0);
  const wu = j === 0 ? warmupText(it.key, prog.w) : '';
  return `<div class="card">
    <div class="row between small muted"><span>動作 ${i + 1} / ${n}</span><span>已完成 ${done} / ${total} 組 · ${Math.round((Date.now() - a.startedAt) / 60000)} 分鐘</span></div>
    <div class="bar" style="margin:6px 0 12px"><i style="width:${total ? Math.round(100 * done / total) : 100}%"></i></div>
    ${animHtml(it.key, 'lg')}
    <div class="gname">${exLink(it.key, esc(ex.name))}</div>
    ${it.place === 'home' && a.items[i - 1]?.place === 'gym' ? '<p>🏠 返屋企繼續，先輕鬆活動同試一組輕重量。</p>' : ''}
    ${it.subFrom ? '<span class="chip warn">因痛替代</span>' : ''}${placeChip(it.place)}
    <div class="row" style="flex-wrap:nowrap;gap:10px;align-items:center;margin:6px 0">
      <div class="body-pair mini" style="flex:0 0 120px">${bodySvg('front', exLv(it.key), false)}${bodySvg('back', exLv(it.key), false)}</div>
      <div class="grow"><div class="small">💪 練：<b>${esc(musclesOf(it.key) || '—')}</b></div>
        <button class="btn sm ghost" style="margin-top:6px" data-act="muscleMap" data-i="${i}">${it.sets.some(x => x.done) ? '🧍 睇大圖' : '🔄 換動作'}</button></div></div>
    <p class="small muted" style="margin:4px 0">✅ ${esc(ex.cue)}</p>
    <div class="sug">${esc(prog.text)}${wu ? '<br>' + esc(wu) : ''}</div>
    ${ex.unit === 'kg' ? weightGuideHtml(prog.w == null && j === 0) : ''}
    ${s ? `<div class="gset">第 ${j + 1} / ${it.sets.length} 組 · 目標 ${it.reps[0]}–${it.reps[1]} ${unit}</div>
      ${prev ? `<p class="small muted" style="margin:0 0 6px">上一組：${prev.w !== '' && prev.w != null ? esc(prev.w) + 'kg × ' : ''}${esc(prev.r)} ${unit}${prev.rpe ? ' @ RPE ' + esc(prev.rpe) : ''}</p>` : ''}
      <div class="grid3">
        <label class="f" style="margin:0">重量 kg<input type="number" inputmode="decimal" step="0.5" ${ex.unit === 'kg' ? '' : 'disabled'} data-set="${i},${j},w" value="${esc(s.w)}"></label>
        <label class="f" style="margin:0">${unit}數<input type="number" inputmode="numeric" placeholder="${it.reps[1]}" data-set="${i},${j},r" value="${esc(s.r)}"></label>
        <label class="f" style="margin:0">RPE<select data-set="${i},${j},rpe">${rpeOpts.map(v => `<option value="${v}" ${String(s.rpe) === String(v) ? 'selected' : ''}>${rpeLabel(v)}</option>`).join('')}</select></label>
      </div>
      ${rpeHelp}
      <button class="btn block xl" data-act="doneSet" data-i="${i}" data-j="${j}" style="margin-top:12px">✓ 做完第 ${j + 1} 組</button>
      <div class="grid2" style="margin-top:8px">${a.items.some((x, k) => k !== i && curSet(x) >= 0) ? `<button class="btn ghost" data-act="gDefer">⏳ 部機有人用，遲啲做</button>` : '<span></span>'}<button class="btn ghost" data-act="exSkip" data-i="${i}">⏭ 跳過呢個動作</button></div>
      <p class="small muted" style="margin:6px 0 0">撳完會自動開始休息 ${restSecs(it.key)} 秒計時。次數唔填就當做到 ${it.reps[1]} ${unit}。</p>`
    : `<div class="gset">${it.skipped ? '呢個動作跳過咗 ⏭' : '呢個動作完成 ✅'}</div>${nextIt ? `<button class="btn block xl" data-act="gGo" data-i="${a.items.indexOf(nextIt)}">下一個：${esc(C.exercises[nextIt.key].name)} →</button>` : ''}`}
    <div class="grid2" style="margin-top:12px"><button class="btn ghost" data-act="gGo" data-i="${i - 1}" ${i === 0 ? 'disabled' : ''}>← 上一個</button><button class="btn ghost" data-act="gGo" data-i="${i + 1}" ${i === n - 1 ? 'disabled' : ''}>下一個 →</button></div>
  </div>
  ${allDone ? `${cardioCard(a)}${togetherBox(a)}<div class="card hero"><div class="big">器械全部完成 🎉</div><p>${a.cardio && !a.cardio.done ? '做埋上面嘅帶氧收尾，再' : ''}伸展 5 分鐘就完成。</p><button class="btn block" data-act="finishGym">儲存訓練</button></div>` : ''}
  <div class="grid2"><button class="btn ghost" data-act="guidedOff">📋 睇成個清單</button><button class="btn ghost" data-act="finishGym">提早完成</button></div>`;
}
// 引導模式時保持螢幕唔熄（iOS 16.4+ 支援；唔支援就算）
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}

function finishGym() {
  const a = S.active;
  const done = a.items.some(it => it.sets.some(s => s.done));
  if (!done && !confirm('未剔任何一組，都要儲存嗎？')) return;
  let minutes = Math.max(1, Math.round((Date.now() - a.startedAt) / 60000));
  // 超過 2 個鐘：多數係唔記得撳完成，問返實際做咗幾耐
  if (minutes > 120) {
    const est = gymMinutes(a.items.map(it => ({ key: it.key, n: it.sets.filter(x => x.done).length || it.sets.length })), a.cardio && a.cardio.done ? a.cardio : null);
    const v = prompt(`由開始到而家已經 ${minutes} 分鐘，可能唔記得撳完成。實際做咗幾多分鐘？`, String(est));
    if (v === null) return;
    const n = Math.round(num(v));
    if (n > 0 && n < 600) minutes = n;
  }
  S.workouts.push({ id: a.id, at: Date.now(), date: a.date, type: a.type, mode: a.mode, minutes, pain: a.pain, gym: a.gym || undefined,
    split: a.split, ai: a.ai, template: a.template,
    exercises: a.items.map(it => ({ key: it.key, slot: it.slot, subFrom: it.subFrom, gymFrom: it.gymFrom || undefined, place: it.place, skipped: it.skipped || undefined, altUsed: it.altUsed, note: it.note,
      sets: it.sets.map(s => ({ w: num(s.w), r: num(s.r), rpe: num(s.rpe), done: s.done })) })) });
  if (a.together) { const w = S.workouts.find(x => x.id === a.id); if (w) w.together = true; }
  if (a.cardio && a.cardio.done) S.activities.push({ id: uid(), at: Date.now(), date: a.date, kind: a.cardio.kind, minutes: a.cardio.minutes, intensity: a.cardio.intensity, note: 'gym 後帶氧：' + a.cardio.title, together: a.together || undefined });
  const A = adj();
  a.items.forEach(it => { if (A.deload[it.key] && it.sets.some(s => s.done)) delete A.deload[it.key]; });
  S.active = null;
  stopTimer(); keepAwake(false); UI.gi = null;
  save(); checkMilestones(); UI.tab = 'today'; render(); window.scrollTo(0, 0);
  toast('訓練完成！記得飲水同食啲蛋白質 💪');
}

// ---------- 活動頁 ----------
function vActivity() {
  const ws = weekStats(weekStart(today()));
  const runs = S.activities.filter(a => a.kind === 'run');
  const longest = runs.length ? Math.max(...runs.map(a => a.minutes)) : 0;
  const ready = longest >= C.rules.commuteRunReadyMinutes;
  const wx = weatherState();
  const list = S.activities.slice().sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at).slice(0, 20);
  return `<div class="card">
    <h2>本週帶氧</h2>
    ${progressLine('中等強度分鐘（劇烈 ×2）', ws.cardio, C.targets.cardioMinutes, '')}
    <p class="small muted">輕鬆活動：${ws.light} 分鐘（唔計入目標）</p>
    ${ws.actKcal ? `<p class="small">🔥 本週活動大約燒咗 <b>${ws.actKcal} kcal</b>（估算，可能差 20–30%）</p>` : ''}
    ${wx.runBad ? '<p class="small muted">🌤️ 今日天氣唔建議戶外跑步</p>' : ''}
  </div>
  <div class="card">
    <h2>記錄活動</h2>
    <div class="quick">
      <button class="btn ghost" data-act="logAct" data-kind="walk" data-min="30">🚶 快行</button>
      <button class="btn ghost" data-act="logAct" data-kind="cycle" data-min="30">🚲 踩單車</button>
      <button class="btn ghost" data-act="logAct" data-kind="run" data-min="25" data-int="moderate">🏃 跑行交替</button>
      <button class="btn ghost" data-act="logAct" data-kind="hike" data-min="60">⛰️ 行山</button>
      <button class="btn ghost" data-act="logAct" data-kind="badminton" data-min="45">🏸 羽毛球</button>
      <button class="btn ghost" data-act="logAct" data-kind="other" data-min="30">➕ 其他</button>
    </div>
  </div>
  ${C.commute ? `<div class="card">
    <h2>🏠 ${esc(C.commute.title)}</h2>
    <p class="small muted">中大 → 大埔屋企步行大約 ${C.rules.commuteKm} km（行 ${C.commute.minutes.walk} 分／踩 ${C.commute.minutes.cycle} 分）。</p>
    ${(() => { const cm = commuteAdvice(today()); return `<div class="sug"><b>今日${cm.shift ? `（${esc(C.shifts[cm.shift] ? C.shifts[cm.shift].name : cm.shift)}）` : ''}：</b>${cm.lines.map(esc).join('<br>')}</div>`; })()}
    <div class="grid2" style="margin:8px 0"><a class="btn sm ghost" href="${mapUrl('walking')}" target="_blank" rel="noopener">🗺️ 行路路線</a><a class="btn sm ghost" href="${mapUrl('bicycling')}" target="_blank" rel="noopener">🗺️ 單車路線</a></div>
    <details><summary class="small">📖 進階、跑步準備度同安全提示</summary>
      <ul class="clean small">${C.commute.options.map(o => `<li><b>${esc(o.level)}</b>：${esc(o.text)}</li>`).join('')}</ul>
      <p class="small">最長一次跑步：<b>${longest} 分鐘</b> ${ready ? '✅ 可以試跑成程（揀涼爽日子）' : `→ 連續跑到 ${C.rules.commuteRunReadyMinutes} 分鐘先試跑成程`}</p>
      <ul class="clean small">${C.commute.safety.map(s => `<li>${esc(s)}</li>`).join('')}</ul></details>
  </div>` : ''}
  <div class="card"><h2>最近活動</h2>
    ${list.length ? list.map((a, i) => `${i === 5 ? '<details><summary class="small">睇更多</summary>' : ''}<div class="list-item"><div><b>${fmtDate(a.date)}</b> ${ACT_KINDS[a.kind] || a.kind}${a.commute ? '（通勤）' : ''} ${a.minutes} 分鐘${a.together ? ' 👫' : ''}
      <div class="small muted">${(() => { const e = actEstimate(a), k = actKcal(a); return esc(INTENSITY[a.intensity] || '') + (a.km ? ` · ${a.km} km` : '') + (e.kmh ? ` · ${e.kmh} km/h` : '') + (k ? ` · 約 ${k} kcal` : ''); })()}${a.note ? ' · ' + esc(a.note) : ''}</div></div>
      <button class="btn sm ghost" data-act="delAct" data-id="${a.id}">刪除</button></div>`).join('') + (list.length > 5 ? '</details>' : '') : '<p class="muted">未有紀錄。</p>'}
  </div>`;
}
function actModal(o) {
  const kinds = Object.entries(ACT_KINDS).map(([k, v]) => `<option value="${k}" ${k === o.kind ? 'selected' : ''}>${v}</option>`).join('');
  const ints = Object.entries(INTENSITY).map(([k, v]) => `<option value="${k}" ${k === (o.int || 'moderate') ? 'selected' : ''}>${v}</option>`).join('');
  modal(`<h2>記錄活動${o.commute ? '（通勤）' : ''}</h2>
    ${o.commute ? '<p class="small muted">通勤都計帶氧！請填實際時間同強度。</p>' : ''}
    <label class="f">類型<select id="aKind">${kinds}</select></label>
    <div class="grid2"><label class="f">分鐘<input id="aMin" type="number" inputmode="numeric" value="${o.min || 30}"></label>
    <label class="f">距離 km（可不填）<input id="aKm" type="number" inputmode="decimal" step="0.1" value="${o.km || ''}"></label></div>
    <div class="sug small" id="aEst"></div>
    <label class="f">強度<select id="aInt">${ints}</select></label>
    <label class="f">日期<input id="aDate" type="date" value="${today()}"></label>
    <label class="f">備註<input id="aNote" placeholder="例如：途經吐露港"></label>
    <label class="row f"><input type="checkbox" id="aTogether"> 👫 同${esc(C.partner.name)}一齊做</label>
    <input type="hidden" id="aCommute" value="${o.commute ? 1 : ''}"><input type="hidden" id="aQ" value="${esc(o.q || '')}">
    <div class="grid2"><button class="btn ghost" data-act="closeModal">取消</button><button class="btn" data-act="saveAct">儲存</button></div>`);
  if (o.int) $('#aInt').dataset.touched = '1';
  actEstUpdate();
}
// 記錄活動：即時計速度、卡路里，未手動揀強度就按速度自動揀
function actEstUpdate() {
  const box = $('#aEst'); if (!box) return;
  const a = { kind: $('#aKind').value, minutes: num($('#aMin').value), km: num($('#aKm').value), intensity: $('#aInt').value };
  const e0 = actEstimate(a);
  if (e0.kmh && !$('#aInt').dataset.touched) { $('#aInt').value = e0.intensity; a.intensity = e0.intensity; }
  const e = actEstimate(a);
  const parts = [];
  if (e.kmh) parts.push(`${a.kind === 'cycle' ? '🚲' : a.kind === 'run' ? '🏃' : '🚶'} 平均 <b>${e.kmh} km/h</b>`);
  if (e.kcal) parts.push(`🔥 約 <b>${e.kcal} kcal</b>`);
  else if (a.minutes) parts.push('喺「進度」記低體重，就會幫你計卡路里');
  box.innerHTML = parts.length ? parts.join(' · ') + (e.kcal ? '<div class="muted">估算，可能差 20–30%</div>' : '') : '填分鐘同 km，會幫你計速度同卡路里';
}

// ---------- 進度頁 ----------
function vProgress() {
  const weeks = weeklySummaries(12);
  const cur = weeks[weeks.length - 1];
  const lastWaist = S.body.filter(b => b.waist != null).sort((a, b) => a.date.localeCompare(b.date)).pop();
  const waistDue = !lastWaist || diffDays(lastWaist.date, today()) >= C.targets.waistEveryDays;
  const exKeys = [...new Set(S.workouts.flatMap(w => (w.exercises || []).filter(e => !e.altUsed && e.sets.some(s => s.done)).map(e => e.key)))];
  if (!exKeys.includes(UI.strengthEx) && exKeys.length) UI.strengthEx = exKeys[0];
  const ach = C.milestones.map(m => ({ ...m, on: !!S.achieved[m.id] }));
  const steps = weeks.slice(-4).map(w => w.avgSteps).filter(v => v != null);
  return `<div class="grid3" style="margin-bottom:12px">
      <div class="stat"><div class="v">${cur.gym}</div><div class="l">本週 gym</div></div>
      <div class="stat"><div class="v">${cur.cardio}</div><div class="l">本週帶氧分鐘</div></div>
      <div class="stat"><div class="v">${weekStreak()}</div><div class="l">連續達標週</div></div>
      <div class="stat"><div class="v">${gymWorkouts().length}</div><div class="l">總 gym 次數</div></div>
      <div class="stat"><div class="v">${steps.length ? Math.round(avg(steps)) : '–'}</div><div class="l">近 4 週平均步數</div></div>
      <div class="stat"><div class="v">${cur.adherence}%</div><div class="l">本週完成度</div></div>
    </div>
    <button class="btn ghost block" data-tab="stats" style="margin-bottom:12px">📊 全部統計（做咗幾多、咩動作、幾多次）</button>
    ${vInsights()}
    <div class="card">
      <h2>身體數據</h2>
      <p class="small muted">體重睇每週平均，唔好睇每日上落（飲水、食鹽都會令體重差 1kg）。${waistDue ? '<b style="color:var(--warn)">今週量一量腰圍吧（肚臍高度、呼氣後量）。</b>' : `下次量腰圍：${shortDate(addDays(lastWaist.date, C.targets.waistEveryDays))}`}</p>
      <div class="grid2"><label class="f">體重 kg<input id="bW" type="number" inputmode="decimal" step="0.1"></label>
      <label class="f">腰圍 cm<input id="bWaist" type="number" inputmode="decimal" step="0.5"></label></div>
      <button class="btn block" data-act="saveBody">儲存今日</button>
      <h3>每週平均體重</h3>${lineChart(weeks.map(w => ({ l: shortDate(w.weekStart), v: w.avgWeight })), 'kg')}
      <h3>腰圍</h3>${lineChart(S.body.filter(b => b.waist != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-12).map(b => ({ l: shortDate(b.date), v: b.waist })), 'cm')}
      <details><summary>🧪 身體組成（體育館／體脂磅報告，可選）</summary>
        <p class="small muted">每 1–2 個月量一次就夠。量之前一日要飲夠水，同一部機、同一個時間量先比較得到。</p>
        <label class="f">報告日期<input id="cDate" type="date" value="${today()}"></label>
        <div class="grid2"><label class="f">體脂率 %<input id="cFat" type="number" inputmode="decimal" step="0.1"></label>
        <label class="f">肌肉量 kg<input id="cMuscle" type="number" inputmode="decimal" step="0.1"></label></div>
        <label class="f">體重 kg（可不填）<input id="cW" type="number" inputmode="decimal" step="0.1"></label>
        <button class="btn block ghost" data-act="saveComp">儲存身體組成</button>
      </details>
      ${(() => { const c = S.body.filter(b => b.fat != null || b.muscle != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
        if (!c.length) return '';
        return `<h3>體脂率</h3>${lineChart(c.filter(b => b.fat != null).map(b => ({ l: shortDate(b.date), v: b.fat })), '%')}
          <h3>肌肉量</h3>${lineChart(c.filter(b => b.muscle != null).map(b => ({ l: shortDate(b.date), v: b.muscle })), 'kg')}`; })()}
    </div>
    <div class="card"><h2>每週 gym 次數</h2>${barChart(weeks.map(w => ({ l: shortDate(w.weekStart), v: w.gym })), C.targets.gymMin)}
      <h3>每週帶氧分鐘</h3>${barChart(weeks.map(w => ({ l: shortDate(w.weekStart), v: w.cardio })), C.targets.cardioMinutes)}</div>
    <div class="card"><h2>力量進步</h2>
      ${exKeys.length ? `<select data-act-change="strengthEx">${exKeys.map(k => `<option value="${k}" ${k === UI.strengthEx ? 'selected' : ''}>${esc(C.exercises[k].name)}</option>`).join('')}</select>
      ${strengthChart(UI.strengthEx)}` : '<p class="muted">做完第一次 gym 就會見到圖表。</p>'}
    </div>
    <div class="card"><h2>🏅 里程碑 <span class="small muted">${ach.filter(m => m.on).length}/${ach.length}</span></h2>${ach.filter(m => !m.on).slice(0, 3).map(m => `<div class="ms off">⬜ ${esc(m.text)}</div>`).join('')}
      ${ach.some(m => m.on) ? `<details><summary class="small">睇已達成（${ach.filter(m => m.on).length}）</summary>${ach.filter(m => m.on).map(m => `<div class="ms">🏅 ${esc(m.text)} <span class="small muted">${shortDate(S.achieved[m.id])}</span></div>`).join('')}</details>` : ''}</div>
    <div class="card"><h2>📷 進度相（只存喺呢部手機）</h2>
      <p class="small muted">每 ${C.targets.photoEveryDays} 日影一次：正面、側面、背面，同一個位置同燈光。相片唔會匯出，亦唔會上傳。</p>
      <div class="grid2"><select id="pAngle"><option value="front">正面</option><option value="side">側面</option><option value="back">背面</option></select>
      <label class="btn ghost" style="margin-top:4px">選擇相片<input type="file" accept="image/*" id="pFile" class="hidden"></label></div>
      <div id="photoBox" style="margin-top:10px"><p class="muted small">載入中…</p></div>
    </div>
    <div class="card"><h2>每週總結</h2>
      <table class="t"><tr><th>週</th><th>Gym</th><th>帶氧</th><th>步數</th><th>瞓</th><th>體重</th></tr>
      ${weeks.slice().reverse().filter(w => w.logDays).slice(0, 8).map(w => `<tr><td>${shortDate(w.weekStart)}</td><td>${w.gym}</td><td>${w.cardio}</td><td>${w.avgSteps ?? '–'}</td><td>${w.avgSleep ?? '–'}</td><td>${w.avgWeight ?? '–'}${w.weightChange != null ? `<br><span class="muted">${w.weightChange > 0 ? '+' : ''}${w.weightChange}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">未有資料</td></tr>'}
      </table></div>`;
}
function vInsights() {
  const ins = insights();
  const mix = activityMix(28);
  const comp = exerciseCompletion().filter(o => o.planned >= 2);
  const maxMin = Math.max(1, ...mix.list.map(m => m.minutes));
  return `<div class="card"><h2>🧠 教練觀察（自動追蹤）</h2>
    ${ins.length ? ins.map(insightHtml).join('') : '<p class="small muted">暫時冇需要調整嘅地方，繼續保持 👍（紀錄越多，觀察越準）</p>'}
    <h3>近 28 日做得多／做得少</h3>
    ${mix.list.length ? mix.list.map(m => `<div style="margin:6px 0"><div class="row between small"><span>${esc(m.label)}</span><span>${m.times} 次 · ${m.minutes} 分鐘</span></div><div class="bar"><i style="width:${Math.round(100 * m.minutes / maxMin)}%"></i></div></div>`).join('') : '<p class="small muted">未有紀錄。</p>'}
    ${mix.missing.length ? `<p class="small muted">近 28 日未做過：${mix.missing.map(esc).join('、')}</p>` : ''}
    ${comp.length ? `<h3>動作完成率</h3>${comp.sort((a, b) => a.done / a.planned - b.done / b.planned).map(o => `<div class="row between small" style="padding:3px 0"><span>${esc(o.name)}</span><span class="${o.done / o.planned < 0.5 ? 'chip warn' : 'muted'}">${o.done}/${o.planned} 次</span></div>`).join('')}` : ''}
  </div>`;
}
function strengthChart(key) {
  const ex = C.exercises[key];
  const pts = S.workouts.slice().sort((a, b) => a.date.localeCompare(b.date)).map(w => {
    const e = (w.exercises || []).find(x => x.key === key && !x.altUsed);
    if (!e) return null;
    const done = e.sets.filter(s => s.done);
    if (!done.length) return null;
    const v = ex.unit === 'kg' ? Math.max(...done.map(s => s.w || 0)) : Math.max(...done.map(s => s.r || 0));
    return { l: shortDate(w.date), v };
  }).filter(Boolean).slice(-16);
  return lineChart(pts, ex.unit === 'kg' ? 'kg（最重一組）' : ex.unit === 'sec' ? '秒' : '下');
}
function lineChart(pts, unit) {
  const p = pts.filter(x => x.v != null);
  if (p.length < 2) return `<p class="small muted">${p.length ? `目前：${p[0].v} ${unit}。` : ''}再多啲記錄就會畫到趨勢線。</p>`;
  const W = 320, H = 140, L = 32, R = 8, T = 10, B = 22;
  let lo = Math.min(...p.map(x => x.v)), hi = Math.max(...p.map(x => x.v));
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const x = i => L + (W - L - R) * i / (p.length - 1);
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const d = p.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(q.v).toFixed(1)}`).join('');
  const step = Math.ceil(p.length / 6);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(unit)} 趨勢">
    <line x1="${L}" x2="${W - R}" y1="${y(hi)}" y2="${y(hi)}" stroke="var(--line)"/><line x1="${L}" x2="${W - R}" y1="${y(lo)}" y2="${y(lo)}" stroke="var(--line)"/>
    <text x="2" y="${y(hi) + 3}">${r1(hi)}</text><text x="2" y="${y(lo) + 3}">${r1(lo)}</text>
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
    ${p.map((q, i) => `<circle cx="${x(i)}" cy="${y(q.v)}" r="3.5" fill="var(--accent)"><title>${q.l}: ${q.v}</title></circle>`).join('')}
    ${p.map((q, i) => (i % step === 0 || i === p.length - 1) ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${q.l}</text>` : '').join('')}
  </svg><p class="small muted" style="margin:0">單位：${esc(unit)} · 最新 ${p[p.length - 1].v}</p>`;
}
// ---------- 📊 統計：揀範圍，睇做咗幾多、做過咩、幾多次 ----------
const STAT_RANGES = [['4', '4 週'], ['12', '12 週'], ['all', '全部']];
function vStats() {
  const r = UI.statRange || '12', t = today();
  const from = r === 'all' ? (S.profile.startDate || t) : addDays(weekStart(t), -7 * (Number(r) - 1));
  const inR = x => x.date >= from && x.date <= t && !(S.deleted || {})[x.id];
  const wks = S.workouts.filter(inR), acts = S.activities.filter(inR).filter(a => a.kind !== 'recovery');
  const gymN = wks.filter(w => GYM_TYPES.includes(w.type)).length, homeN = wks.length - gymN;
  const doneSets = e => e.altUsed ? [] : (e.sets || []).filter(x => x.done);
  const setsN = sum(wks.map(w => sum((w.exercises || []).map(e => doneSets(e).length))));
  const actMin = sum(acts.map(a => a.minutes || 0)), km = Math.round(sum(acts.map(a => Number(a.km) || 0)) * 10) / 10;
  const days = Object.keys(S.days).filter(d => d >= from && d <= t);
  const active = new Set(wks.concat(acts).map(x => x.date)).size;
  // 每週運動分鐘（gym＋活動）
  const weeks = []; for (let w = weekStart(from); w <= t; w = addDays(w, 7)) weeks.push(w);
  const wk = weeks.slice(-26).map(w => { const e = addDays(w, 6), inW = x => x.date >= w && x.date <= e;
    return { l: shortDate(w), v: sum(wks.filter(inW).map(x => x.minutes || 0)) + sum(acts.filter(inW).map(x => x.minutes || 0)) }; });
  // 活動種類
  const kinds = {}; acts.forEach(a => { const k = kinds[a.kind] = kinds[a.kind] || { n: 0, min: 0, km: 0 }; k.n++; k.min += a.minutes || 0; k.km += Number(a.km) || 0; });
  // 每個動作
  const ex = {}; wks.forEach(w => (w.exercises || []).forEach(e => { const ds_ = doneSets(e); if (!ds_.length || !C.exercises[e.key]) return;
    const o = ex[e.key] = ex[e.key] || { n: 0, sets: 0, best: 0, last: '' }; o.n++; o.sets += ds_.length; o.best = Math.max(o.best, ...ds_.map(x => Number(x.w) || 0)); if (w.date > o.last) o.last = w.date; }));
  const exRows = Object.entries(ex).sort((a, b) => b[1].n - a[1].n || b[1].sets - a[1].sets);
  const waterOk = days.filter(d => (S.days[d].waterMl || 0) >= waterTarget(d)).length, prot3 = days.filter(d => (S.days[d].protein || 0) >= 3).length;
  const mealsN = (S.meals || []).filter(inR).length;
  return `<div class="card"><div class="row between"><h2>📊 統計</h2><button class="btn sm ghost" data-tab="progress">← 進度</button></div>
      <div class="opts">${STAT_RANGES.map(([k, l]) => `<button class="opt ${k === r ? 'on' : ''}" data-act="statRange" data-r="${k}">${l}</button>`).join('')}</div>
      <p class="small muted">${shortDate(from)} 至今</p></div>
    <div class="grid3" style="margin-bottom:12px">
      <div class="stat"><div class="v">${gymN}</div><div class="l">🏢 gym 次數</div></div>
      <div class="stat"><div class="v">${homeN}</div><div class="l">🏠 屋企訓練</div></div>
      <div class="stat"><div class="v">${setsN}</div><div class="l">💪 總組數</div></div>
      <div class="stat"><div class="v">${actMin}</div><div class="l">🚶 活動分鐘</div></div>
      <div class="stat"><div class="v">${km || '–'}</div><div class="l">📏 公里</div></div>
      <div class="stat"><div class="v">${active}</div><div class="l">🗓️ 有運動日數</div></div>
    </div>
    <div class="card"><h2>每週運動分鐘（gym＋活動）</h2>${barChart(wk, 0)}</div>
    <div class="card"><h2>做過嘅動作</h2>${exRows.length ? `<table class="t"><tr><th style="text-align:left">動作</th><th>次數</th><th>組數</th><th>最重</th><th>最近</th></tr>
      ${exRows.map(([k, o]) => `<tr><td style="text-align:left">${exLink(k, esc(C.exercises[k].name.split(' ')[0]))}</td><td>${o.n}</td><td>${o.sets}</td><td>${C.exercises[k].unit === 'kg' && o.best ? o.best + 'kg' : '–'}</td><td>${shortDate(o.last)}</td></tr>`).join('')}</table>` : '<p class="muted">呢段時間未有逐組記錄。</p>'}</div>
    <div class="card"><h2>活動</h2>${Object.keys(kinds).length ? `<table class="t"><tr><th style="text-align:left">種類</th><th>次數</th><th>分鐘</th><th>公里</th></tr>
      ${Object.entries(kinds).sort((a, b) => b[1].min - a[1].min).map(([k, o]) => `<tr><td style="text-align:left">${esc(ACT_KINDS[k] || k)}</td><td>${o.n}</td><td>${o.min}</td><td>${o.km ? Math.round(o.km * 10) / 10 : '–'}</td></tr>`).join('')}</table>` : '<p class="muted">呢段時間未有活動記錄。</p>'}</div>
    <div class="card"><h2>習慣</h2><table class="t">
      <tr><td style="text-align:left">💧 飲水達標</td><td>${waterOk} 日</td></tr>
      <tr><td style="text-align:left">🍳 三餐都有蛋白質</td><td>${prot3} 日</td></tr>
      <tr><td style="text-align:left">🥗 食物記錄</td><td>${mealsN} 餐</td></tr></table>
      <p class="small muted">冇記錄嘅日子唔計。</p></div>`;
}
function barChart(pts, target) {
  const W = 320, H = 130, L = 8, R = 8, T = 14, B = 22;
  const hi = Math.max((target || 0) * 1.2, ...pts.map(p => p.v || 0), 1);
  const bw = (W - L - R) / pts.length;
  const y = v => T + (H - T - B) * (1 - v / hi);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="每週數據">
    ${target ? `<line x1="${L}" x2="${W - R}" y1="${y(target)}" y2="${y(target)}" stroke="var(--warn)" stroke-dasharray="4 4"/>
    <text x="${W - R}" y="${y(target) - 3}" text-anchor="end">目標 ${target}</text>` : ''}
    ${pts.map((p, i) => `<rect x="${L + i * bw + Math.min(3, bw / 6)}" y="${y(p.v || 0)}" width="${Math.max(1, bw - Math.min(6, bw / 3))}" height="${Math.max(0, H - B - y(p.v || 0))}" rx="3" fill="${!target || (p.v || 0) >= target ? 'var(--accent)' : 'var(--blue)'}"><title>${p.l}: ${p.v}</title></rect>`).join('')}
    ${pts.map((p, i) => i % 2 === pts.length % 2 ? '' : `<text x="${L + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${p.l}</text>`).join('')}
  </svg>`;
}

// ---------- 相片（IndexedDB，只存本機） ----------
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fc_photos' + SFX, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function photoTx(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('photos', mode); const st = tx.objectStore('photos');
    const out = fn(st);
    tx.oncomplete = () => res(out && out.result); tx.onerror = () => rej(tx.error);
  });
}
async function shrink(file, max = 1080, q = 0.85) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', q));
}

// ---------- 食物相：上載去私人 repo 嘅 meals/，等 Claude「睇最新 log」時分析 ----------
const MEAL_SLOTS = { breakfast: '🌅 早餐', lunch: '☀️ 午餐', dinner: '🌙 晚餐', snack: '🍪 小食／宵夜' };
const mealSlotNow = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 21 ? 'dinner' : 'snack'; };
const blobB64 = b => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.onerror = () => rej(f.error); f.readAsDataURL(b); });
const mealPath = m => `meals${SFX ? '-' + USER : ''}/${m.date}/${m.id}.jpg`;
const ghContents = (path, opts = {}) => fetch(`https://api.github.com/repos/${SY.repo}/contents/${path}`, Object.assign({ cache: 'no-store' }, opts, {
  headers: { Authorization: `Bearer ${SY.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } }));
let mealUploading = false;
async function uploadMeals() {
  if (!syncReady() || !navigator.onLine || mealUploading) return;
  const todo = (S.meals || []).filter(m => !m.up && !m.text && !(S.deleted || {})[m.id]);
  if (!todo.length) return;
  mealUploading = true;
  try {
    for (const m of todo) {
      const rec = await photoTx('readonly', st => st.get(m.id));
      if (!rec || !rec.blob) continue;   // 相喺另一部機，由嗰部機上載
      const r = await ghContents(mealPath(m), { method: 'PUT', body: JSON.stringify({ message: `meal ${m.date} ${MEAL_SLOTS[m.slot] || ''}`, content: await blobB64(rec.blob) }) });
      if (r.ok || r.status === 422) { m.up = true; m.upd = Date.now(); m.path = mealPath(m); try { await photoTx('readwrite', st => st.delete(m.id)); } catch (e) {} }
      else if (r.status === 401 || r.status === 403) break;
    }
  } catch (e) { /* 冇網：下次再試 */ }
  mealUploading = false;
  save(); if (UI.tab === 'food') render();
}
async function deleteRemoteMeal(m) {
  try {
    const r = await ghContents(mealPath(m));
    if (!r.ok) return;
    const { sha } = await r.json();
    await ghContents(mealPath(m), { method: 'DELETE', body: JSON.stringify({ message: `delete meal ${m.date}`, sha }) });
  } catch (e) {}
}
let mealUrls = [];
const mealRemote = {};   // 已上載嘅相：要睇先由私人 repo 攞，唔存喺手機
async function fillMeals() {
  const imgs = document.querySelectorAll('img[data-meal]');
  mealUrls.forEach(u => URL.revokeObjectURL(u)); mealUrls = [];
  for (const el of imgs) {
    const id = el.dataset.meal, m = (S.meals || []).find(x => x.id === id), none = () => el.replaceWith(Object.assign(document.createElement('div'), { className: 'mealph', textContent: '🍽️' }));
    try {
      const rec = await photoTx('readonly', st => st.get(id));
      if (rec && rec.blob) { const u = URL.createObjectURL(rec.blob); mealUrls.push(u); el.src = u; continue; }
      if (mealRemote[id]) { el.src = mealRemote[id]; continue; }
      if (!m || !m.up || !syncReady() || !navigator.onLine) { none(); continue; }
      const r = await ghFetch({ headers: { Accept: 'application/vnd.github.raw' } }, m.path || mealPath(m));
      if (!r.ok) { none(); continue; }
      el.src = mealRemote[id] = URL.createObjectURL(await r.blob());
    } catch (e) { none(); }
  }
}
let photoUrls = [];
async function fillPhotos() {
  const box = $('#photoBox'); if (!box) return;
  try {
    // 只讀身形相：唔好將食物相都讀入嚟（會越嚟越慢）
    const mealIds = new Set((S.meals || []).map(m => m.id)), keys = ((await photoTx('readonly', st => st.getAllKeys())) || []).filter(k => !mealIds.has(k));
    const all = [];
    for (const k of keys) { const p = await photoTx('readonly', st => st.get(k)); if (p && p.kind !== 'meal') all.push(p); }
    photoUrls.forEach(u => URL.revokeObjectURL(u)); photoUrls = [];
    if (!all.length) { box.innerHTML = '<p class="muted small">未有相片。</p>'; return; }
    const byDate = {};
    all.forEach(p => { (byDate[p.date] = byDate[p.date] || {})[p.angle] = p; });
    const dates = Object.keys(byDate).sort().reverse();
    const names = { front: '正面', side: '側面', back: '背面' };
    box.innerHTML = dates.map(d => `<p class="small"><b>${fmtDate(d)}</b></p><div class="photos">${['front', 'side', 'back'].map(a => {
      const p = byDate[d][a];
      if (!p) return `<figure><div style="aspect-ratio:3/4;border-radius:10px;background:var(--card2)"></div><figcaption>${names[a]}</figcaption></figure>`;
      const u = URL.createObjectURL(p.blob); photoUrls.push(u);
      return `<figure><img src="${u}" alt="${names[a]}"><figcaption>${names[a]} <a href="#" data-act="delPhoto" data-id="${p.id}" style="color:var(--danger)">刪</a></figcaption></figure>`;
    }).join('')}</div>`).join('');
  } catch (e) { box.innerHTML = '<p class="muted small">呢個瀏覽器唔支援相片儲存。</p>'; }
}

// ---------- 動作圖鑑 ----------
const L = window.LIBRARY || { groups: {}, items: {} };
const SVG_POSES = {
  birdDog: [
    '<circle cx="52" cy="50" r="8"/><path d="M60 56 L120 58 M68 57 L68 104 M120 58 L120 104 L150 104"/>',
    '<circle cx="52" cy="50" r="8"/><path d="M60 56 L120 58 M68 57 L22 50 M120 58 L178 54 M120 58 L120 104 L150 104"/><path d="M68 57 L68 104" opacity=".35"/>'
  ],
  chestStretch: [
    '<rect x="44" y="6" width="8" height="104" fill="currentColor" stroke="none" opacity=".35"/><circle cx="100" cy="24" r="9"/><path d="M100 33 L100 72 L92 108 M100 72 L108 108 M100 40 L60 40 L60 16"/>',
    '<rect x="44" y="6" width="8" height="104" fill="currentColor" stroke="none" opacity=".35"/><circle cx="116" cy="28" r="9"/><path d="M114 37 L104 72 L92 108 M104 72 L124 108 M112 44 L60 40 L60 16"/>'
  ],
  neckStretch: [
    '<circle cx="100" cy="24" r="10"/><path d="M100 34 L100 76 L88 110 M100 76 L112 110 M100 42 L76 70 M100 42 L124 70"/>',
    '<circle cx="113" cy="30" r="10"/><path d="M100 34 L100 76 L88 110 M100 76 L112 110 M100 42 L76 70 M100 42 L128 26 L118 22"/>'
  ]
};
function animHtml(key, cls = '') {
  const it = L.items[key];
  if (!it) return '';
  if (it.equipmentPhoto) return `<div class="anim ${cls}"><img src="img/eq/${it.equipmentPhoto}.jpg" alt="${esc(it.zh)}器械參考圖" loading="lazy"></div>`;
  if (it.img === 'photo') return `<div class="anim ${cls}"><img src="img/ex/${it.imgKey || key}-0.jpg" alt="${esc(it.zh)} 開始姿勢" loading="lazy"><img class="b" src="img/ex/${it.imgKey || key}-1.jpg" alt="${esc(it.zh)} 完成姿勢" loading="lazy"></div>`;
  const p = SVG_POSES[key];
  if (!p) return '';
  return `<div class="anim svg ${cls}"><svg viewBox="0 0 200 120" role="img" aria-label="${esc(it.zh)} 示範"><g class="a">${p[0]}</g><g class="b">${p[1]}</g><path d="M8 110 L192 110" opacity=".3"/></svg></div>`;
}
const exLink = (key, text) => L.items[key] ? `<button class="exlink" data-act="exInfo" data-k="${key}">${text} <span class="i">ⓘ</span></button>` : text;
function usedIn(key) {
  return Object.entries(C.workouts).filter(([k]) => !C.rotation || C.rotation.includes(k)).flatMap(([, w]) => {
    const s = w.exercises.find(x => x.key === key || x.home === key);
    if (!s) return [];
    const reps = repsOf(s, key);
    return [`${w.name}（${s.sets} × ${reps[0]}–${reps[1]}）`];
  })
    .concat(C.homeCircuit.keys.includes(key) ? [C.homeCircuit.name] : [], C.recovery.keys.includes(key) ? [C.recovery.name] : []);
}
function exModal(key) {
  const it = L.items[key]; if (!it) return;
  const ex = C.exercises[key];
  const used = usedIn(key);
  const yt = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${it.en} 教學`);
  modal(`${animHtml(key, 'lg')}
    <p class="small muted" style="margin:6px 0 0">${it.equipmentPhoto ? '器械參考圖' : it.img !== 'photo' ? '簡單線條示範' : it.swap ? '相片會自動喺左右兩邊之間切換' : '相片會自動喺「開始」同「完成」姿勢之間切換'}</p>
    <h2 style="margin:10px 0 0">${esc(it.zh)}</h2>
    <div class="muted">${esc(it.en)}</div>
    <p class="small"><b>練邊度：</b>${esc(it.muscles)}</p>
    ${it.note ? `<p class="small muted">💡 ${esc(it.note)}</p>` : ''}
    ${it.find ? `<p class="small"><b>🔍 喺 gym 點認：</b>${esc(it.find)}</p>` : ''}
    <h3>步驟</h3><ol class="clean">${it.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    ${ex ? `<p class="small">✅ <b>重點：</b>${esc(ex.cue)}</p>` : ''}
    <h3>常見錯誤</h3><ul class="clean small">${it.mistakes.map(x => `<li>❌ ${esc(x)}</li>`).join('')}</ul>
    ${ex ? `<p class="small">🔁 <b>冇呢部機／做唔到：</b>${esc(ex.sub)}</p><p class="small muted">休息：${esc(ex.rest)}</p>` : ''}
    ${ex && ex.unit === 'kg' ? weightGuideHtml(false) : ''}
    ${used.length ? `<p class="small"><b>📅 喺你計劃入面：</b>${used.map(esc).join('、')}</p>` : ''}
    ${it.video ? `<a class="btn block" href="${esc(it.video)}" target="_blank" rel="noopener">▶️ 你跟開嘅示範片</a><div style="height:8px"></div>` : ''}
    <a class="btn block blue" href="${yt}" target="_blank" rel="noopener">▶️ YouTube 搵教學片</a>
    ${it.credit ? `<p class="small muted" style="margin-top:8px">${esc(it.credit)}</p>` : ''}
    <div style="height:8px"></div><button class="btn block ghost" data-act="closeModal">關閉</button>`);
  const box = $('#modalBox'); if (box) box.scrollTop = 0;
}
function vLibrary() {
  const g = UI.libGroup || 'all';
  const plan = new Set(C.phases[phase()].rotation.flatMap(t => C.workouts[t].exercises.flatMap(s => [s.key, s.home].filter(Boolean))));
  const entries = Object.entries(L.items).filter(([, it]) => g === 'all' || (g === 'plan' ? false : it.group === g) || (g === 'plan'));
  const list = g === 'plan' ? entries.filter(([k]) => plan.has(k)) : entries;
  return `<div class="card">
    <div class="row between"><h2>📖 動作圖鑑</h2><button class="btn sm ghost" data-tab="train">← 訓練</button></div>
    <input id="libSearch" placeholder="搜尋：腿推、chest、伸展…" autocomplete="off" value="${esc(UI.libQ || '')}">
    <div class="opts" style="margin-top:8px">
      <button class="opt ${g === 'all' ? 'on' : ''}" data-act="libGroup" data-g="all">全部</button>
      <button class="opt ${g === 'plan' ? 'on' : ''}" data-act="libGroup" data-g="plan">⭐ 而家計劃</button>
      ${Object.entries(L.groups).map(([k, v]) => `<button class="opt ${g === k ? 'on' : ''}" data-act="libGroup" data-g="${k}">${v}</button>`).join('')}
    </div>
  </div>
  <div id="libList">${list.map(([k, it]) => `<button class="libitem" data-act="exInfo" data-k="${k}" data-text="${esc((it.zh + ' ' + it.en + ' ' + it.muscles + ' ' + (L.groups[it.group] || '')).toLowerCase())}">
      ${animHtml(k, 'sm')}
      <span class="grow"><b>${esc(it.zh)}</b>${plan.has(k) ? ' <span class="chip ok">計劃</span>' : ''}<br><span class="small muted">${esc(it.en)}</span><br><span class="small muted">${esc(it.muscles)}</span></span>
    </button>`).join('')}</div>
  <p class="small muted" style="text-align:center">${esc(L.credit || '')}</p>`;
}
function filterLibrary() {
  const q = (UI.libQ || '').trim().toLowerCase();
  document.querySelectorAll('#libList .libitem').forEach(el => { el.classList.toggle('hidden', !!q && !el.dataset.text.includes(q)); });
}

// ---------- 飲食頁 ----------
// 食物文字估有冇蛋白質（關鍵字，只係大概；冇字嘅相留俾 Claude 判斷）
const PROTEIN_NOT = /奶茶|雞尾|豬仔包|牛角|牛油|豬油|蛋撻|雞蛋仔|蛋糕|蛋卷|蛋散|雞精/g;
const PROTEIN_YES = /雞|豬|牛|魚|蝦|蟹|蛋|豆腐|豆漿|豆乾|乳酪|鮮奶|芝士|肉|叉燒|鴨|鵝|羊|排骨|火腿|腸|扒|吞拿|帶子|魷|蜆|蠔|whey|protein/i;
const mealProtein = note => note ? PROTEIN_YES.test(note.replace(PROTEIN_NOT, '')) : null;
// 有蛋白質嘅餐自動剔「蛋白質」格（最多 3 格，手動剔多咗唔會減）
function syncProtein(d, down) {
  const x = day(d), n = Math.min(3, (S.meals || []).filter(m => m.date === d && m.protein === true).length);
  const v = down ? Math.min(x.protein || 0, n) : Math.max(x.protein || 0, n);
  if (v !== (x.protein || 0)) { x.protein = v; touch(x, 'protein'); }
}
// 夜班跟開更日期。每筆獨立保留，跨裝置合併時同一筆只計一次。
function nightWaterDate(now = new Date()) {
  const hk = new Date(now.getTime() + 8 * 3600000);
  const calendar = hk.toISOString().slice(0, 10);
  const start = toMin(shiftTimes().night?.start || '23:00');
  return hk.getUTCHours() * 60 + hk.getUTCMinutes() < start ? addDays(calendar, -1) : calendar;
}
function nightWaterTotal(d) {
  return [...(S.days[d]?.nightWater || [])].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .reduce((total, e) => e.mode === 'total' ? e.ml : total + e.ml, 0);
}
function recordNightWater(d, ml, mode) {
  const x = day(d);
  (x.nightWater = x.nightWater || []).push({ id: uid(), at: Date.now(), ml, mode });
}
function nightWaterCard() {
  const d = UI.nightDate || nightWaterDate();
  return `<div class="card"><h2>🌙 夜班飲水</h2>
    <label class="f">開更日期<input type="date" id="nightDate" value="${esc(d)}"></label>
    <p>呢更共 <b>${nightWaterTotal(d)} mL</b> · 跨凌晨 4 點繼續計，獨立於每日飲水。</p>
    <label class="f">水量（mL）<input id="nightMl" type="number" min="0" step="1" inputmode="numeric" placeholder="例如 250"></label>
    <div class="grid2"><button class="btn" data-act="nightWater" data-mode="add">加今次飲水</button>
    <button class="btn ghost" data-act="nightWater" data-mode="total">設定全更總量</button></div></div>`;
}
function vFood() {
  const x = day();
  const tgt = waterTarget();
  const N = C.nutrition;
  const meals = (S.meals || []).filter(m => m.date === today() && !(S.deleted || {})[m.id]).sort((a, b) => a.at - b.at);
  const synced = m => syncReady() && SY.lastSync && SY.lastSync >= m.at && !SY.lastError;
  const status = m => m.text ? (synced(m) ? '☁️ 已同步，Claude 收到' : syncReady() ? '⏳ 同步緊…（有網會自動上）' : '📱 只喺呢部機（開咗同步先會上載）')
    : m.up ? '☁️ 已上載，Claude 睇得到' : syncReady() ? '⏳ 等上載（有網會自動上）' : '📱 只喺呢部機（開咗同步先會上載）';
  return `${C.nutritionGoal ? `<div class="card"><h2>🎯 飲食目標</h2><p class="small">${esc(C.nutritionGoal)}</p></div>` : ''}<div class="card">
    <div class="row between"><h2>📸 食物相</h2><span class="small muted">每餐影一張</span></div>
    <p class="small muted">影相或者寫低食咩就得。相上載咗去私人 repo 就會喺手機刪走，唔佔手機位。</p>
    ${opts('mealSlot', MEAL_SLOTS, UI.mealSlot || mealSlotNow())}
    <input id="mealNote" placeholder="寫低食咩，例如：雞扒飯、走甜奶茶" value="${esc(UI.mealDraft || '')}" style="margin:8px 0">
    <div class="grid2"><button class="btn" data-act="saveMealText">✅ 確認記錄（冇相都得）</button><label class="btn">📸 影相／揀相<input type="file" accept="image/*" id="mealFile" class="hidden"></label></div>
    ${meals.length ? meals.map(m => `<div class="list-item" style="align-items:center">${m.text ? '<div class="mealph">📝</div>' : `<img class="mealph" data-meal="${m.id}" alt="">`}
      <div class="grow"><b>${esc(MEAL_SLOTS[m.slot] || '')}</b>${m.note ? ` <span class="small">${esc(m.note)}</span>` : ''}
      ${m.ai ? `<div class="small">🤖 ${esc(m.ai.desc)}${m.ai.protein != null ? ` · 蛋白質約 ${m.ai.protein}g` : ''}${m.ai.kcal ? ` · 約 ${m.ai.kcal} kcal` : ''}</div>` : `<div class="small muted">${status(m)}</div>`}
      <button class="chip" data-act="mealProtein" data-id="${m.id}" style="margin-top:4px;border:0;cursor:pointer">${m.protein === true ? '🍳 有蛋白質' : m.protein === false ? '⚪ 冇乜蛋白質' : '❓ 等 Claude 判斷'}</button></div>
      <button class="btn sm ghost" data-act="delMeal" data-id="${m.id}">刪除</button></div>`).join('') : '<p class="small muted" style="margin-top:8px">今日未有食物相。</p>'}
    ${syncReady() ? '' : '<p class="small" style="color:var(--warn)">要喺 ⚙︎ 設定開「多裝置同步」，相先會上載俾 Claude 睇。</p>'}
  </div>
  <div class="card hero">
    <h2>💧 今日飲水</h2>
    <div class="big">${r1(x.waterMl / 1000)} / ${tgt / 1000} L</div>
    <div class="bar"><i style="width:${Math.min(100, 100 * x.waterMl / tgt)}%"></i></div>
    ${tgt > C.targets.waterMl ? '<p class="small muted">今日有運動，目標多咗 0.5L。</p>' : ''}
    <div class="grid3"><button class="btn ghost" data-act="water" data-ml="-250">−250</button><button class="btn" data-act="water" data-ml="250">+250ml</button><button class="btn" data-act="water" data-ml="500">+500ml</button></div>
  </div>
  ${USER === 'me' ? nightWaterCard() : ''}
  <div class="card"><h2>🍳 蛋白質（每餐一份）</h2>
    <p class="small muted">每餐一份掌心大：蛋、肉、魚、豆腐、奶都得。</p>
    <div class="grid3">${[1, 2, 3].map(n => `<button class="check ${x.protein >= n ? 'on' : ''}" data-act="protein" data-n="${n}"><span class="ic">${['🌅', '☀️', '🌙'][n - 1]}</span>${['第 1 餐', '第 2 餐', '第 3 餐'][n - 1]}</button>`).join('')}</div>
    <p class="small muted">${esc(N.shakeNote)}</p></div>
`;
}

// ---------- 設定 / 匯出 ----------
function settingsModal() {
  const p = S.profile;
  modal(`<h2>設定</h2>
    <label class="f">暱稱<input id="sName" value="${esc(p.nickname)}" maxlength="20"></label>
    <div class="grid2"><label class="f">身高 cm<input id="sH" type="number" value="${esc(p.heightCm)}"></label>
    <label class="f">開始日期<input id="sStart" type="date" value="${esc(p.startDate)}"></label></div>
    <label class="row f"><input type="checkbox" id="sGf" ${p.gfMode ? 'checked' : ''}> 同${esc(C.partner.name)}一齊做運動</label>
    ${C.commute ? `<label class="f">屋企位置<input id="sHome" value="${esc(p.home || '')}" placeholder="${esc(C.commute.homeDefault)}"></label>` : ''}
    <button class="btn block" data-act="saveSettings">儲存設定</button>
    <h3 style="margin-top:16px">🎨 外觀</h3>
    <div class="seg" style="grid-template-columns:repeat(3,1fr)">${[['auto', '跟手機'], ['light', '☀️ 淺色'], ['dark', '🌙 深色']].map(([k, v]) => `<button class="seg-b ${themePref() === k ? 'on' : ''}" data-act="setTheme" data-t="${k}">${v}</button>`).join('')}</div>
    <div style="height:12px"></div>
    <div class="grid2"><button class="btn ghost" data-act="openRoster">📅 班表</button><button class="btn ghost" data-act="openGyms">🏢 我嘅 gym</button></div>
    <h3 style="margin-top:20px">🤖 想 Claude 改咩？</h3>
    <textarea id="sNote" placeholder="可以唔填，例如：晚更好難去 gym">${esc(S.noteForClaude)}</textarea>
    <div class="row between" style="margin:-4px 0 10px"><span class="small muted" id="sNoteState">打字會自動儲存</span><button class="btn sm" data-act="saveNote">💾 儲存</button></div>
    <details class="adv"><summary><b>⚙️ 進階設定</b></summary>
      <label class="f">訓練階段<select id="sPhase"><option value="auto" ${p.phaseOverride === 'auto' ? 'selected' : ''}>自動（建議）</option><option value="1" ${p.phaseOverride === '1' ? 'selected' : ''}>固定第 1 階段</option><option value="2" ${p.phaseOverride === '2' ? 'selected' : ''}>固定第 2 階段</option></select></label>
      <button class="btn block ghost" data-act="saveSettings">儲存階段</button>
      <h3 style="margin-top:16px">☁️ 同步（GitHub 私人 repo）</h3>
      <p class="small" id="syncStatus">${esc(syncStatusText())}</p>
      <label class="f">Repo<input id="syRepo" value="${esc(SY.repo || 'benleung2004/fitness-data')}" autocapitalize="off" autocorrect="off"></label>
      <label class="f">呢部機個名<input id="syName" value="${esc(SY.name || '')}" placeholder="例如 iPhone"></label>
      <label class="f">GitHub Token（只存喺呢部機）<input id="syToken" type="password" autocomplete="off" autocapitalize="off" placeholder="${SY.token ? '已設定（想換先填）' : 'github_pat_…'}"></label>
      <div class="grid2"><button class="btn" data-act="connectSync">${SY.token ? '儲存並同步' : '連接並同步'}</button><button class="btn ghost" data-act="syncNowBtn" ${syncReady() ? '' : 'disabled'}>立即同步</button></div>
      ${SY.token ? '<div style="height:8px"></div><button class="btn sm danger" data-act="disconnectSync">喺呢部機中斷同步</button>' : ''}
      <h3 style="margin-top:16px">🤖 問 AI</h3>
      <p class="small muted">${aiReady() ? `✅ 已設定（${esc(aiProv().name)}）。` : ''}Key 只存喺呢部機。</p>
      <label class="f">用邊間<select id="aiProv">${Object.entries(AI_PROVIDERS).map(([k, v]) => `<option value="${k}" ${(aiCfg().provider || 'deepseek') === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
      <label class="f">API key<input id="aiKey" type="password" autocomplete="off" autocapitalize="off" placeholder="${aiReady() ? '已設定（想換先填）' : 'sk-…'}"></label>
      <label class="f">模型（留空 = 預設）<input id="aiModel" value="${esc(aiCfg().model || '')}" placeholder="${esc((aiProv() || AI_PROVIDERS.deepseek).model)}" autocapitalize="off" autocorrect="off"></label>
      <div class="grid2"><button class="btn" data-act="aiSaveKey">儲存</button>${aiReady() ? '<button class="btn danger" data-act="aiClearKey">刪除 key</button>' : '<span></span>'}</div>
      <h3 style="margin-top:16px">👫 ${esc(C.partner.name)}嘅連結</h3>
      <div class="row" style="flex-wrap:nowrap;gap:6px"><input readonly value="${esc(partnerUrl())}" style="margin:0;flex:1;min-width:0"><button class="btn sm" data-act="copyPartnerUrl">複製</button></div>
      <h3 style="margin-top:16px">🔧 自動調整</h3>
      ${adjustList().length ? adjustList().map(a => `<div class="list-item"><span class="small">${esc(a.text)}</span><button class="btn sm ghost" data-act="resetAdjust" data-k="${esc(a.k)}">還原</button></div>`).join('') : '<p class="small muted">未有。</p>'}
      <h3 style="margin-top:16px">📤 匯出／備份</h3>
      <button class="btn block ghost" data-act="exportClaude">📤 匯出 JSON（俾 Claude／備份）</button>
      <div style="height:8px"></div>
      <button class="btn block ghost" data-act="copySummary">📋 複製文字摘要</button>
      <div style="height:8px"></div>
      <label class="btn block ghost">📥 匯入 JSON 備份<input type="file" accept="application/json,.json" id="importFile" class="hidden"></label>
      <p class="small muted">本機保護：${UI.persisted ? '✅ 已啟用永久儲存' : '未確認（加入主畫面會較穩陣）'}</p>
      <div style="height:8px"></div>
      <button class="btn block danger" data-act="resetAll">清除全部資料</button>
      <p class="small muted" style="text-align:center">版本 ${esc(C.version)}</p>
    </details>
    <div style="height:8px"></div><button class="btn block ghost" data-act="closeModal">關閉</button>`);
}
function exportData() {
  return {
    app: 'fitness-coach', user: USER, shiftNames: Object.fromEntries(Object.entries(C.shifts).map(([k, v]) => [k, v.name])), exportedAt: new Date().toISOString(), configVersion: C.version,
    noteForClaude: S.noteForClaude, noteUpd: S.noteUpd || 0, deleted: S.deleted || {}, reviewSeen: S.reviewSeen || '', lastBackup: S.lastBackup || '',
    current: { phase: phase(), week: weekNo(), nextTemplate: nextTemplate(), weekStreak: weekStreak() },
    insights: insights().map(({ id, level, title, detail }) => ({ id, level, title, detail })),
    activityMix: activityMix(28),
    exerciseCompletion: exerciseCompletion().map(({ key, name, planned, done }) => ({ key, name, planned, done })),
    adjustments: adj(), adjustLog: S.adjustLog || [], dismissedInsights: S.insightSeen || {},
    weeklySummaries: weeklySummaries(12),
    roster: S.roster || {}, gfRoster: S.gfRoster || {}, shiftTimes: S.shiftTimes || null, shiftTimesEffective: shiftTimes(), plan7: planDays(today(), 7).map(p => ({ date: p.date, shift: p.shift, gfShift: (partnerShift(p.date) || {}).s || null, kind: p.kind, text: planText(p), together: togetherText(p.date) })),
    meals: S.meals || [], gyms: S.gyms || [], gymSel: S.gymSel || null, split: S.split || null, aiLog: S.aiLog || [], claudeAck: S.claudeAck || null,
    profile: S.profile, body: S.body, workouts: S.workouts, activities: S.activities, days: S.days, achieved: S.achieved
  };
}
async function exportClaude() {
  const json = JSON.stringify(exportData(), null, 2);
  const name = `fitness-log-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function summaryText() {
  const w = weeklySummaries(8).filter(x => x.logDays);
  const recent = S.workouts.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const lines = [`# 健身紀錄摘要（${today()}）`, `第 ${weekNo()} 週 · 第 ${phase()} 階段 · 總 gym ${gymWorkouts().length} 次 · 連續達標 ${weekStreak()} 週`, ''];
  if (S.noteForClaude) lines.push(`## 我想調整`, S.noteForClaude, '');
  const ins = insights();
  if (ins.length) { lines.push('## App 自動觀察'); ins.forEach(i => lines.push(`- [${i.level}] ${i.title}：${i.detail}`)); lines.push(''); }
  const mix = activityMix(28);
  lines.push('## 近 28 日做得多／少', ...mix.list.map(m => `- ${m.label}: ${m.times} 次 / ${m.minutes} 分鐘`), mix.missing.length ? `- 未做過：${mix.missing.join('、')}` : '', '');
  if (hasRoster()) lines.push('## 未來 7 日班表計劃', ...planDays(today(), 7).map(p => `- ${p.date} ${p.shift ? shiftLabel(p.shift, p.date) : '未入班'}：${planText(p)}${togetherText(p.date) ? '；' + togetherText(p.date) : ''}`), '');
  const al = adjustList();
  if (al.length) lines.push('## 已套用嘅自動調整', ...al.map(a => '- ' + a.text), '');
  lines.push('## 每週', '| 週一 | gym | 帶氧分 | 步數 | 瞓 | 水L | 體重 | 完成度 |', '|---|---|---|---|---|---|---|---|');
  w.forEach(x => lines.push(`| ${x.weekStart} | ${x.gym} | ${x.cardio} | ${x.avgSteps ?? '-'} | ${x.avgSleep ?? '-'} | ${x.avgWaterL ?? '-'} | ${x.avgWeight ?? '-'} | ${x.adherence}% |`));
  const ml = (S.meals || []).filter(m => m.date >= addDays(today(), -2) && m.note && !(S.deleted || {})[m.id]).sort((a, b) => a.at - b.at);
  if (ml.length) { lines.push('', '## 最近 3 日食咗咩'); ml.forEach(m => lines.push(`- ${m.date} ${MEAL_SLOTS[m.slot] || ''}：${m.note}${m.text ? '' : '（有相）'}`)); }
  const so = Object.entries(S.days).filter(([d, v]) => v.sore && d >= addDays(today(), -13) && Object.keys(v.sore.r || {}).length).sort();
  if (so.length) { lines.push('', '## 最近酸痛'); so.forEach(([d, v]) => lines.push(`- ${d}：${Object.entries(v.sore.r).map(([k, n]) => SORE[k] + (n >= 2 ? '（好酸）' : '')).join('、')}`)); }
  lines.push('', '## 最近訓練');
  recent.forEach(r => {
    lines.push(`- ${r.date} ${workoutName(r)}${r.minutes ? ` ${r.minutes}分鐘` : ''}${r.pain && r.pain !== 'none' ? ` 痛:${PAIN[r.pain]}` : ''}`);
    (r.exercises || []).forEach(e => { const d = e.sets.filter(s => s.done); if (d.length) lines.push(`  - ${C.exercises[e.key].name}: ${d.map(s => `${s.w ?? ''}${s.w != null ? 'kg×' : ''}${s.r ?? '?'}@${s.rpe ?? '-'}`).join(', ')}${e.note ? `（${e.note}）` : ''}`); });
  });
  const ci = Object.entries(S.days).filter(([, v]) => v.checkin).sort().slice(-14);
  if (ci.length) { lines.push('', '## 最近問答'); ci.forEach(([d, v]) => lines.push(`- ${d} ${C.shifts[v.checkin.shift]?.name || '-'} 精神:${v.checkin.energy} 瞓:${v.checkin.sleepQ} 痛:${PAIN[v.checkin.pain]} 時間:${v.checkin.time} 想做:${v.checkin.pref}`)); }
  return lines.join('\n');
}

// ---------- 里程碑 ----------
function checkMilestones() {
  const g = gymWorkouts().length;
  const hit = {
    firstGym: g >= 1, gym10: g >= 10, gym20: g >= 20, gym30: g >= 30,
    weeks4: weekStreak() >= 4,
    cardio150: weeklySummaries(52).some(w => w.cardio >= C.targets.cardioMinutes),
    firstCommute: S.activities.some(a => a.commute),
    commuteRun: S.activities.some(a => a.commute && a.kind === 'run'),
    log7: Object.keys(S.days).filter(hasLog).length >= 7,
    log30: Object.keys(S.days).filter(hasLog).length >= 30
  };
  const fresh = C.milestones.filter(m => hit[m.id] && !S.achieved[m.id]);
  fresh.forEach(m => { S.achieved[m.id] = today(); });
  if (fresh.length) { save(); setTimeout(() => toast('🏅 新里程碑：' + fresh.map(m => m.text).join('、')), 600); }
}

// ---------- 計時器 ----------
let timerEnd = 0, timerInt = null;
function startTimer(secs) {
  timerEnd = Date.now() + secs * 1000;
  $('#timer').classList.remove('hidden', 'done');
  clearInterval(timerInt); timerInt = setInterval(tick, 250); tick();
}
function tick() {
  const left = Math.round((timerEnd - Date.now()) / 1000);
  const v = Math.max(0, left);
  $('#timerTime').textContent = `${Math.floor(v / 60)}:${pad(v % 60)}`;
  if (left <= 0 && !$('#timer').classList.contains('done')) {
    $('#timer').classList.add('done'); $('#timerTime').textContent = '可以做下一組！';
    try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
    beep();
    clearInterval(timerInt);
  }
}
function stopTimer() { clearInterval(timerInt); $('#timer').classList.add('hidden'); }
let actx;
function beep() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach(t => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(actx.destination);
      o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.15);
    });
  } catch (e) {}
}

// ---------- 彈出 / 提示 ----------
// ---------- 今日邊度酸（2D 前面／背面人體圖） ----------
const SORE = C.sore.regions;
// 每個位：[key, SVG 形狀]；左右兩邊同一個 key
const BODY = {
  front: [
    ['shoulders', '<ellipse cx="62" cy="74" rx="14" ry="12"/><ellipse cx="138" cy="74" rx="14" ry="12"/>'],
    ['chest', '<rect x="72" y="64" width="27" height="36" rx="9"/><rect x="101" y="64" width="27" height="36" rx="9"/>'],
    ['biceps', '<rect x="45" y="88" width="16" height="42" rx="8"/><rect x="139" y="88" width="16" height="42" rx="8"/>'],
    ['forearm', '<rect x="39" y="134" width="15" height="46" rx="7"/><rect x="146" y="134" width="15" height="46" rx="7"/>'],
    ['abs', '<rect x="84" y="104" width="32" height="66" rx="7"/>'],
    ['obliques', '<rect x="71" y="104" width="11" height="60" rx="5"/><rect x="118" y="104" width="11" height="60" rx="5"/>'],
    ['quads', '<rect x="72" y="198" width="26" height="88" rx="12"/><rect x="102" y="198" width="26" height="88" rx="12"/>']
  ],
  back: [
    ['traps', '<polygon points="100,50 128,66 118,94 100,104 82,94 72,66"/>'],
    ['rearDelt', '<ellipse cx="62" cy="74" rx="14" ry="12"/><ellipse cx="138" cy="74" rx="14" ry="12"/>'],
    ['triceps', '<rect x="45" y="88" width="16" height="42" rx="8"/><rect x="139" y="88" width="16" height="42" rx="8"/>'],
    ['forearm', '<rect x="39" y="134" width="15" height="46" rx="7"/><rect x="146" y="134" width="15" height="46" rx="7"/>'],
    ['lats', '<polygon points="72,88 97,106 97,150 82,150 71,122"/><polygon points="128,88 103,106 103,150 118,150 129,122"/>'],
    ['lowerBack', '<rect x="80" y="153" width="40" height="24" rx="6"/>'],
    ['glutes', '<ellipse cx="86" cy="196" rx="15" ry="17"/><ellipse cx="114" cy="196" rx="15" ry="17"/>'],
    ['hamstrings', '<rect x="72" y="216" width="26" height="72" rx="12"/><rect x="102" y="216" width="26" height="72" rx="12"/>'],
    ['calves', '<ellipse cx="86" cy="330" rx="11" ry="28"/><ellipse cx="114" cy="330" rx="11" ry="28"/>']
  ]
};
const BODY_BASE = {
  front: '<circle cx="100" cy="30" r="18"/><rect x="92" y="46" width="16" height="14" rx="4"/><circle cx="46" cy="192" r="8"/><circle cx="154" cy="192" r="8"/><rect x="72" y="172" width="56" height="24" rx="8"/><circle cx="85" cy="294" r="9"/><circle cx="115" cy="294" r="9"/><rect x="77" y="304" width="16" height="62" rx="8"/><rect x="107" y="304" width="16" height="62" rx="8"/><ellipse cx="84" cy="374" rx="10" ry="6"/><ellipse cx="116" cy="374" rx="10" ry="6"/>',
  back: '<circle cx="100" cy="30" r="18"/><rect x="92" y="46" width="16" height="10" rx="4"/><circle cx="46" cy="192" r="8"/><circle cx="154" cy="192" r="8"/><circle cx="85" cy="294" r="8"/><circle cx="115" cy="294" r="8"/><ellipse cx="84" cy="372" rx="10" ry="6"/><ellipse cx="116" cy="372" rx="10" ry="6"/>'
};
function bodySvg(side, lv, tap = true) {
  return `<svg viewBox="0 0 200 384" class="body-svg" role="img" aria-label="${side === 'front' ? '前面' : '背面'}">
    <g class="body-base">${BODY_BASE[side]}</g>
    ${BODY[side].map(([k, shp]) => `<g class="body-part lv${lv[k] || 0}" ${tap ? 'data-act="soreTap"' : ''} data-k="${k}"><title>${esc(SORE[k])}</title>${shp}</g>`).join('')}
  </svg>`;
}
// 最近 3 日（酸通常喺訓練後 1–3 日出現）練過／郁過嘅位
function recentTrained(d = today()) {
  const from = addDays(d, -3), out = {};
  S.workouts.filter(w => w.date >= from && w.date <= d).forEach(w => (w.exercises || []).forEach(e => {
    if (!e.sets.some(x => x.done)) return;
    (C.sore.map[e.key] || []).forEach(k => { (out[k] = out[k] || new Set()).add(C.exercises[e.key] ? C.exercises[e.key].name : e.key); });
  }));
  S.activities.filter(a => a.date >= from && a.date <= d && a.minutes >= 30).forEach(a => (C.sore.actMap[a.kind] || []).forEach(k => { (out[k] = out[k] || new Set()).add(ACT_KINDS[a.kind]); }));
  return out;
}
function soreAnalysis(d = today()) {
  const sr = (S.days[d] || {}).sore;
  const lv = (sr && sr.r) || {};
  const keys = Object.keys(lv).filter(k => lv[k] > 0);
  if (!keys.length) return null;
  const tr = recentTrained(d), lines = [];
  const hit = keys.filter(k => tr[k]), miss = keys.filter(k => !tr[k]);
  if (hit.length) lines.push(`✅ 練到目標肌肉：${hit.map(k => `${SORE[k]}（${[...tr[k]].slice(0, 2).join('、')}）`).join('，')}。正常，代表有刺激到。`);
  miss.forEach(k => lines.push(`⚠️ ${SORE[k]}：最近 3 日冇練呢度都酸。${C.sore.hints[k] || '可能係返工姿勢、搬嘢，或者某個動作借錯力；記住係邊個動作之後開始酸。'}`));
  const heavy = keys.filter(k => lv[k] >= 2);
  if (heavy.length) lines.push(`💤 好酸：${heavy.map(k => SORE[k]).join('、')}。今日練到呢啲位就做輕啲（少 1 組或者減 10% 重量），或者行路、伸展幫恢復。`);
  return { keys, lv, lines };
}
function soreCard() {
  if (!S.profile.onboarded) return '';
  const a = soreAnalysis();
  if (!a) return `<div class="card"><div class="row between"><div><b>💢 今日邊度酸？</b><div class="small muted">可選：揀咗就知自己練得啱唔啱</div></div><button class="btn sm ghost" data-act="openSore">揀位置</button></div></div>`;
  return `<div class="card"><div class="row between"><h2>💢 今日酸痛</h2><button class="btn sm ghost" data-act="openSore">更新</button></div>
    <p class="small">${a.keys.map(k => `<span class="chip ${a.lv[k] >= 2 ? 'warn' : ''}">${esc(SORE[k])}${a.lv[k] >= 2 ? ' 好酸' : ''}</span>`).join(' ')}</p>
    ${a.lines.map(l => `<p class="small">${esc(l)}</p>`).join('')}</div>`;
}
function soreModal() {
  const d = UI.sore;
  modal(`<h2>💢 今日邊度酸？</h2>
    <p class="small muted">撳一下 = 有啲酸（橙）、兩下 = 好酸（紅）、三下 = 取消。</p>
    <div class="seg" style="grid-template-columns:1fr 1fr;margin-bottom:8px"><button class="seg-b ${d.side === 'front' ? 'on' : ''}" data-act="soreSide" data-s="front">前面</button><button class="seg-b ${d.side === 'back' ? 'on' : ''}" data-act="soreSide" data-s="back">背面</button></div>
    <div class="body-wrap">${bodySvg(d.side, d.r)}</div>
    <p class="small" id="soreSel">${soreSelText(d.r)}</p>
    <div class="grid2"><button class="btn ghost" data-act="soreClear">清除</button><button class="btn" data-act="soreSave">✅ 確認儲存</button></div>
    <div style="height:8px"></div><button class="btn block ghost" data-act="closeModal">取消</button>`);
}
const soreSelText = r => { const k = Object.keys(r).filter(x => r[x] > 0); return k.length ? '已揀：' + k.map(x => esc(SORE[x]) + (r[x] >= 2 ? '（好酸）' : '')).join('、') : '未揀（全身都唔酸就唔使填）'; };
function modal(html) { $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBox').innerHTML = ''; }
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2600); }

function addActivity(a) {
  S.activities.push(Object.assign({ id: uid(), at: Date.now() }, a));
  save(); checkMilestones(); render();
}

// ---------- 事件 ----------
const actions = {
  pick(el) { if (el.dataset.name === 'mealSlot') { UI.mealSlot = el.dataset.v; render(); return; } UI.draft[el.dataset.name] = el.dataset.name === 'time' ? Number(el.dataset.v) : el.dataset.v; render(); },
  submitCheckin() {
    if (!UI.draft.shift) { toast('先揀今日班次'); return; }
    day().checkin = Object.assign({}, UI.draft, { at: Date.now() }); UI.draft = null; UI.editCheckin = false; save(); render(); window.scrollTo(0, 0);
  },
  editCheckin() { UI.editCheckin = true; UI.draft = null; render(); },
  onboard() {
    const w = num($('#obW').value);
    S.profile.nickname = $('#obName').value.trim();
    S.profile.heightCm = num($('#obH').value) || '';
    S.profile.startDate = $('#obStart').value || today();
    S.profile.gfMode = $('#obGf').checked;
    S.profile.onboarded = true;
    S.profile.upd = Date.now();
    if (w) S.body.push({ id: uid(), date: today(), weight: w, waist: null, upd: Date.now() });
    save(); render();
  },
  logRecovery() { closeModal(); addActivity({ date: today(), kind: 'recovery', minutes: 15, intensity: 'light', note: '恢復模式' }); toast('做得好，去休息啦 🌙'); },
  logHome() {
    S.workouts.push({ id: uid(), at: Date.now(), date: today(), type: 'home', minutes: C.homeCircuit.minutes, exercises: [] });
    save(); checkMilestones(); render(); toast('屋企訓練完成 💪');
  },
  toggleCheck(el) {
    const k = el.dataset.k, x = day();
    const auto = autoChecks()[k];
    if (auto && !x.check[k]) { toast('已經自動完成咗 ✅'); return; }
    x.check[k] = !x.check[k]; touch(x, 'c.' + k); save(); render();
  },
  quickGym() {
    const t = nextTemplate();
    if (!confirm(`記錄「${C.workouts[t].name}」已完成？（冇逐組記錄，唔會計入加重建議）`)) return;
    S.workouts.push({ id: uid(), at: Date.now(), date: today(), type: t, quick: true, exercises: [] });
    save(); checkMilestones(); render(); toast('Gym 完成 ✅');
  },
  quickToggle(el) {
    const q = el.dataset.q, d = today(), x = day(), on = quickOn(q);
    const kill = ids => ids.forEach(id => { S.deleted[id] = Date.now(); });
    if (q === 'gym') {
      if (on) { const ids = S.workouts.filter(w => w.date === d && w.quick).map(w => w.id); kill(ids); S.workouts = S.workouts.filter(w => !ids.includes(w.id)); save(); render(); toast('已取消'); return; }
      const t = nextTemplate(); S.workouts.push({ id: uid(), at: Date.now(), date: d, type: t, quick: true, exercises: [] });
      save(); checkMilestones(); render(); toast('Gym 完成 ✅'); return;
    }
    if (q === 'water' || q === 'sleep') {
      const f = q === 'water' ? 'waterMl' : 'sleepH', qk = x.qk = x.qk || {};
      if (on) { x[f] = qk[q]; delete qk[q]; toast('已取消'); }
      else { qk[q] = x[f] ?? null; x[f] = q === 'water' ? Math.max(x.waterMl || 0, 2000) : 7; toast(q === 'water' ? '💧 已記錄 2L' : '😴 已記錄 7 小時'); }
      touch(x, f); touch(x, 'qk'); save(); render(); return;
    }
    if (on) { const ids = S.activities.filter(a => a.date === d && a.q === q).map(a => a.id); kill(ids); S.activities = S.activities.filter(a => !ids.includes(a.id)); save(); render(); toast('已取消'); return; }
    actModal({ kind: el.dataset.kind, min: el.dataset.min, km: el.dataset.km, commute: !!el.dataset.commute, q });
  },
  water2L() { const x = day(); x.waterMl = Math.max(x.waterMl, 2000); touch(x, 'waterMl'); save(); render(); toast('💧 已記錄 2L'); },
  slept7() { const x = day(); x.sleepH = 7; touch(x, 'sleepH'); save(); render(); toast('😴 已記錄 7 小時'); },
  nightWater(el) {
    const d = $('#nightDate').value, input = $('#nightMl'), ml = input.valueAsNumber, mode = el.dataset.mode;
    if (!d || !Number.isSafeInteger(ml) || ml < 0 || (!ml && mode === 'add')) { toast('請填開更日期同有效水量'); return; }
    UI.nightDate = d; recordNightWater(d, ml, mode); save(); render();
  },
  water(el) { const x = day(); x.waterMl = Math.max(0, x.waterMl + Number(el.dataset.ml)); touch(x, 'waterMl'); save(); render(); },
  protein(el) { const x = day(); const n = Number(el.dataset.n); x.protein = x.protein === n ? n - 1 : n; touch(x, 'protein'); save(); render(); },
  applyInsight(el) { applyInsight(el.dataset.id); render(); toast('已調整計劃，可以喺設定還原'); },
  dismissInsight(el) { (S.insightSeen = S.insightSeen || {})[el.dataset.id] = today(); save(); render(); },
  resetAdjust(el) {
    const A = adj(), [type, k] = el.dataset.k.split(':');
    if (type === 'skip') delete A.skip[k];
    if (type === 'deload') delete A.deload[k];
    if (type === 'shortDefault') A.shortDefault = false;
    if (type === 'shift') delete A.shiftPref[k];
    A.upd = Date.now();
    save(); settingsModal(); render(); toast('已還原');
  },
  connectSync() {
    const repo = $('#syRepo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { toast('Repo 格式應該係「帳戶名/repo名」'); return; }
    const tok = $('#syToken').value.trim();
    if (!tok && !SY.token) { toast('請貼上 GitHub token'); return; }
    SY.repo = repo; SY.name = $('#syName').value.trim(); if (tok) SY.token = tok;
    SY.lastError = ''; saveSY();
    $('#syToken').value = '';
    syncNow(true).then(() => settingsModal());
  },
  syncNowBtn() { syncNow(true); },
  disconnectSync() {
    if (!confirm('喺呢部機中斷同步？資料會保留喺呢部機同 GitHub，之後可以再連接。')) return;
    delete SY.token; SY.lastError = ''; saveSY(); settingsModal(); toast('已中斷');
  },
  backupNow() { S.lastBackup = today(); save(); exportClaude(); render(); },
  exInfo(el) { exModal(el.dataset.k); },
  openGyms() { UI.gymEdit = null; gymsModal(); },
  aiOpen() { UI.aiHist = false; aiModal(); },
  aiHist() { UI.aiHist = !UI.aiHist; aiModal(); },
  aiDailyNow() { UI.dailyErr = ''; aiDaily(true); },
  aiIdea(el) { const t = $('#aiQ'); if (t && !UI.aiBusy) t.value = el.dataset.t; },
  async aiSend() {
    if (UI.aiBusy) return;
    const q = (($('#aiQ') || {}).value || '').trim(); if (!q) { toast('寫低你想點先'); return; }
    const request = q.replace(/[\s，。！!？?]/g, '');
    const guided = /^(?:唔該|請)?(?:幫我|我想|我要)?(?:再|重新)?(?:俾|畀|開|打開|開始|入|睇|顯示|發|用|繼續)?(?:返|多一次|多次|一次)?引導模式(?:我|呀|啦|唔該)*$/.test(request) ||
      /^(?:show|start|resume)?guidedmode(?:again)?$/i.test(request);
    if (guided && showGuidedPlan()) return;
    UI.aiQ = q; UI.aiBusy = true; UI.aiErr = ''; aiModal();
    try {
      const r = await aiAsk(q, guided);
      const e = { id: uid(), at: Date.now(), upd: Date.now(), date: today(), q, reply: r.reply, plan: r.plan, model: r.model, used: false };
      const logged = aiApplyLog(r.log); if (logged.length) e.logged = logged;
      (S.aiLog = S.aiLog || []).push(e); UI.aiQ = ''; save(); render();
    } catch (err) { UI.aiErr = String(err.message || err).slice(0, 240); }
    finally { UI.aiBusy = false; if ($('#aiChat')) aiModal(); }
  },
  aiUse(el) {
    const e = (S.aiLog || []).find(a => a.id === el.dataset.id); if (!e || !e.plan) return;
    if (e.plan.type === 'activity') { e.used = true; e.upd = Date.now(); save(); closeModal(); actModal({ kind: e.plan.kind, min: e.plan.minutes }); return; }
    if (S.active) { toast('而家有訓練進行緊'); return; } startAiPlan(e); toast('已用 AI 計劃開始 💪');
  },
  aiSaveKey() {
    const c = aiCfg(), k = ($('#aiKey').value || '').trim(), m = ($('#aiModel').value || '').trim(), pv = $('#aiProv').value;
    const keepM = pv === c.provider || m !== (c.model || '');
    if (pv !== c.provider) { c.provider = pv; if (!k) delete c.key; }
    if (k) c.key = k; c.model = (keepM && m) || undefined;
    try { localStorage.setItem(AI_KEY, JSON.stringify(c)); } catch (e) {}
    settingsModal(); toast(c.key ? '✅ AI 設定已儲存' : '未填 key');
  },
  aiClearKey() { if (!confirm('喺呢部機刪除 AI key？')) return; try { localStorage.removeItem(AI_KEY); } catch (e) {} settingsModal(); toast('已刪除'); },
  setHome(el) { S.split = Object.assign({}, S.split || {}, { homeId: el.dataset.id || null, upd: Date.now() }); save(); render(); gymsModal(); toast(el.dataset.id ? '已設定屋企 🏠' : '已取消屋企'); },
  splitPick(el) { S.split = Object.assign({}, S.split || {}, { pct: Number(el.dataset.v), chosen: true, upd: Date.now() }); UI.splitOpen = false; save(); render(); },
  splitToggle() { UI.splitOpen = true; render(); },
  gymPick(el) { S.gymSel = { id: el.dataset.id, upd: Date.now() }; save(); render(); gymsModal(); toast('已轉 gym：' + curGym().name); },
  gymEdit(el) { UI.gymEdit = el.dataset.id; gymsModal(); },
  gymAdd() {
    const name = ($('#gNew').value || '').trim();
    if (!name) { toast('填 gym 名先'); return; }
    const g = { id: uid(), name, eq: {}, upd: Date.now() };
    S.gyms.push(g); S.gymSel = { id: g.id, upd: Date.now() }; save(); render(); UI.gymEdit = g.id; gymsModal();
  },
  gymCopy(el) {
    const x = ((PT.data && PT.data.gyms) || []).find(g => g.id === el.dataset.id); if (!x) return;
    S.gyms.push({ id: uid(), name: x.name, eq: Object.assign({}, x.eq), upd: Date.now() }); save(); gymsModal(); toast('已複製：' + x.name);
  },
  eqToggle(el) {
    const g = S.gyms.find(x => x.id === UI.gymEdit); if (!g) return;
    const k = el.dataset.k; if (g.eq[k]) delete g.eq[k]; else g.eq[k] = true; g.upd = Date.now(); save();
    el.classList.toggle('on', !!g.eq[k]); el.querySelector('span').textContent = (g.eq[k] ? '✓ ' : '') + C.equipment[k].name;
    $('#gCount').textContent = Object.keys(C.equipment).filter(x => g.eq[x]).length; $('#gSum').innerHTML = gymCoverage(g);
  },
  gymSaveName() {
    const g = S.gyms.find(x => x.id === UI.gymEdit);
    if (g) { const n = ($('#gName').value || '').trim(); if (n && n !== g.name) { g.name = n; g.upd = Date.now(); }
      const kg = num(($('#gDb') || {}).value); const v = kg > 0 && kg < 100 ? kg : undefined; if (v !== g.dbKg) { g.dbKg = v; g.upd = Date.now(); } }
    save(); UI.gymEdit = null; render(); gymsModal();
  },
  gymDel() {
    const g = S.gyms.find(x => x.id === UI.gymEdit); if (!g || S.gyms.length < 2) return;
    if (!confirm(`刪除「${g.name}」？`)) return;
    S.deleted = S.deleted || {}; S.deleted[g.id] = Date.now(); S.gyms = S.gyms.filter(x => x.id !== g.id);
    if ((S.gymSel || {}).id === g.id) S.gymSel = { id: S.gyms[0].id, upd: Date.now() };
    save(); UI.gymEdit = null; render(); gymsModal();
  },

  muscleMap(el) { if (!S.active) return; const i = +el.dataset.i; UI.mm = { i, k: S.active.items[i].key }; muscleModal(); },
  mmWhy(el) { UI.mmWhy = UI.mmWhy === el.dataset.t ? '' : el.dataset.t; muscleModal(); },
  mmAsk() { mmAsk(); },
  mmPreview(el) { if (!UI.mm) return; UI.mm.k = el.dataset.k; muscleModal(); },
  mmSwap(el) {
    if (!UI.mm || !S.active) return; const i = UI.mm.i, k = el.dataset.k;
    const lg = (S.aiLog || []).filter(a => a.type === 'swap' && a.date === today()).pop();
    if (lg && UI.mmAi && UI.mmAi.keys.includes(k)) { lg.used = true; lg.upd = Date.now(); }
    UI.mm = null; UI.mmAi = null; UI.mmWhy = ''; closeModal(); swapItem(i, k);
  },
  libGroup(el) { UI.libGroup = el.dataset.g; render(); },
  statRange(el) { UI.statRange = el.dataset.r; render(); },
  seenReview(el) { S.reviewSeen = el.dataset.w; save(); render(); },
  startGym(el) {
    closeModal();
    if (S.active && !confirm('有一個未完成嘅訓練，要放棄佢重新開始？')) { UI.tab = 'train'; render(); return; }
    startGym(el.dataset.t, el.dataset.mode || 'normal', el.dataset.home === 'true' ? 100 : splitPct());
  },
  doneSet(el) {
    const it = S.active.items[el.dataset.i], s = it.sets[el.dataset.j];
    s.done = !s.done;
    if (s.done && s.r === '') s.r = it.reps[1];
    if (s.done && S.active.guided) {
      it.sets.forEach(x => { if (!x.done && s.w !== '') x.w = s.w; });
      if (curSet(it) < 0) {
        const k = S.active.items.findIndex(x => curSet(x) >= 0);
        if (k >= 0) { UI.gi = k; toast(`下一個動作：${C.exercises[S.active.items[k].key].name}`); }
      }
    }
    save(); render();
    if (s.done && S.active.guided) window.scrollTo(0, 0);
    if (s.done) startTimer(restSecs(it.key));
  },
  addSet(el) { const it = S.active.items[el.dataset.i]; const l = it.sets[it.sets.length - 1]; it.sets.push({ w: l ? l.w : '', r: '', rpe: '', done: false }); save(); render(); },
  finishGym,
  cancelGym() { if (confirm('確定放棄？今次記錄唔會儲存。')) { S.active = null; stopTimer(); keepAwake(false); save(); render(); } },
  guidedOn() { S.active.guided = true; UI.gi = null; persist(); keepAwake(true); render(); window.scrollTo(0, 0); },
  guidedOff() { S.active.guided = false; persist(); keepAwake(false); render(); window.scrollTo(0, 0); },
  warmPick(el) { S.active.warm.choice = el.dataset.k; save(); render(); },
  cardioPick(el) {
    const c = S.active.cardio, ch = C.gymExtras.cardioChoices[el.dataset.k]; if (!c || !ch) return;
    const LV = { vigorous: '中高強度', moderate: '中等強度', light: '輕鬆' };
    const intensity = ch.kind === 'run' && c.level !== 'easy' ? 'vigorous' : (C.gymExtras.cardio[c.level] || {}).intensity || c.intensity;
    Object.assign(c, { choice: el.dataset.k, kind: ch.kind, key: ch.key, text: ch.text, intensity, title: `${ch.label} ${c.minutes} 分鐘（${LV[intensity] || ''}）` });
    save(); render();
  },
  async switchUser(el) {
    // 轉頁前先上傳未同步嘅改動，兩邊資料都會自動同步
    el.textContent = '轉緊…';
    if (S.active) persist();
    try { if (syncReady() && navigator.onLine) await Promise.race([syncNow(false), new Promise(r => setTimeout(r, 4000))]); } catch (e) {}
    location.href = partnerUrl();
  },
  copyPartnerUrl() { const u = partnerUrl(); navigator.clipboard.writeText(u).then(() => toast('已複製連結'), () => toast(u)); },
  refreshPartner() { fetchPartner(true); toast('讀取緊…'); },
  gDefer() {
    const a = S.active, i = UI.gi; if (!a || i == null || !a.items[i]) return;
    const [it] = a.items.splice(i, 1); a.items.push(it);
    const k = a.items.findIndex(x => curSet(x) >= 0);
    UI.gi = k < 0 ? 0 : k; save(); render(); window.scrollTo(0, 0);
    toast(`「${C.exercises[it.key].name}」擺咗去最後，部機得閒再做`);
  },
  gGo(el) { const k = Number(el.dataset.i); if (S.active && k >= 0 && k < S.active.items.length) { UI.gi = k; render(); window.scrollTo(0, 0); } },
  delWorkout(el) { if (confirm('刪除呢個訓練紀錄？')) { S.deleted[el.dataset.id] = Date.now(); S.workouts = S.workouts.filter(w => w.id !== el.dataset.id); save(); render(); } },
  delAct(el) { if (confirm('刪除呢個活動？')) { S.deleted[el.dataset.id] = Date.now(); S.activities = S.activities.filter(a => a.id !== el.dataset.id); save(); render(); } },
  logAct(el) { closeModal(); actModal({ kind: el.dataset.kind, min: el.dataset.min, km: el.dataset.km, commute: !!el.dataset.commute, int: el.dataset.int }); },
  saveAct() {
    const minutes = num($('#aMin').value);
    if (!minutes || minutes <= 0) { toast('請填分鐘'); return; }
    const a = { date: $('#aDate').value || today(), kind: $('#aKind').value, minutes, intensity: $('#aInt').value,
                km: num($('#aKm').value), commute: !!$('#aCommute').value, note: $('#aNote').value.trim(), together: $('#aTogether').checked || undefined, q: ($('#aQ') || {}).value || undefined };
    const e = actEstimate(a);
    if (e.kmh) a.kmh = e.kmh;
    if (e.kcal) a.kcal = e.kcal;
    closeModal(); addActivity(a); toast(`已記錄 ${minutes} 分鐘${e.kcal ? `，約 ${e.kcal} kcal` : ''} 👍`);
  },
  saveBody() {
    const w = num($('#bW').value), waist = num($('#bWaist').value);
    if (w == null && waist == null) { toast('填體重或者腰圍'); return; }
    const ex = S.body.find(b => b.date === today());
    if (ex) { if (w != null) ex.weight = w; if (waist != null) ex.waist = waist; ex.upd = Date.now(); }
    else S.body.push({ id: uid(), date: today(), weight: w, waist, upd: Date.now() });
    save(); render(); toast('已儲存');
  },
  saveComp() {
    const d = $('#cDate').value || today(), fat = num($('#cFat').value), muscle = num($('#cMuscle').value), w = num($('#cW').value);
    if (fat == null && muscle == null) { toast('填體脂率或者肌肉量'); return; }
    if (d > today()) { toast('日期唔可以係將來'); return; }
    const ex = S.body.find(b => b.date === d);
    if (ex) { if (fat != null) ex.fat = fat; if (muscle != null) ex.muscle = muscle; if (w != null) ex.weight = w; ex.upd = Date.now(); }
    else S.body.push({ id: uid(), date: d, weight: w, waist: null, fat, muscle, upd: Date.now() });
    save(); render(); toast('已儲存身體組成');
  },
  async delPhoto(el) { if (confirm('刪除呢張相？')) { await photoTx('readwrite', st => st.delete(el.dataset.id)); fillPhotos(); } },
  openSettings() { settingsModal(); },
  setTheme(el) {
    try { localStorage.setItem('fc_theme', el.dataset.t); } catch (e) {}
    applyTheme(); el.parentNode.querySelectorAll('.seg-b').forEach(b => b.classList.toggle('on', b === el));
  },
  watchHelp() { watchHelp(); },
  async saveMealText() {
    const note = ($('#mealNote').value || '').trim().slice(0, 200);
    if (!note) { toast('先寫低食咗咩'); return; }
    const slot = UI.mealSlot || mealSlotNow(), ph = mealMate(today(), slot, Date.now(), false);
    if (ph) { ph.note = note; if (ph.protein == null) ph.protein = mealProtein(note); ph.upd = Date.now(); syncProtein(ph.date); }
    else { const m = { id: uid(), date: today(), at: Date.now(), slot, note, text: true, up: false, upd: Date.now(), protein: mealProtein(note) }; (S.meals = S.meals || []).push(m); syncProtein(m.date); }
    UI.mealDraft = ''; UI.mealSlot = null; save(); render();
    if (!syncReady()) { toast('✅ 已記錄（只喺呢部機，開同步先會俾 Claude）'); return; }
    toast('✅ 已記錄，同步緊…');
    await syncNow(false);
    if (UI.tab === 'food') render();
    toast(SY.lastError ? '⚠️ 同步失敗：' + SY.lastError + '（有網會再試）' : '☁️ 已同步，Claude 收到');
  },
  openSore() { const sr = (day().sore || {}).r || {}; UI.sore = { side: 'front', r: Object.assign({}, sr) }; soreModal(); },
  soreSide(el) { UI.sore.side = el.dataset.s; soreModal(); },
  soreTap(el) {
    const k = el.dataset.k, r = UI.sore.r; r[k] = ((r[k] || 0) + 1) % 3; if (!r[k]) delete r[k];
    el.setAttribute('class', `body-part lv${r[k] || 0}`); $('#soreSel').innerHTML = soreSelText(r);
  },
  soreClear() { UI.sore.r = {}; soreModal(); },
  soreSave() {
    day().sore = { r: UI.sore.r, at: Date.now() };
    save(); closeModal(); render(); toast(Object.keys(UI.sore.r).length ? '已記錄，睇吓下面分析 💢' : '已清除');
  },
  mealProtein(el) {
    const m = (S.meals || []).find(x => x.id === el.dataset.id); if (!m) return;
    m.protein = m.protein !== true; m.upd = Date.now();
    syncProtein(m.date, !m.protein); save(); render();
    toast(m.protein ? '已改：呢餐有蛋白質 🍳' : '已改：呢餐冇乜蛋白質');
  },
  async delMeal(el) {
    const m = (S.meals || []).find(x => x.id === el.dataset.id);
    if (!m || !confirm(m.text ? '刪除呢個紀錄？' : '刪除呢張食物相？')) return;
    S.deleted[m.id] = Date.now(); S.meals = S.meals.filter(x => x.id !== m.id);
    try { await photoTx('readwrite', st => st.delete(m.id)); } catch (e) {}
    save(); render();
    if (m.up && syncReady()) deleteRemoteMeal(m);
  },
  warmSkip() { if (S.active && S.active.warm) { S.active.warm.done = true; S.active.warm.skip = true; persist(); render(); window.scrollTo(0, 0); toast('已跳過熱身'); } },
  cardioSkip() { const c = S.active && S.active.cardio; if (!c) return; c.skip = !c.skip; c.done = false; persist(); render(); },
  bikeSkip() { if (S.active) { S.active.bikeSkip = true; persist(); render(); } },
  exSkip(el) {
    const a = S.active, it = a && a.items[el.dataset.i]; if (!it) return;
    it.sets = it.sets.filter(x => x.done); it.skipped = true;
    const k = a.items.findIndex(x => curSet(x) >= 0); if (a.guided && k >= 0) UI.gi = k;
    persist(); render(); window.scrollTo(0, 0); toast('已跳過');
  },
  warmDone() { if (S.active && S.active.warm) { S.active.warm.done = true; persist(); render(); window.scrollTo(0, 0); } },
  cardioDone() { if (S.active && S.active.cardio) { S.active.cardio.done = !S.active.cardio.done; persist(); render(); if (S.active.cardio.done) toast('帶氧完成 🔥 記得伸展'); } },
  async pasteHealth() {
    let text = '';
    try { text = await Promise.race([navigator.clipboard.readText(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]); } catch (e) { text = ''; }
    const h = parseHealth(text);
    if (h) { importHealth(h); return; }
    modal(`<h2>貼上手錶數據</h2><p class="small muted">${text ? '剪貼板入面嘅唔係手錶數據。' : '讀唔到剪貼板。'}先行一次捷徑，或者喺下面長按 → 貼上。</p>
      <textarea id="healthText" placeholder="fc-health:steps=…"></textarea>
      <div class="grid2" style="margin-top:8px"><button class="btn ghost" data-act="closeModal">取消</button><button class="btn" data-act="pasteHealthManual">匯入</button></div>`);
  },
  pasteHealthManual() { const h = parseHealth($('#healthText').value); if (!h) { toast('格式唔啱，要有 steps= 或者 sleep='); return; } closeModal(); importHealth(h); },
  toggleRestDay(el) {
    const d = el.dataset.d || today(), x = day(d);
    x.restDay = !x.restDay; x.restUpd = Date.now();
    if (d === today()) { UI.editCheckin = false; UI.draft = null; }
    save(); render(); toast(x.restDay ? `${d === today() ? '今日' : shortDate(d)}唔做運動 😌 行路照計` : '已取消');
  },
  toggleMakeup() {
    const x = day(weekStart(today()));
    x.noMakeup = !x.noMakeup; x.makeupUpd = Date.now();
    save(); render(); toast(x.noMakeup ? `好，本週 gym ${C.targets.gymMin} 次就夠 😌` : '好，幫你補返 💪');
  },
  openRoster() { UI.rosterWho = 'me'; rosterModal(); },
  rosterWho(el) { UI.rosterWho = el.dataset.w; rosterModal(); },
  setRoster(el) {
    const key = el.dataset.who === 'gf' ? 'gfRoster' : 'roster';
    const d = el.dataset.d, v = (key === 'gfRoster' ? gfShift(d) : rosterShift(d)) === el.dataset.s ? '' : el.dataset.s;
    S[key] = S[key] || {};
    S[key][d] = { s: v, upd: Date.now() };
    el.parentNode.querySelectorAll('.seg-b').forEach(b => b.classList.toggle('on', b.dataset.s === v));
    save(); render();
  },
  saveShiftTimes() {
    const t = {};
    const ok = v => toMin(v) != null;
    for (const k of Object.keys(C.shiftDefaults)) {
      const a = $(`#t-${k}-s`).value, b = $(`#t-${k}-e`).value;
      if (!ok(a) || !ok(b)) { toast(`請填好${C.shifts[k] ? C.shifts[k].name : k}時間`); return; }
      t[k] = { start: a, end: b };
      const fEl = $(`#t-${k}-f`);
      if (fEl) { if (!ok(fEl.value)) { toast('請填好星期五放工時間'); return; } t[k].endFri = fEl.value; }
    }
    S.shiftTimes = { t, upd: Date.now() };
    save(); render(); toast('已儲存上落班時間');
  },
  closeModal,
  saveSettings() {
    const p = S.profile;
    p.nickname = $('#sName').value.trim(); p.heightCm = num($('#sH').value) || '';
    p.startDate = $('#sStart').value || p.startDate; p.gfMode = $('#sGf').checked; p.phaseOverride = $('#sPhase').value; p.home = $('#sHome') ? $('#sHome').value.trim() : (p.home || ''); p.upd = Date.now();
    setNote($('#sNote').value);
    save(); closeModal(); render(); toast('已儲存設定');
  },
  saveNote() { setNote($('#sNote').value); save(); const t = $('#sNoteState'); if (t) t.textContent = '✅ 已儲存'; toast('已儲存'); },
  exportClaude() { setNote($('#sNote').value); S.lastBackup = today(); save(); exportClaude(); },
  async copySummary() {
    setNote($('#sNote').value); save();
    try { await navigator.clipboard.writeText(summaryText()); toast('已複製，可以貼俾 Claude'); }
    catch (e) { modal(`<h2>摘要</h2><textarea style="min-height:50vh">${esc(summaryText())}</textarea><button class="btn block ghost" data-act="closeModal">關閉</button>`); }
  },
  resetAll() {
    if (!confirm('會清除呢部機所有紀錄（相片除外）。建議先匯出備份。確定？')) return;
    if (!confirm('真係確定？呢個動作冇得還原。')) return;
    localStorage.removeItem(KEY); S = blank(); closeModal(); render();
  },
  timerAdd(el) { timerEnd += Number(el.dataset.s) * 1000; if ($('#timer').classList.contains('done')) { $('#timer').classList.remove('done'); clearInterval(timerInt); timerInt = setInterval(tick, 250); } tick(); },
  timerStop() { stopTimer(); }
};

document.addEventListener('click', e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { UI.tab = tab.dataset.tab; UI.editCheckin = false; render(); window.scrollTo(0, 0); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'SELECT') return;
  if (el.tagName === 'A') e.preventDefault();
  const fn = actions[el.dataset.act];
  if (fn) fn(el);
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.set) { setField(t); return; }
  if (t.dataset.together && S.active) { S.active.together = t.checked; save(); return; }
  if (t.id === 'nightDate') { UI.nightDate = t.value || nightWaterDate(); render(); return; }
  if (t.id === 'aInt') { t.dataset.touched = '1'; actEstUpdate(); return; }
  if (t.id === 'aKind') { actEstUpdate(); return; }
  if (t.dataset.alt != null) { S.active.items[t.dataset.alt].altUsed = t.checked; save(); return; }
  if (t.dataset.actChange === 'strengthEx') { UI.strengthEx = t.value; render(); return; }
  if (t.dataset.field) {
    const v = num(t.value); const x = day(); x[t.dataset.field] = v; touch(x, t.dataset.field); save(); render(); return;
  }
  if (t.id === 'pFile' && t.files[0]) {
    try {
      const blob = await shrink(t.files[0]);
      await photoTx('readwrite', st => st.put({ id: uid(), date: today(), angle: $('#pAngle').value, blob }));
      toast('相片已存（只喺呢部機）'); fillPhotos();
    } catch (err) { toast('存唔到相片'); }
    t.value = '';
    return;
  }
  if (t.id === 'mealFile' && t.files[0]) {
    try {
      const blob = await shrink(t.files[0], 900, 0.75);
      const slot = UI.mealSlot || mealSlotNow(), note = ($('#mealNote') || {}).value ? $('#mealNote').value.trim().slice(0, 200) : '';
      const tx = note ? null : mealMate(today(), slot, Date.now(), true);   // 頭先寫咗名：相加落嗰條
      const m = tx || { id: uid(), date: today(), at: Date.now(), slot, note, up: false, upd: Date.now() };
      UI.mealDraft = '';
      await photoTx('readwrite', st => st.put({ id: m.id, kind: 'meal', date: m.date, blob }));
      if (tx) { delete tx.text; tx.up = false; tx.upd = Date.now(); }
      else { m.protein = mealProtein(m.note); (S.meals = S.meals || []).push(m); }
      syncProtein(m.date);
      UI.mealSlot = null; save(); render();
      toast(syncReady() ? '📸 已記錄，上載緊…' : '📸 已記錄（只喺呢部機）');
      uploadMeals();
    } catch (err) { toast('存唔到相片'); }
    t.value = '';
    return;
  }
  if (t.id === 'importFile' && t.files[0]) {
    try {
      const d = JSON.parse(await t.files[0].text());
      if (d.app !== 'fitness-coach' || !Array.isArray(d.workouts)) throw new Error('格式唔啱');
      if (!confirm(`將 ${d.exportedAt ? d.exportedAt.slice(0, 10) : ''} 嘅備份合併入呢部機？（唔會刪走現有紀錄，同一筆以較新為準）`)) return;
      mergeData(d);
      save(); closeModal(); render(); toast('合併完成');
    } catch (err) { toast('匯入失敗：' + err.message); }
  }
});
// 訓練輸入：打字時即時儲存（唔重畫，避免收起鍵盤）
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.set) setField(t, true);
  if (t.id === 'libSearch') { UI.libQ = t.value; filterLibrary(); }
  if (t.dataset.note != null && S.active) { S.active.items[t.dataset.note].note = t.value; persist(); }
  if (t.id === 'mealNote') UI.mealDraft = t.value;
  if (t.id === 'aMin' || t.id === 'aKm') actEstUpdate();
  if (t.id === 'sNote') { setNote(t.value); save(); const st = $('#sNoteState'); if (st) st.textContent = '✅ 已自動儲存'; }
});
function setField(t) {
  if (!S.active) return;
  const [i, j, f] = t.dataset.set.split(',');
  S.active.items[i].sets[j][f] = t.value; persist();
}
function setNote(v) { v = (v || '').trim(); if (v !== S.noteForClaude) { S.noteForClaude = v; S.noteUpd = Date.now(); } }

// ---------- 啟動 ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
// 叫瀏覽器將資料列為「永久儲存」，減少被自動清走嘅機會
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(v => { UI.persisted = v; }); } catch (e) {}
function hashImport() {
  if (!/^#h&|^#health/.test(location.hash)) return;
  const h = parseHealth(decodeURIComponent(location.hash.slice(1)));
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  if (h) importHealth(h);
}
window.addEventListener('hashchange', hashImport);
render();
hashImport();
checkMilestones();
fetchPartner();
loadWeather();
loadSun();
Promise.resolve(syncNow(false)).then(() => aiDaily());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { render(); loadWeather(); loadSun(); Promise.resolve(syncNow(false)).then(() => aiDaily()); if (S.active && S.active.guided) keepAwake(true); }
  else if (syncTimer) syncNow(false); // 收埋 App 之前，即刻上傳未同步嘅改動
});
window.addEventListener('online', () => syncNow(false));
})();
