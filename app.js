/* ============================================================
 * 敌方经济 · 手机网页应用（界面逻辑）
 * ============================================================ */
(function () {
  'use strict';

  const E = window.Engine;
  const RULES = E.RULES, WEAPONS = E.WEAPONS, POOL = E.POOL;
  const STORAGE_KEY = 'cs2-enemy-eco-v1';
  const HALF_OPTIONS = [8, 12, 15];
  const LEVEL_RANK = { none: 0, possible: 1, certain: 2, held: 0 };

  const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"></path><path d="M13.5 6.5l4 4"></path></svg>';

  /* ---------------- 基础工具 ---------------- */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function fmt(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function fmt10(n) { return '$' + (Math.round(n / 10) * 10).toLocaleString('en-US'); }
  function uid() { return 'm' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
  function emptyUtility() { return { flash: 0, smoke: 0, he: 0, fire: 0 }; }

  function pctText(p) {
    if (p <= 0) return '0%';
    const v = Math.round(p * 100);
    if (v === 0) return '<1%';
    return v + '%';
  }
  function moneyPair(mean, min, max) {
    if (Math.abs(max - min) < 0.5) return { big: fmt(min), small: '', exact: true };
    return { big: '≈' + fmt10(mean), small: fmt(min) + ' – ' + fmt(max), exact: false };
  }
  function armorLabel(a) { return a === 'full' ? '全甲' : (a === 'half' ? '半甲' : '无甲'); }
  function weaponLabel(id) { return (!id || id === 'none') ? '无枪' : (WEAPONS[id] ? WEAPONS[id].label : id); }
  function topOf(dist) {
    let best = null, bc = -1, tot = 0;
    Object.keys(dist).forEach(function (k) {
      tot += dist[k];
      if (dist[k] > bc) { bc = dist[k]; best = k; }
    });
    return { key: best, p: tot ? bc / tot : 0 };
  }
  function distText(dist, type) {
    const t = topOf(dist);
    const label = type === 'weapon' ? weaponLabel(t.key) : armorLabel(t.key);
    if (t.p >= 0.995) return label;
    return label + ' ' + Math.round(t.p * 100) + '%';
  }

  /* ---------------- 数据与持久化 ---------------- */
  function defaultNames() { return ['P1', 'P2', 'P3', 'P4', 'P5']; }
  function newMatch() {
    return { id: uid(), startSide: 'T', halfLength: 12, names: defaultNames(), rounds: [] };
  }
  function defaultPrefs() {
    return {
      alertsEnabled: true,
      matchMuted: false,
      perRound: {},
      mutedThisHalf: {},
      mutedThisMatch: {},
      lastLevels: [0, 0, 0, 0, 0],
      alertHalf: 0
    };
  }
  function defaultStore() { return { match: newMatch(), prefs: defaultPrefs() }; }

  function normField(v) {
    if (v === 'no' || v === 'unknown') return v;
    if (typeof v === 'number' && v >= 0 && v < 5) return v;
    return 'no';
  }
  function normUtil(u) {
    if (!u || u === 'unknown') return 'unknown';
    return {
      flash: Math.min(2, Math.max(0, u.flash | 0)),
      smoke: Math.min(1, Math.max(0, u.smoke | 0)),
      he: Math.min(1, Math.max(0, u.he | 0)),
      fire: Math.min(1, Math.max(0, u.fire | 0))
    };
  }
  function normBuy(b) {
    b = b || {};
    const w = b.weapon;
    return {
      weapon: (w === 'unknown' || w === 'none' || WEAPONS[w]) ? w : 'unknown',
      armor: ['unknown', 'none', 'half', 'full'].indexOf(b.armor) >= 0 ? b.armor : 'unknown',
      utility: normUtil(b.utility)
    };
  }
  function normalizeStore(o) {
    const st = defaultStore();
    if (!o || typeof o !== 'object') return st;
    const m = o.match || {};
    if (m.id) st.match.id = String(m.id);
    st.match.startSide = (m.startSide === 'CT') ? 'CT' : 'T';
    st.match.halfLength = HALF_OPTIONS.indexOf(m.halfLength) >= 0 ? m.halfLength : 12;
    st.match.names = Array.isArray(m.names) && m.names.length === 5
      ? m.names.map(function (x) { return String(x == null ? '' : x); })
      : defaultNames();
    st.match.rounds = (Array.isArray(m.rounds) ? m.rounds : []).filter(function (r) { return r && typeof r === 'object'; }).map(function (r) {
      return {
        enemyWon: !!r.enemyWon,
        winMethod: (r.winMethod === 'bomb' || r.winMethod === 'unknown') ? r.winMethod : 'other',
        plant: normField(r.plant),
        defuse: normField(r.defuse),
        bounties: E.normalizeBounties(r),
        survivors: [0, 1, 2, 3, 4].map(function (i) { return !!(r.survivors && r.survivors[i]); }),
        buys: [0, 1, 2, 3, 4].map(function (i) { return normBuy(r.buys && r.buys[i]); })
      };
    });
    const p = o.prefs || {};
    const dp = st.prefs;
    dp.alertsEnabled = p.alertsEnabled !== false;
    dp.matchMuted = !!p.matchMuted;
    dp.perRound = (p.perRound && typeof p.perRound === 'object') ? p.perRound : {};
    dp.mutedThisHalf = (p.mutedThisHalf && typeof p.mutedThisHalf === 'object') ? p.mutedThisHalf : {};
    dp.mutedThisMatch = (p.mutedThisMatch && typeof p.mutedThisMatch === 'object') ? p.mutedThisMatch : {};
    dp.lastLevels = (Array.isArray(p.lastLevels) && p.lastLevels.length === 5) ? p.lastLevels.map(function (x) { return x | 0; }) : [0, 0, 0, 0, 0];
    dp.alertHalf = typeof p.alertHalf === 'number' ? p.alertHalf : 0;
    return st;
  }
  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultStore();
      return normalizeStore(JSON.parse(raw));
    } catch (e) {
      return defaultStore();
    }
  }

  /* ---------------- 运行状态 ---------------- */
  let store = loadStore();
  let sim = null;
  let ui = { tab: 'match', scenario: 'neutral', policy: 'likely' };
  let draft = null;
  let draftOpen = {};
  let sheetTimer = null;
  let toastTimer = null;
  let modalCands = [];
  let modalNextNo = 0;
  let confirmCb = null;
  let swReady = false;
  const OFFLINE_TOAST_KEY = 'cs2-eco-offline-toast-v1';
  const ROOM_KEY = 'cs2-enemy-eco-room-v1';
  const HOST_KEY = 'cs2-enemy-eco-room-host-v1';
  const SYNC_BROKER = 'wss://broker.emqx.io:8084/mqtt';
  const SYNC_TOPIC_PREFIX = 'cs2eco/v1/';
  const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const sync = {
    room: '', ws: null, status: 'off', clientId: '', rev: { t: 0, c: '' },
    topicState: '', topicReq: '', connected: false, subscribed: false, ready: false,
    pushOnConnect: false, pendingPush: false,
    reconnectTimer: null, pingTimer: null, pushTimer: null, republishTimer: null,
    retryDelay: 800, rxBuf: new Uint8Array(0), packetId: 1
  };

  function getName(i) {
    const n = store.match.names[i];
    return (n && String(n).trim()) ? String(n).trim() : ('P' + (i + 1));
  }
  function matchSetup() {
    const m = store.match;
    return { startSide: m.startSide, halfLength: m.halfLength, names: [0, 1, 2, 3, 4].map(getName) };
  }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ }
  }
  function syncSim() {
    sim = E.simulate(matchSetup(), store.match.rounds, { samples: 400 });
  }
  function reconcileAlertHalf() {
    const m = store.match, p = store.prefs;
    const nextHalf = Math.floor(m.rounds.length / m.halfLength);
    if (p.alertHalf !== nextHalf) {
      p.alertHalf = nextHalf;
      p.mutedThisHalf = {};
      p.lastLevels = [0, 0, 0, 0, 0];
      p.perRound = {};
    }
  }
  function currentRanks() {
    return sim.players.map(function (pl) {
      return pl.awpLevel === 'certain' ? 2 : (pl.awpLevel === 'possible' ? 1 : 0);
    });
  }

  /* ---------------- 渲染：入口 ---------------- */
  function render() {
    const vMatch = $('#view-match'), vPred = $('#view-predict'), vSet = $('#view-settings');
    vMatch.hidden = ui.tab !== 'match';
    vPred.hidden = ui.tab !== 'predict';
    vSet.hidden = ui.tab !== 'settings';
    document.querySelectorAll('#tabbar .tab').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === ui.tab);
    });
    const ts = $('#topStatus');
    if (sim.matchOver) ts.innerHTML = '<span class="ts-pill done">已结束</span>';
    else ts.innerHTML = '<span class="ts-pill side-' + sim.nextSide.toLowerCase() + '">' + sim.nextSide + '</span><span class="ts-round">R' + sim.nextRoundNo + '</span>';

    if (ui.tab === 'match') vMatch.innerHTML = matchHTML();
    else if (ui.tab === 'predict') vPred.innerHTML = predictHTML();
    else vSet.innerHTML = settingsHTML();
  }

  /* ---------------- 渲染：对局页 ---------------- */
  function roundBrief(r, side) {
    let title = r.enemyWon ? '<span class="c-win">敌方胜</span>' : '<span class="c-lose">敌方负</span>';
    if (r.enemyWon) {
      if (r.winMethod === 'bomb') title += ' · 引爆 / 拆包 <em>$3,500</em>';
      else if (r.winMethod === 'other') title += ' · 歼灭 / 超时 <em>$3,250</em>';
      else title += ' · 方式未知 <em>$3,250–3,500</em>';
    }
    const parts = [];
    if (side === 'T') {
      if (typeof r.plant === 'number') parts.push('安包 ' + getName(r.plant));
      else if (r.plant === 'unknown') parts.push('安包未知');
    } else {
      if (typeof r.defuse === 'number') parts.push('拆包 ' + getName(r.defuse));
      else if (r.defuse === 'unknown') parts.push('拆包未知');
    }
    const bts = E.normalizeBounties(r);
    let kc = 0, kb = 0;
    for (let bi = 0; bi < 5; bi++) {
      kc += bts[bi][0] + bts[bi][1] + bts[bi][2] + bts[bi][3];
      kb += bts[bi][0] * 100 + bts[bi][1] * 300 + bts[bi][2] * 600 + bts[bi][3] * 1500;
    }
    if (kc) parts.push('击杀 ' + kc + '（赏金 ' + fmt(kb) + '）');
    if (r.enemyWon && r.winMethod === 'unknown') parts.push('获胜方式未知');
    return { title: title, sub: parts.join(' · ') };
  }

  function syncCardHTML() {
    if (!sync.room) {
      return '<div class="card sync-card">' +
        '<div class="card-head" style="margin-bottom:6px"><h2>团队实时同步</h2><span class="hint">一人记录 · 全队实时可见</span></div>' +
        '<p class="footnote" style="margin-top:0">5 个人打开同一个网页：一人点「创建新房间」把房间码或邀请链接发给队友；其余人输入房间码加入（或直接打开邀请链接）。之后任何人记录或修正回合，其他人会自动实时更新，不需要自己填写。加入房间会用房间进度替换你当前的对局。</p>' +
        '<div class="sync-join-row">' +
          '<input class="txt sync-room-input" id="roomInput" maxlength="12" placeholder="输入房间码加入" autocapitalize="characters" autocomplete="off" spellcheck="false">' +
          '<button type="button" class="btn btn-soft" style="flex:none" data-action="join-room">加入</button>' +
        '</div>' +
        '<button type="button" class="btn btn-primary" style="width:100%;margin-top:8px" data-action="create-room">创建新房间（生成房间码）</button>' +
        '<p class="footnote">实时同步通过公共 MQTT 中继（broker.emqx.io）转发，请勿使用过于简单的房间码。连不上时可使用备用方式：</p>' +
        '<div class="mini-actions"><button type="button" class="link-btn" data-action="share-sync">分享同步码</button><button type="button" class="link-btn" data-action="receive-sync">接收同步码</button></div>' +
      '</div>';
    }
    return '<div class="card sync-card">' +
      '<div class="card-head" style="margin-bottom:6px"><h2>团队实时同步</h2><span class="sync-state ' + sync.status + '" data-sync-badge>' + esc(syncStatusText()) + '</span></div>' +
      '<div class="sync-room-row">' +
        '<span class="sync-room-lbl">房间码</span>' +
        '<span class="sync-room-code">' + esc(sync.room) + '</span>' +
        '<button type="button" class="btn-mini" data-action="copy-room">复制</button>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:8px">' +
        '<button type="button" class="btn btn-soft grow sync-btn" data-action="copy-room-link">复制邀请链接</button>' +
        '<button type="button" class="btn btn-ghost sync-btn" style="flex:none" data-action="leave-room">离开房间</button>' +
      '</div>' +
      '<p class="footnote">队友打开同一个网页并加入这个房间码（或打开邀请链接）即可。任何人记录 / 修正回合后，其他人会自动实时同步；「是否提醒 / 静音」属于本机设置。若长时间连不上，可检查网络后重新创建房间。</p>' +
      '<div class="mini-actions"><button type="button" class="link-btn" data-action="share-sync">分享同步码（备用）</button><button type="button" class="link-btn" data-action="receive-sync">接收同步码（备用）</button></div>' +
    '</div>';
  }

  function matchHTML() {
    const m = store.match, s = sim, n = m.rounds.length;
    const enemyWins = m.rounds.reduce(function (a, r) { return a + (r.enemyWon ? 1 : 0); }, 0);
    const ourWins = n - enemyWins;
    const sideNow = s.nextSide;
    const halfLabel = s.matchOver ? '对局结束' : (s.halfIndexNext === 0 ? '上半场' : '下半场');
    const played = s.matchOver ? m.halfLength : (n % m.halfLength);
    const pct = s.matchOver ? 100 : Math.round(played / m.halfLength * 100);
    const showReset = s.halfBreak && !s.matchOver;

    let html = '';

    /* 头部 */
    html += '<div class="card hero">' +
      '<div class="hero-top">' +
        '<div class="side-badge side-' + sideNow.toLowerCase() + '">' +
          '<span class="side-big">' + sideNow + '</span>' +
          '<span class="side-sub">' + (sideNow === 'T' ? '恐怖分子' : '反恐精英') + '</span>' +
        '</div>' +
        '<div class="hero-mid">' +
          '<div class="hero-round">' + (s.matchOver ? '对局结束' : 'R' + s.nextRoundNo + '<span> 回合</span>') + '</div>' +
          '<div class="hero-sub">' + halfLabel + ' · 已记录 ' + played + ' / ' + s.halfLen + ' 回合</div>' +
        '</div>' +
        '<div class="hero-score">' +
          '<div class="score-col"><span class="score-num">' + enemyWins + '</span><span class="score-lbl">敌方</span></div>' +
          '<span class="score-sep">:</span>' +
          '<div class="score-col"><span class="score-num">' + ourWins + '</span><span class="score-lbl">我方</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="progress"><div class="progress-bar" style="width:' + pct + '%"></div></div>' +
      '<div class="hero-foot">' +
        '<span>下回合敌方 <b class="c-' + sideNow.toLowerCase() + '">' + sideNow + '</b></span>' +
        (s.matchOver ? '' : '<span>连败格子 <b>' + s.nextSlots + ' / 4</b> · 下回合输每人 <b>' + fmt(s.nextLossBonus) + '</b></span>') +
      '</div>' +
    '</div>';

    if (s.matchOver) {
      html += '<div class="banner banner-done">对局结束 · 可到「设置」新建对局或载入示例</div>';
    } else if (s.halfBreak) {
      html += '<div class="banner">上半场结束，下半场攻守互换：敌方资金重置为 $800、连败格子回到 1 格、装备清空</div>';
    }

    /* 团队实时同步：一人记录，全队实时可见 */
    html += syncCardHTML();

    /* 资金总览 */
    const td = moneyPair(s.team.mean, s.team.min, s.team.max);
    let teamBig, teamSub;
    if (s.matchOver) { teamBig = '—'; teamSub = '对局已结束'; }
    else if (showReset) { teamBig = fmt(RULES.START_MONEY * 5); teamSub = '换边重置 · 每人 $800'; }
    else { teamBig = td.big; teamSub = td.exact ? '全队合计' : td.small + ' · 全队合计'; }
    html += '<div class="card">' +
      '<div class="card-head"><h2>敌方资金总览</h2><span class="hint">' + (s.matchOver ? '' : (showReset ? '换边重置后' : '下回合冻结时间前可用')) + '</span></div>' +
      '<div class="team-line"><div class="team-big">' + teamBig + '</div><div class="team-sub">' + teamSub + '</div></div>' +
      '<div class="mini-stats">' +
        '<div class="mini-stat"><span class="ms-lbl">连败格子（0–4）</span><span class="ms-val">' + s.nextSlots + ' 格</span></div>' +
        '<div class="mini-stat"><span class="ms-lbl">下回合若输 · 每人</span><span class="ms-val">' + fmt(s.nextLossBonus) + '</span></div>' +
      '</div>' +
    '</div>';

    /* AWP 风险 */
    const risk = s.players.filter(function (p) { return p.awpLevel !== 'none'; });
    let awpBody;
    if (s.matchOver) {
      awpBody = '<div class="empty-line">对局已结束</div>';
    } else if (showReset) {
      awpBody = '<div class="empty-line">半场换边后资金重置为 $800<br><span class="dim">新半场开始后才能重新判断 AWP 风险</span></div>';
    } else if (!risk.length) {
      const rich = s.players.slice().sort(function (a, b) { return b.money.max - a.money.max; })[0];
      const gap = RULES.AWP_PRICE - rich.money.max;
      awpBody = '<div class="empty-line">下回合暂无人买得起 AWP<br><span class="dim">最接近：' + esc(getName(rich.idx)) + ' 最高 ' + fmt(rich.money.max) + '，还差 ' + fmt(gap) + '</span></div>';
    } else {
      const order = { certain: 0, possible: 1, held: 2 };
      risk.sort(function (a, b) { return order[a.awpLevel] - order[b.awpLevel] || b.money.mean - a.money.mean; });
      awpBody = risk.map(function (p) {
        const mp = moneyPair(p.money.mean, p.money.min, p.money.max);
        let tag, sub;
        if (p.awpLevel === 'certain') tag = '<span class="tag tag-certain">确定可买 · $4,750 以上</span>';
        else if (p.awpLevel === 'possible') tag = '<span class="tag tag-possible">可能可买 · ' + pctText(p.probCanBuy) + '</span>';
        else tag = '<span class="tag tag-held">已持 AWP</span>';
        sub = mp.exact ? '资金 ' + mp.big : '资金 ' + fmt(p.money.min) + '–' + fmt(p.money.max);
        return '<div class="alert-line">' +
          '<div class="al-left"><span class="al-name">' + esc(getName(p.idx)) + '</span>' + tag + '</div>' +
          '<div class="al-right">' + sub + '</div>' +
        '</div>';
      }).join('');
    }
    html += '<div class="card">' +
      '<div class="card-head"><h2>下回合 AWP 风险</h2><span class="hint">阈值 $4,750</span></div>' +
      awpBody +
    '</div>';

    /* 逐人状态 */
    const prow = s.players.map(function (p) {
      const mp = moneyPair(p.money.mean, p.money.min, p.money.max);
      const w = distText(p.weaponDist, 'weapon');
      const ar = distText(p.armorDist, 'armor');
      const lvlTag = p.awpLevel === 'certain' ? '<span class="mini-tag cert">确定可买 AWP</span>'
        : p.awpLevel === 'possible' ? '<span class="mini-tag poss">可能可买 AWP</span>'
        : p.awpLevel === 'held' ? '<span class="mini-tag held">已持 AWP</span>' : '';
      const big = s.matchOver ? '—' : (showReset ? fmt(RULES.START_MONEY) : mp.big);
      const small = s.matchOver || showReset ? '' : (mp.small || '');
      return '<div class="player-row">' +
        '<div class="p-idx">' + (p.idx + 1) + '</div>' +
        '<div class="p-main">' +
          '<div class="p-name">' + esc(getName(p.idx)) + ' ' + lvlTag + '</div>' +
          '<div class="p-equip">' + (showReset ? '装备已清空' : (w + ' · ' + ar)) + '</div>' +
        '</div>' +
        '<div class="p-money">' +
          '<div class="p-big">' + big + '</div>' +
          (small ? '<div class="p-small">' + small + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    html += '<div class="card">' +
      '<div class="card-head"><h2>敌方逐人状态</h2><span class="hint">' + (showReset ? '换边后重置' : (s.matchOver ? '' : '资金 · 保留装备')) + '</span></div>' +
      '<div class="player-list">' + prow + '</div>' +
      (showReset ? '<div class="card-note">换边后所有装备清空，下回合的武器与护甲需重新购买。</div>' : '') +
    '</div>';

    /* 回合记录 */
    let tl;
    if (!n) {
      tl = '<div class="empty-line">还没有回合记录。<br><span class="dim">点击下方按钮开始记录第 1 回合；看不清的字段可选「不知道 / 未知」，由引擎推测。</span></div>';
    } else {
      const items = [];
      for (let i = n - 1; i >= 0; i--) {
        const r = m.rounds[i];
        const side = E.sideOfRound(m, i);
        const info = roundBrief(r, side);
        const inc = s.roundStats[i] && s.roundStats[i].income;
        let incomeTxt = '';
        if (inc) incomeTxt = (Math.abs(inc.max - inc.min) < 0.5) ? '团队收入 +' + fmt(inc.mean) : '团队收入 ≈' + fmt10(inc.mean) + '（' + fmt(inc.min) + '–' + fmt(inc.max) + '）';
        items.push('<div class="tl-item">' +
          '<div class="tl-badge ' + (r.enemyWon ? 'won' : 'lost') + '">R' + (i + 1) + '</div>' +
          '<div class="tl-main">' +
            '<div class="tl-title">' + info.title + '</div>' +
            '<div class="tl-sub">' + info.sub + (info.sub ? ' · ' : '') + incomeTxt + '</div>' +
          '</div>' +
          '<button type="button" class="icon-btn tl-edit" data-action="edit-round" data-idx="' + i + '" aria-label="修正第 ' + (i + 1) + ' 回合">' + ICON_EDIT + '</button>' +
        '</div>');
      }
      tl = items.join('');
    }
    html += '<div class="card">' +
      '<div class="card-head"><h2>回合记录</h2><span class="hint">' + (n ? '最近在前 · 点 ✎ 可修正' : '') + '</span></div>' +
      '<div class="timeline">' + tl + '</div>' +
    '</div>';

    /* 底部固定按钮 */
    if (s.matchOver) {
      html += '<div class="cta-fixed"><button type="button" class="cta cta-soft" data-action="go-settings">对局结束 · 新建对局</button></div>';
    } else {
      html += '<div class="cta-fixed"><button type="button" class="cta" data-action="open-round">＋ 记录第 ' + (n + 1) + ' 回合' + (s.halfBreak ? '（下半场）' : '') + '</button></div>';
    }
    return html;
  }

  /* ---------------- 渲染：预测页 ---------------- */
  function policyNote(policy) {
    if (policy === 'none') return '不消费：只算回合收入、不扣购买花费（资金上界，最早可能回合）。';
    if (policy === 'max') return '买满：只要负担得起就升级最贵武器（含 AWP）并补齐护甲与道具（资金下界）。';
    return '按最可能购买：有钱时买入可负担的主力步枪、补甲并尽量补满道具，否则半起或存钱。';
  }
  function scenarioNote(sc) {
    if (sc === 'win') return '情景：敌方赢下剩余全部回合。';
    if (sc === 'lose') return '情景：敌方输掉剩余全部回合。';
    return '情景：剩余回合按 50% 胜率随机。';
  }

  function predictHTML() {
    const m = store.match, s = sim;
    const pred = E.predict(matchSetup(), m.rounds, { scenario: ui.scenario, policy: ui.policy, samples: 250 });

    if (!pred.future.length) {
      const why = s.matchOver ? '对局已结束。' : '上半场已结束，换边后资金重置为 $800、连败回到 1 格。';
      let out = '<div class="card">' +
        '<div class="card-head"><h2>本半场 AWP 预测</h2></div>' +
        '<div class="empty-line">' + why + '<br><span class="dim">进入下半场并记录回合后，这里会预测剩余回合的 AWP 风险。</span></div>' +
      '</div>';
      if (!s.matchOver) {
        out += '<div class="card"><div class="card-head"><h2>按回合提醒开关</h2><span class="hint">换边后自动重置</span></div>' +
          '<div class="empty-line">下半场开始后可按回合设置提醒开关。</div></div>';
      }
      out += '<div class="card"><div class="card-head"><h2>说明</h2></div><p class="footnote" style="margin-top:0">预测只覆盖当前半场的剩余回合：半场换边会重置资金、连败与装备，因此不跨半场推演。回到「对局」记录当前半场回合即可看到逐人逐回合概率。</p></div>';
      return out;
    }

    const scenarioBtns = [['neutral', '中性 50%'], ['win', '敌方全胜'], ['lose', '敌方全败']];
    const policyBtns = [['likely', '按最可能购买'], ['none', '不消费'], ['max', '买满']];
    let html = '';

    html += '<div class="card">' +
      '<div class="card-head"><h2>本半场 AWP 预测</h2><span class="hint">剩余 ' + pred.future.length + ' 回合</span></div>' +
      '<div class="ctl-label">胜负情景</div>' +
      '<div class="seg seg-3">' + scenarioBtns.map(function (b) {
        return '<button type="button" class="seg-btn ' + (ui.scenario === b[0] ? 'on' : '') + '" data-action="set-scenario" data-v="' + b[0] + '">' + b[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="ctl-label">消费假设</div>' +
      '<div class="seg seg-3">' + policyBtns.map(function (b) {
        return '<button type="button" class="seg-btn ' + (ui.policy === b[0] ? 'on' : '') + '" data-action="set-policy" data-v="' + b[0] + '">' + b[1] + '</button>';
      }).join('') + '</div>' +
      '<p class="footnote">' + scenarioNote(ui.scenario) + policyNote(ui.policy) + '未来击杀奖励按每回合 1–5 杀 × $300 估算；每格为冻结时间开始时「可用资金 ≥ $4,750」的采样概率（' + pred.sampleCount + ' 次）。仅供决策参考。</p>' +
    '</div>';

    const rows = pred.players.map(function (pl) {
      const sp = s.players[pl.idx];
      const probs = pl.probs;
      let earliest = -1, high = -1;
      for (let f = 0; f < probs.length; f++) {
        if (earliest < 0 && probs[f] >= 0.05) earliest = f;
        if (high < 0 && probs[f] >= 0.8) high = f;
      }
      const cells = pred.future.map(function (no, f) {
        const p = probs[f];
        let tier = 'zero';
        if (p >= 0.8) tier = 'high';
        else if (p >= 0.3) tier = 'mid';
        else if (p >= 0.05) tier = 'low';
        return '<div class="pcell tier-' + tier + '"><span class="pcell-r">R' + no + '</span><span class="pcell-p">' + pctText(p) + '</span></div>';
      }).join('');
      const earlyTxt = (earliest >= 0 ? '最早可能 R' + pred.future[earliest] : '本半场无可能回合') + (high >= 0 ? ' · 80%+ R' + pred.future[high] : '');
      const moneyTxt = sp.money.min === sp.money.max ? fmt(sp.money.min) : '≈' + fmt10(sp.money.mean);
      return '<div class="pred-player">' +
        '<div class="pred-head">' +
          '<div class="pred-name">' + esc(getName(pl.idx)) + '<span class="pred-money">当前资金 ' + moneyTxt + '</span></div>' +
          '<div class="pred-early">' + earlyTxt + '</div>' +
        '</div>' +
        '<div class="pred-cells">' + cells + '</div>' +
      '</div>';
    }).join('');

    html += '<div class="card">' +
      '<div class="card-head"><h2>逐人逐回合风险</h2><span class="hint">概率 = 买得起 AWP</span></div>' +
      '<div class="pred-list">' + rows + '</div>' +
      '<div class="legend"><span class="lg tier-high"></span>≥80% 高<span class="lg tier-mid"></span>30–80% 中<span class="lg tier-low"></span>5–30% 低<span class="lg tier-zero"></span>&lt;5%</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-head"><h2>按回合提醒开关</h2><span class="hint">关闭的回合不弹窗</span></div>' +
      '<div class="round-chips">' + pred.future.map(function (no) {
        const on = store.prefs.perRound[no] !== false;
        return '<button type="button" class="round-chip ' + (on ? 'on' : '') + '" data-action="toggle-round-alert" data-no="' + no + '">R' + no + '<span>' + (on ? '提醒' : '已关') + '</span></button>';
      }).join('') + '</div>' +
      '<p class="footnote">AWP 提醒只在玩家等级上升（可能 → 确定）或出现新的满足者时主动弹出；等级不变不重复弹。这里可按回合单独开关（每个回合结算后生效）。</p>' +
    '</div>';

    return html;
  }

  /* ---------------- 渲染：设置页 ---------------- */
  function settingsHTML() {
    const m = store.match, p = store.prefs, n = m.rounds.length;
    let html = '';

    html += '<div class="card">' +
      '<div class="card-head"><h2>对局设置</h2></div>' +
      '<div class="ctl-label">敌方开局阵营（上半场）</div>' +
      '<div class="seg seg-2">' +
        '<button type="button" class="seg-btn ' + (m.startSide === 'T' ? 'on' : '') + '" data-action="set-side" data-v="T">T · 恐怖分子</button>' +
        '<button type="button" class="seg-btn ' + (m.startSide === 'CT' ? 'on' : '') + '" data-action="set-side" data-v="CT">CT · 反恐精英</button>' +
      '</div>' +
      '<div class="ctl-label">半场回合数</div>' +
      '<div class="seg seg-3">' + HALF_OPTIONS.map(function (v) {
        return '<button type="button" class="seg-btn ' + (m.halfLength === v ? 'on' : '') + '" data-action="set-halflen" data-v="' + v + '">' + v + ' 回合</button>';
      }).join('') + '</div>' +
      (n
        ? '<p class="footnote">已有 ' + n + ' 个回合记录：修改阵营或半场回合数会按新设置重新结算全部回合（会先确认）。</p>'
        : '<p class="footnote">默认 MR12：上半场 12 回合后换边，无加时赛；下半场打完后对局结束。</p>') +
      '<div class="ctl-label">敌方玩家名称</div>' +
      '<div class="name-grid">' + [0, 1, 2, 3, 4].map(function (i) {
        return '<input class="txt" type="text" maxlength="10" autocomplete="off" data-input="player-name" data-i="' + i + '" value="' + esc(m.names[i] || '') + '" placeholder="P' + (i + 1) + '">';
      }).join('') + '</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-head"><h2>对局操作</h2></div>' +
      '<div class="btn-row">' +
        '<button type="button" class="btn btn-soft grow" data-action="load-sample">载入示例对局</button>' +
        '<button type="button" class="btn btn-danger-ghost grow" data-action="new-match">新建对局</button>' +
      '</div>' +
      '<p class="footnote">新建对局会清空当前回合记录与提醒状态；名称、阵营与半场设置保留。「载入示例对局」会替换当前对局，用于体验推测与提醒效果。</p>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-head"><h2>数据备份</h2><span class="hint">仅保存在本机</span></div>' +
      '<p class="footnote" style="margin-top:0">对局记录、玩家名称与提醒设置都保存在本机浏览器。清除浏览器数据、换手机或卸载前请先导出备份；导入备份会替换当前数据（会先确认）。</p>' +
      '<div class="btn-row" style="margin-top:10px">' +
        '<button type="button" class="btn btn-soft grow" data-action="export-backup">导出备份</button>' +
        '<button type="button" class="btn btn-soft grow" data-action="import-backup">导入备份</button>' +
      '</div>' +
      '<input type="file" id="importFile" accept="application/json,.json" hidden data-change="import-file">' +
    '</div>';

    const mutedList = [];
    for (let i = 0; i < 5; i++) {
      if (p.mutedThisHalf[i]) mutedList.push({ i: i, scope: 'half', label: '本半场静音' });
      else if (p.mutedThisMatch[i]) mutedList.push({ i: i, scope: 'match', label: '本场静音' });
    }
    html += '<div class="card">' +
      '<div class="card-head"><h2>AWP 提醒</h2></div>' +
      '<div class="switch-row">' +
        '<div><div class="sw-title">提醒总开关</div><div class="sw-sub">可买 AWP 时提醒：确定 / 可能 / 已持</div></div>' +
        '<button type="button" class="switch ' + (p.alertsEnabled ? 'on' : '') + '" data-action="toggle-alerts" aria-label="提醒总开关"></button>' +
      '</div>' +
      '<div class="switch-row">' +
        '<div><div class="sw-title">本场静音</div><div class="sw-sub">不再弹出本场 AWP 提醒（常驻风险列表仍显示）</div></div>' +
        '<button type="button" class="switch ' + (p.matchMuted ? 'on' : '') + '" data-action="toggle-match-mute" aria-label="本场静音"></button>' +
      '</div>' +
      (mutedList.length
        ? '<div class="ctl-label">已静音的玩家（点按解除）</div><div class="chips">' + mutedList.map(function (x) {
          return '<button type="button" class="chip chip-removable" data-action="' + (x.scope === 'half' ? 'unmute-half' : 'unmute-match') + '" data-i="' + x.i + '">' + esc(getName(x.i)) + ' · ' + x.label + ' ✕</button>';
        }).join('') + '</div>'
        : '') +
      '<p class="footnote">同一玩家等级不变时不重复弹窗，只在「无 → 可能 → 确定」或新玩家满足时提醒；「已持 AWP」不弹窗只标记。半场换边时自动重置按回合开关与静音。触发判定时刻为下回合冻结时间开始前（收入已结算、尚未扣下回合购买）。</p>' +
    '</div>';

    if (location.protocol === 'file:') {
      html += '<div class="card">' +
        '<div class="card-head"><h2>离线使用</h2><span class="offline-badge on">本地文件</span></div>' +
        '<ul class="rule-list">' +
          '<li>当前是<b>单文件离线版</b>：全部代码都在这个 HTML 文件里，<b>不需要网络</b>，直接用手机浏览器打开即可使用。</li>' +
          '<li>对局数据保存在当前浏览器的本地存储（localStorage）里；换浏览器打开或清除浏览器数据会看不到之前的记录，请用「数据备份」导出 / 导入。</li>' +
          '<li>以后更新版本时，先导出备份，再在新的单文件页面里导入即可。</li>' +
        '</ul>' +
      '</div>';
    } else {
      html += '<div class="card">' +
        '<div class="card-head"><h2>离线使用</h2><span class="offline-badge ' + (swReady ? 'on' : (('serviceWorker' in navigator) ? '' : 'off')) + '" data-offline-badge>' + (swReady ? '已缓存 ✓' : (('serviceWorker' in navigator) ? '缓存中…' : '不支持')) + '</span></div>' +
        '<ul class="rule-list">' +
          '<li>本应用是 PWA：<b>首次联网打开时</b>会把全部页面文件缓存到本机，之后<b>断网也能打开和使用</b>。</li>' +
          '<li>手机浏览器菜单里选「添加到主屏幕 / 安装应用」，以后从桌面图标全屏打开，离线同样可用。</li>' +
          '<li>对局数据保存在本机浏览器（localStorage），离线时照常记录；但清除浏览器网站数据会一并清掉记录。</li>' +
          '<li>如果长期没联网被系统回收了缓存：连一次网重新打开本页即可恢复离线能力，数据不受影响。</li>' +
        '</ul>' +
      '</div>';
    }

    html += '<div class="card">' +
      '<div class="card-head"><h2>规则速查</h2><span class="hint">价目与规则以本表为准</span></div>' +
      '<details class="acc" open><summary>回合奖励与连败格子</summary>' +
        '<ul class="rule-list">' +
          '<li>起始资金 <b>$800</b>，每人上限 <b>$16,000</b>；半场换边资金重置 $800、连败 1 格、装备清空；无加时赛。</li>' +
          '<li>胜利：歼灭 / 超时每人 <b>$3,250</b>；引爆 / 拆包每人 <b>$3,500</b>。</li>' +
          '<li>战败奖金 = <b>$1,400 + $500 × 格子</b>（0–4 格）。</li>' +
          '<li>初始 <b>1 格（$1,900）</b>；每输一局按当前格发钱后 +1 格（上限 4 格 = $3,400）；每赢一局 −2 格（下限 0 格 = $1,400）。</li>' +
          '<li>安包者 <b>+$300</b>（无论本局输赢）；T 安包后输局全队每人额外 <b>+$600</b>；拆包成功者 <b>+$300</b>。</li>' +
          '<li>击杀赏金只有四档：<b>$100</b>（AWP）、<b>$300</b>（默认手枪 / Tec-9 / Five-SeveN / Galil / FAMAS / AK-47 / M4A1/M4A4）、<b>$600</b>（MAC-10 / MP9）、<b>$1,500</b>（刀）；投掷物击杀不计。录入时直接为每名敌人选择各档次数。</li>' +
          '<li>存活保留武器与护甲（耐久忽略：无甲 / 半甲 / 全甲）；阵亡清空装备；道具不跨回合保留、每回合重买；不建模捡枪 / 掉枪。</li>' +
        '</ul>' +
      '</details>' +
      '<details class="acc"><summary>武器价目与击杀奖励</summary>' +
        '<table class="tbl"><thead><tr><th>阵营</th><th>武器</th><th>价格</th><th>击杀奖励</th></tr></thead><tbody>' +
          POOL.T.map(function (id, i) {
            return '<tr><td>' + (i === 0 ? 'T' : '') + '</td><td>' + WEAPONS[id].label + '</td><td>' + fmt(WEAPONS[id].price) + '</td><td>' + fmt(WEAPONS[id].kill) + '</td></tr>';
          }).join('') +
          POOL.CT.map(function (id, i) {
            return '<tr><td>' + (i === 0 ? 'CT' : '') + '</td><td>' + WEAPONS[id].label + '</td><td>' + fmt(WEAPONS[id].price) + '</td><td>' + fmt(WEAPONS[id].kill) + '</td></tr>';
          }).join('') +
        '</tbody></table>' +
        '<p class="footnote">T 与 CT 武器池互不通用；AWP 双方均可购买；默认手枪免费（T：Glock-18，CT：USP-S）。</p>' +
      '</details>' +
      '<details class="acc"><summary>护甲与道具</summary>' +
        '<table class="tbl"><thead><tr><th>物品</th><th>价格</th><th>限制</th></tr></thead><tbody>' +
          '<tr><td>半甲</td><td>$650</td><td>—</td></tr>' +
          '<tr><td>全甲</td><td>$1,000</td><td>已有半甲补全甲也按 $1,000 整购</td></tr>' +
          '<tr><td>闪光弹</td><td>$200</td><td>每人最多 2 个</td></tr>' +
          '<tr><td>烟雾弹</td><td>$300</td><td>每人最多 1 个</td></tr>' +
          '<tr><td>手雷</td><td>$300</td><td>每人最多 1 个</td></tr>' +
          '<tr><td>燃烧弹（T / CT）</td><td>$400 / $500</td><td>每人最多 1 个</td></tr>' +
          '<tr><td>道具总数</td><td>—</td><td>每人每回合最多 4 个</td></tr>' +
        '</tbody></table>' +
        '<p class="footnote">不建模拆弹器（$400），但拆包成功者的 +$300 仍计入。</p>' +
      '</details>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="card-head"><h2>关于推测</h2></div>' +
      '<p class="footnote" style="margin-top:0">对局记录里可以随时留空为「未知 / 不知道」。安包与拆包未知时按 50% / 40% 等常见比例抽样；购买未知时按资金把玩家分成「全起 / 半起 / 存钱」三类行为随机抽样（资金越多越倾向全起）：全起默认买最可负担的主力步枪（已持枪不换）+ 全甲（买得起就买）+ 烟 + 火 + 2 闪（按剩余资金依次购买，不自动买雷）；钱不够时退而买半甲或更少的道具。击杀赏金也会用于推断：$100 → 推断购入 AWP；$600 → 推断购入本方冲锋枪（MAC-10 / MP9）；$300 与 $1,500 不指定具体枪。填写购买时，按资金上限买不起的武器选项会自动隐藏；也可以把某人的购买设为「与另一人相同」。每次修改任意回合后整场从头重算；不确定项以区间与概率展示，信息齐全时给出精确值。</p>' +
      '<p class="footnote data-note">所有数据只保存在本机浏览器（localStorage），不会上传。</p>' +
    '</div>';

    return html;
  }

  /* ---------------- 录入用的草稿数据 ---------------- */
  function newDraft(side) {
    return {
      mode: 'new', index: store.match.rounds.length, side: side,
      enemyWon: true, winMethod: 'other',
      plant: 'no', defuse: 'no',
      bounties: [0, 1, 2, 3, 4].map(function () { return [0, 0, 0, 0]; }),
      survivors: [false, false, false, false, false],
      buys: [0, 1, 2, 3, 4].map(function () { return { weapon: 'unknown', armor: 'unknown', utility: 'unknown' }; })
    };
  }
  function draftFromRound(r, side, index) {
    return {
      mode: 'edit', index: index, side: side,
      enemyWon: !!r.enemyWon,
      winMethod: r.winMethod || 'other',
      plant: side === 'T' ? r.plant : 'no',
      defuse: side === 'CT' ? r.defuse : 'no',
      bounties: E.normalizeBounties(r).map(function (row) { return row.slice(); }),
      survivors: [0, 1, 2, 3, 4].map(function (i) { return !!(r.survivors && r.survivors[i]); }),
      buys: [0, 1, 2, 3, 4].map(function (i) {
        const b = r.buys && r.buys[i];
        if (!b) return { weapon: 'unknown', armor: 'unknown', utility: 'unknown' };
        return {
          weapon: b.weapon, armor: b.armor,
          utility: b.utility === 'unknown' ? 'unknown' : Object.assign(emptyUtility(), b.utility)
        };
      })
    };
  }
  function parseChoice(v) {
    if (v === 'no' || v === 'unknown') return v;
    return +v;
  }

  // 某回合开始前每名玩家的资金上限（用于隐藏买不起的武器、预算判断）
  function moneyMaxBeforeRound(index) {
    const m = store.match;
    if (index > 0 && index % m.halfLength === 0) {
      return [RULES.START_MONEY, RULES.START_MONEY, RULES.START_MONEY, RULES.START_MONEY, RULES.START_MONEY];
    }
    let res;
    if (index === m.rounds.length) res = sim;
    else res = E.simulate(matchSetup(), m.rounds.slice(0, index), { samples: 400 });
    return res.players.map(function (p) { return p.money.max; });
  }
  // 草稿里玩家 i 实际使用的购买（如设置了「与某人相同」则返回那人的下标）
  function effectiveBuyIndex(d, i) {
    let j = i, guard = 0;
    while (d.buys[j] && d.buys[j].linkTo != null && guard++ < 10) j = d.buys[j].linkTo;
    return j;
  }

  /* ---------------- 渲染：录入弹层 ---------------- */
  function openSheet(index) {
    const m = store.match;
    if (index == null) {
      draft = newDraft(E.sideOfRound(m, m.rounds.length));
    } else {
      draft = draftFromRound(m.rounds[index], E.sideOfRound(m, index), index);
    }
    draft.moneyMax = moneyMaxBeforeRound(draft.index);
    draftOpen = {};
    renderSheet();
    const w = $('#sheetWrap');
    w.hidden = false;
    document.body.classList.add('no-scroll');
    requestAnimationFrame(function () { w.classList.add('show'); });
  }

  function closeSheet() {
    const w = $('#sheetWrap');
    w.classList.remove('show');
    document.body.classList.remove('no-scroll');
    draft = null;
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(function () { w.hidden = true; }, 240);
  }

  function renderSheet() {
    if (!draft) return;
    const prev = $('#sheetBody');
    const prevScroll = prev ? prev.scrollTop : 0;
    const panel = $('#sheetPanel');
    panel.innerHTML = sheetHTML();
    const body = $('#sheetBody');
    if (body) body.scrollTop = prevScroll;
  }

  function sheetHTML() {
    const m = store.match, side = draft.side;
    const roundNo = draft.index + 1;
    const isNew = draft.mode === 'new';
    const halfNo = Math.floor(draft.index / m.halfLength) + 1;
    const halfLabel = halfNo <= 1 ? '上半场' : '下半场';
    const slotsBefore = isNew ? sim.nextSlots : E.lossSlotsBefore(m, m.rounds, draft.index);

    /* ---- 奖励预览 ---- */
    let preview;
    if (draft.enemyWon) {
      const base = draft.winMethod === 'bomb' ? fmt(RULES.WIN_BOMB) : (draft.winMethod === 'other' ? fmt(RULES.WIN_ELIM) : '$3,250–$3,500');
      preview = '胜方奖励：每人 +' + base;
    } else {
      preview = '战败奖金：每人 +' + fmt(RULES.LOSS_BASE + RULES.LOSS_STEP * slotsBefore) + '（' + slotsBefore + ' 格）';
      if (side === 'T' && draft.plant !== 'no') preview += (draft.plant === 'unknown' ? ' · 若安包则每人再 +$600' : ' · 安包后输局每人再 +$600') + '，安包者 +$300';
    }

    /* ---- 1. 回合结果 ---- */
    const plantChips = side === 'T'
      ? '<div class="field-label">敌方是否安包</div><div class="chips">' +
        '<button type="button" class="chip ' + (draft.plant === 'no' ? 'on' : '') + '" data-action="set-plant" data-v="no">未安包</button>' +
        [0, 1, 2, 3, 4].map(function (i) {
          return '<button type="button" class="chip ' + (draft.plant === i ? 'on' : '') + '" data-action="set-plant" data-v="' + i + '">' + esc(getName(i)) + ' 安包</button>';
        }).join('') +
        '<button type="button" class="chip ' + (draft.plant === 'unknown' ? 'on' : '') + '" data-action="set-plant" data-v="unknown">不知道</button>' +
      '</div>'
      : '';
    const defuseChips = side === 'CT'
      ? '<div class="field-label">敌方是否拆包成功</div><div class="chips">' +
        '<button type="button" class="chip ' + (draft.defuse === 'no' ? 'on' : '') + '" data-action="set-defuse" data-v="no">未拆包</button>' +
        [0, 1, 2, 3, 4].map(function (i) {
          return '<button type="button" class="chip ' + (draft.defuse === i ? 'on' : '') + '" data-action="set-defuse" data-v="' + i + '">' + esc(getName(i)) + ' 拆包</button>';
        }).join('') +
        '<button type="button" class="chip ' + (draft.defuse === 'unknown' ? 'on' : '') + '" data-action="set-defuse" data-v="unknown">不知道</button>' +
      '</div>'
      : '';
    const secResult = '<div class="sec">' +
      '<div class="sec-title"><span class="step">1</span>回合结果</div>' +
      '<div class="seg seg-2">' +
        '<button type="button" class="seg-btn s-win ' + (draft.enemyWon ? 'on' : '') + '" data-action="set-won" data-v="1">敌方胜</button>' +
        '<button type="button" class="seg-btn s-lose ' + (!draft.enemyWon ? 'on' : '') + '" data-action="set-won" data-v="0">敌方负</button>' +
      '</div>' +
      (draft.enemyWon
        ? '<div class="field-label">获胜方式（决定胜方奖励）</div><div class="chips">' +
          '<button type="button" class="chip ' + (draft.winMethod === 'bomb' ? 'on' : '') + '" data-action="set-method" data-v="bomb">引爆 / 拆包 <em>$3,500</em></button>' +
          '<button type="button" class="chip ' + (draft.winMethod === 'other' ? 'on' : '') + '" data-action="set-method" data-v="other">歼灭 / 超时 <em>$3,250</em></button>' +
          '<button type="button" class="chip ' + (draft.winMethod === 'unknown' ? 'on' : '') + '" data-action="set-method" data-v="unknown">不知道</button>' +
        '</div>'
        : '') +
      plantChips + defuseChips +
      '<div class="reward-preview">' + preview + '</div>' +
    '</div>';

    /* ---- 2. 击杀赏金（列出 5 人，每人选择四档次数） ---- */
    const KILL_TIERS_UI = [100, 300, 600, 1500];
    const btRows = [0, 1, 2, 3, 4].map(function (i) {
      const row = draft.bounties[i] || [0, 0, 0, 0];
      const total = row[0] * 100 + row[1] * 300 + row[2] * 600 + row[3] * 1500;
      return '<div class="bt-row">' +
        '<div class="bt-name"><span>' + esc(getName(i)) + '</span>' + (total ? '<em>+' + fmt(total) + '</em>' : '') + '</div>' +
        KILL_TIERS_UI.map(function (tier, t) {
          return '<div class="bt-cell ' + (row[t] > 0 ? 'has' : '') + '">' +
            '<button type="button" data-action="bounty-dec" data-i="' + i + '" data-t="' + t + '"' + (row[t] <= 0 ? ' disabled' : '') + ' aria-label="' + esc(getName(i)) + ' 减少 $' + tier + ' 击杀">−</button>' +
            '<span>' + row[t] + '</span>' +
            '<button type="button" data-action="bounty-inc" data-i="' + i + '" data-t="' + t + '"' + (row[t] >= 9 ? ' disabled' : '') + ' aria-label="' + esc(getName(i)) + ' 增加 $' + tier + ' 击杀">＋</button>' +
          '</div>';
        }).join('') +
      '</div>';
    }).join('');
    const secKills = '<div class="sec">' +
      '<div class="sec-title"><span class="step">2</span>敌方击杀赏金<span class="sec-note">在每人名下选择档位次数</span></div>' +
      '<div class="bt-head"><span class="bt-name">玩家</span>' + KILL_TIERS_UI.map(function (t) { return '<span>$' + t.toLocaleString('en-US') + '</span>'; }).join('') + '</div>' +
      '<div class="bounty-table">' + btRows + '</div>' +
      '<div class="sec-hint">击杀赏金只有四档：$100（AWP 击杀）· $300（默认手枪 / 步枪 / Tec-9 / Five-SeveN）· $600（MAC-10 / MP9 冲锋枪）· $1,500（刀）；投掷物击杀不计。用 ＋/− 记录每人各档击杀次数；用「未知」购买时，$100 推断购入 AWP，$600 推断购入本方冲锋枪。</div>' +
    '</div>';

    /* ---- 3. 存活 ---- */
    const survChips = [0, 1, 2, 3, 4].map(function (i) {
      return '<button type="button" class="chip chip-p ' + (draft.survivors[i] ? 'on' : '') + '" data-action="toggle-survivor" data-i="' + i + '">' + esc(getName(i)) + (draft.survivors[i] ? ' ✓' : '') + '</button>';
    }).join('');
    const secSurv = '<div class="sec">' +
      '<div class="sec-title"><span class="step">3</span>回合结束存活<span class="sec-note">存活保留武器与护甲</span></div>' +
      '<div class="chips">' + survChips + '</div>' +
      '<div class="mini-actions">' +
        '<button type="button" class="link-btn" data-action="survivors-all" data-v="1">全存活</button>' +
        '<button type="button" class="link-btn" data-action="survivors-all" data-v="0">全阵亡</button>' +
        '<span class="sec-hint" style="margin:0">点选存活者；未选 = 阵亡</span>' +
      '</div>' +
    '</div>';

    /* ---- 4. 购买 ---- */
    function inferredOf(i) {
      const b = draft.bounties[i] || [0, 0, 0, 0];
      const set = {};
      if (b[0] > 0) set.awp = true;
      if (b[2] > 0) set[side === 'T' ? 'mac10' : 'mp9'] = true;
      const keys = Object.keys(set);
      return keys.length === 1 ? keys[0] : null;
    }
    function buySummary(b) {
      const w = b.weapon === 'unknown' ? '枪未知' : (b.weapon === 'none' ? '不买枪' : WEAPONS[b.weapon].label);
      const a = b.armor === 'unknown' ? '甲未知' : (b.armor === 'none' ? '不买甲' : (b.armor === 'half' ? '半甲' : '全甲'));
      let u;
      if (b.utility === 'unknown') u = '道具未知';
      else {
        const total = b.utility.flash + b.utility.smoke + b.utility.he + b.utility.fire;
        u = total ? '道具×' + total : '不买道具';
      }
      return w + ' · ' + a + ' · ' + u;
    }
    function linkTargets(i) {
      const arr = [];
      for (let j = 0; j < 5; j++) if (j !== i && draft.buys[j].linkTo == null) arr.push(j);
      return arr;
    }
    function linkChips(i, current) {
      return linkTargets(i).map(function (j) {
        return '<button type="button" class="chip ' + (current === j ? 'on' : '') + '" data-action="set-link" data-i="' + i + '" data-v="' + j + '">同 ' + esc(getName(j)) + '</button>';
      }).join('');
    }
    function buyCardHTML(i) {
      const raw = draft.buys[i];
      const open = !!draftOpen[i];
      const srcIdx = effectiveBuyIndex(draft, i);
      const linked = srcIdx !== i;
      const b = draft.buys[srcIdx];
      const cost = E.buyCost(side, b);
      const costTxt = cost == null ? '花费待推测' : '花费 ' + fmt(cost);
      let editor = '';
      if (open) {
        if (linked) {
          editor = '<div class="buy-body">' +
            '<div class="link-box">' +
              '<div class="link-title">购买视为与 ' + esc(getName(srcIdx)) + ' 相同</div>' +
              '<div class="sec-hint" style="margin-top:4px">保存时本玩家直接使用 ' + esc(getName(srcIdx)) + ' 的武器、护甲与道具；对方修改后自动跟随。</div>' +
              '<div class="chips chips-sm" style="margin-top:8px">' + linkChips(i, raw.linkTo) +
                '<button type="button" class="chip" data-action="unlink-buy" data-i="' + i + '">解除，单独填写</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        } else {
          const inf = inferredOf(i);
          const infHint = (b.weapon === 'unknown' && inf)
            ? '<div class="infer-hint">击杀赏金 ' + (inf === 'awp' ? '$100（AWP）' : '$600（' + WEAPONS[inf].label + '）') + '：武器未知将按「购入 ' + WEAPONS[inf].label + '」推断</div>'
            : '';
          const isUtilUnknown = b.utility === 'unknown';
          // 按该玩家本回合开始前的资金上限，隐藏买不起的武器选项
          const maxMoney = draft.moneyMax ? draft.moneyMax[i] : Infinity;
          const visiblePool = POOL[side].filter(function (w) { return WEAPONS[w].price <= maxMoney || b.weapon === w; });
          const hiddenPool = POOL[side].filter(function (w) { return WEAPONS[w].price > maxMoney && b.weapon !== w; });
          const hideHint = hiddenPool.length
            ? '<div class="sec-hint" style="margin-top:6px">按资金上限 ' + fmt(maxMoney) + ' 买不起，已隐藏：' + hiddenPool.map(function (w) { return WEAPONS[w].label + ' ' + fmt(WEAPONS[w].price); }).join('、') + '</div>'
            : '';
          let utilEditor = '';
          if (!isUtilUnknown) {
            utilEditor = '<div class="util-list">' + ['flash', 'smoke', 'he', 'fire'].map(function (key) {
              const meta = RULES.UTIL[key];
              const val = b.utility[key] || 0;
              const total = b.utility.flash + b.utility.smoke + b.utility.he + b.utility.fire;
              const price = key === 'fire' ? RULES.UTIL.fire.price[side] : meta.price;
              const canInc = val < meta.max && total < RULES.UTIL_TOTAL_MAX;
              return '<div class="util-row">' +
                '<span class="util-name">' + meta.label + ' <em>' + fmt(price) + '</em></span>' +
                '<div class="stepper sm">' +
                  '<button type="button" data-action="util-dec" data-i="' + i + '" data-k="' + key + '"' + (val <= 0 ? ' disabled' : '') + '>−</button>' +
                  '<span>' + val + '</span>' +
                  '<button type="button" data-action="util-inc" data-i="' + i + '" data-k="' + key + '"' + (canInc ? '' : ' disabled') + '>＋</button>' +
                '</div>' +
              '</div>';
            }).join('') + '</div><div class="sec-hint">每人道具最多 4 个；闪光最多 2 个，其他各最多 1 个</div>';
          } else {
            utilEditor = '<div class="sec-hint">未知时按资金推测：资金充足默认购买 烟 + 火 + 2 闪（' + (side === 'T' ? '$1,100' : '$1,200') + '）</div>';
          }
          editor = '<div class="buy-body">' + infHint +
            '<div class="fld"><div class="fld-label">购买与某人相同（可选）</div><div class="chips chips-sm">' + linkChips(i, null) + '</div></div>' +
            '<div class="fld"><div class="fld-label">武器</div><div class="chips chips-sm">' +
              '<button type="button" class="chip ' + (b.weapon === 'none' ? 'on' : '') + '" data-action="set-bw" data-i="' + i + '" data-v="none">不买</button>' +
              '<button type="button" class="chip ' + (b.weapon === 'unknown' ? 'on' : '') + '" data-action="set-bw" data-i="' + i + '" data-v="unknown">未知</button>' +
              visiblePool.map(function (w) {
                return '<button type="button" class="chip ' + (b.weapon === w ? 'on' : '') + '" data-action="set-bw" data-i="' + i + '" data-v="' + w + '">' + WEAPONS[w].label + ' <em>' + fmt(WEAPONS[w].price) + '</em></button>';
              }).join('') +
            '</div>' + hideHint + '</div>' +
            '<div class="fld"><div class="fld-label">护甲</div><div class="chips chips-sm">' +
              '<button type="button" class="chip ' + (b.armor === 'none' ? 'on' : '') + '" data-action="set-ba" data-i="' + i + '" data-v="none">不买</button>' +
              '<button type="button" class="chip ' + (b.armor === 'unknown' ? 'on' : '') + '" data-action="set-ba" data-i="' + i + '" data-v="unknown">未知</button>' +
              '<button type="button" class="chip ' + (b.armor === 'half' ? 'on' : '') + '" data-action="set-ba" data-i="' + i + '" data-v="half">半甲 <em>$650</em></button>' +
              '<button type="button" class="chip ' + (b.armor === 'full' ? 'on' : '') + '" data-action="set-ba" data-i="' + i + '" data-v="full">全甲 <em>$1,000</em></button>' +
            '</div>' + (b.armor === 'unknown' ? '<div class="sec-hint">未知时按资金推测：买得起就默认全甲（半甲 $650 / 全甲 $1,000）</div>' : '') + '</div>' +
            '<div class="fld"><div class="fld-label">道具</div><div class="chips chips-sm">' +
              '<button type="button" class="chip ' + (isUtilUnknown ? 'on' : '') + '" data-action="set-bu" data-i="' + i + '" data-v="unknown">未知</button>' +
              '<button type="button" class="chip ' + (!isUtilUnknown ? 'on' : '') + '" data-action="set-bu" data-i="' + i + '" data-v="spec">指定</button>' +
            '</div>' + utilEditor + '</div>' +
          '</div>';
        }
      }
      return '<div class="buy-card ' + (open ? 'open' : '') + '">' +
        '<button type="button" class="buy-head" data-action="toggle-buy" data-i="' + i + '">' +
          '<span class="buy-title"><span class="buy-name">' + esc(getName(i)) + '</span>' + (draft.survivors[i] ? '<em class="tag-jc">存活</em>' : '') + (linked ? '<em class="tag-link">同 ' + esc(getName(srcIdx)) + '</em>' : '') + '<span class="buy-cost">' + costTxt + '</span></span>' +
          '<span class="buy-sub"><span class="buy-sum">' + buySummary(b) + '</span><span class="chev">' + (open ? '收起 ▲' : '展开 ▼') + '</span></span>' +
        '</button>' + editor +
      '</div>';
    }
    const secBuys = '<div class="sec">' +
      '<div class="sec-title"><span class="step">4</span>敌方购买<span class="sec-note">未知 = 由经济推测</span></div>' +
      '<div class="mini-actions" style="margin-top:0;margin-bottom:4px">' +
        '<button type="button" class="link-btn" data-action="bulk-buy" data-v="unknown">全员未知</button>' +
        '<button type="button" class="link-btn" data-action="bulk-buy" data-v="none">全员不买</button>' +
        '<span class="sec-hint" style="margin:0">点开玩家逐项填写或修正</span>' +
      '</div>' +
      [0, 1, 2, 3, 4].map(buyCardHTML).join('') +
    '</div>';

    /* ---- 头部与底部 ---- */
    const head = '<div class="sheet-grab"></div>' +
      '<div class="sheet-head">' +
        '<div>' +
          '<div class="sheet-title">' + (isNew ? '记录' : '修正') + ' R' + roundNo + ' 回合</div>' +
          '<div class="sheet-sub">' + halfLabel + ' · 敌方 ' + side + (isNew ? '' : ' · 保存后重算整场') + '</div>' +
        '</div>' +
        '<button type="button" class="icon-btn" data-action="close-sheet" aria-label="关闭">✕</button>' +
      '</div>';

    const remindNo = m.rounds.length + 2;
    const remindOn = store.prefs.perRound[remindNo] !== false;
    const canDelete = !isNew && draft.index === m.rounds.length - 1;
    const footLeft = isNew
      ? '<button type="button" class="pill ' + (remindOn ? 'on' : '') + '" data-action="toggle-remind" data-no="' + remindNo + '"><span class="bell-dot"></span>下回合提醒 ' + (remindOn ? '开' : '关') + '</button>'
      : (canDelete ? '<button type="button" class="btn-text danger" data-action="delete-round">删除本回合</button>' : '<span class="foot-note">个人修正后会重算整场</span>');
    const foot = '<div class="sheet-foot">' + footLeft +
      '<button type="button" class="btn btn-primary grow" data-action="save-round">保存回合</button>' +
    '</div>';

    return head +
      '<div class="sheet-body" id="sheetBody">' + secResult + secKills + secSurv + secBuys + '</div>' +
      foot;
  }

  /* ---------------- 弹窗 ---------------- */
  function showAlertModal(cands, nextNo) {
    modalCands = cands;
    modalNextNo = nextNo;
    confirmCb = null;
    const wrap = $('#modalWrap');
    const rows = cands.map(function (c) {
      const tag = c.level === 'certain'
        ? '<span class="tag tag-certain">确定可买 AWP</span>'
        : '<span class="tag tag-possible">可能可买 AWP</span>';
      return '<div class="alert-row">' +
        '<div class="alert-info">' +
          '<div class="alert-name">' + esc(getName(c.i)) + ' ' + tag + '</div>' +
          '<div class="alert-sub">下回合可用 ' + c.rangeText + (c.level === 'possible' ? ' · 概率约 ' + pctText(c.prob) : '') + '</div>' +
        '</div>' +
        '<button type="button" class="btn-mini" data-action="mute-half-player" data-i="' + c.i + '">本半场静音</button>' +
      '</div>';
    }).join('');
    wrap.innerHTML = '<div class="modal-card">' +
      '<div class="modal-badge">AWP 提醒 · R' + nextNo + ' 冻结时间</div>' +
      '<h3>敌方下回合可购买 AWP</h3>' +
      rows +
      '<div class="modal-note">同一玩家等级不变时不会重复弹窗；可在预测页按回合关闭提醒，或在设置中静音玩家 / 本场。</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost" data-action="mute-match-modal">本场不再提醒</button>' +
        '<button type="button" class="btn btn-primary grow" data-action="close-modal">知道了</button>' +
      '</div>' +
    '</div>';
    wrap.hidden = false;
  }
  function showConfirm(title, text, okLabel, onOk) {
    confirmCb = onOk;
    const wrap = $('#modalWrap');
    wrap.innerHTML = '<div class="modal-card">' +
      '<h3>' + esc(title) + '</h3>' +
      '<p class="modal-text">' + esc(text) + '</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost" data-action="confirm-cancel">取消</button>' +
        '<button type="button" class="btn btn-primary grow" data-action="confirm-ok">' + esc(okLabel || '确定') + '</button>' +
      '</div>' +
    '</div>';
    wrap.hidden = false;
  }
  function closeModal() {
    const wrap = $('#modalWrap');
    wrap.hidden = true;
    wrap.innerHTML = '';
    modalCands = [];
    confirmCb = null;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------------- 保存 / 删除回合 ---------------- */
  function draftToRound() {
    const side = draft.side;
    return {
      enemyWon: !!draft.enemyWon,
      winMethod: draft.enemyWon ? draft.winMethod : 'other',
      plant: side === 'T' ? draft.plant : 'no',
      defuse: side === 'CT' ? draft.defuse : 'no',
      bounties: draft.bounties.map(function (row) { return row.slice(); }),
      survivors: draft.survivors.map(Boolean),
      buys: draft.buys.map(function (b, i) {
        const src = draft.buys[effectiveBuyIndex(draft, i)];
        return {
          weapon: src.weapon, armor: src.armor,
          utility: src.utility === 'unknown' ? 'unknown' : { flash: src.utility.flash, smoke: src.utility.smoke, he: src.utility.he, fire: src.utility.fire }
        };
      })
    };
  }

  function saveRoundFromDraft() {
    if (!draft) return;
    const m = store.match, p = store.prefs;
    const isNew = draft.mode === 'new';
    const idx = draft.index;
    const r = draftToRound();
    if (isNew) m.rounds.push(r); else m.rounds[idx] = r;
    requestPersistence();

    reconcileAlertHalf();
    syncSim();

    if (isNew) {
      const nextNo = m.rounds.length + 1;
      const before = p.lastLevels.slice();
      const ranks = currentRanks();
      const popupCands = [];
      if (!sim.halfBreak && !sim.matchOver && p.alertsEnabled && !p.matchMuted && p.perRound[nextNo] !== false) {
        sim.players.forEach(function (pl) {
          const rank = ranks[pl.idx];
          if (rank > before[pl.idx] && !p.mutedThisHalf[pl.idx] && !p.mutedThisMatch[pl.idx]) {
            const mp = moneyPair(pl.money.mean, pl.money.min, pl.money.max);
            popupCands.push({
              i: pl.idx, level: pl.awpLevel, prob: pl.probCanBuy,
              rangeText: mp.exact ? fmt(pl.money.min) : fmt(pl.money.min) + ' – ' + fmt(pl.money.max)
            });
          }
        });
      }
      p.lastLevels = ranks;
      persist();
      syncAfterLocalChange();
      closeSheet();
      ui.tab = 'match';
      render();
      window.scrollTo(0, 0);
      if (popupCands.length) showAlertModal(popupCands, sim.nextRoundNo);
      else toast('已记录 R' + (idx + 1) + ' 回合');
    } else {
      p.lastLevels = currentRanks();
      persist();
      syncAfterLocalChange();
      closeSheet();
      ui.tab = 'match';
      render();
      toast('已更新 R' + (idx + 1) + ' 并重算整场');
    }
  }

  function deleteCurrentRoundFromDraft() {
    const m = store.match, p = store.prefs;
    if (!draft || draft.mode !== 'edit' || draft.index !== m.rounds.length - 1) return;
    m.rounds.pop();
    reconcileAlertHalf();
    syncSim();
    p.lastLevels = currentRanks();
    persist();
    syncAfterLocalChange();
    closeSheet();
    ui.tab = 'match';
    render();
    toast('已删除最后一回合');
  }

  /* ---------------- 示例对局 ---------------- */
  function buildSampleStore() {
    const u0 = function () { return { flash: 0, smoke: 0, he: 0, fire: 0 }; };
    const none = function () { return { weapon: 'none', armor: 'none', utility: u0() }; };
    const unk = function () { return { weapon: 'unknown', armor: 'unknown', utility: 'unknown' }; };
    const rounds = [
      { // R1：手枪局失利，P1/P2 买了半甲，P2 用手枪击杀 1 人；全员阵亡
        enemyWon: false, winMethod: 'other', plant: 'no', defuse: 'no',
        bounties: [[0, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        survivors: [false, false, false, false, false],
        buys: [
          { weapon: 'none', armor: 'half', utility: u0() },
          { weapon: 'none', armor: 'half', utility: u0() },
          none(), none(), none()
        ]
      },
      { // R2：再次失利、纯 eco；是否安包「不知道」→ 产生小范围波动；P3、P4 存活
        enemyWon: false, winMethod: 'other', plant: 'unknown', defuse: 'no',
        bounties: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        survivors: [false, false, true, true, false],
        buys: [none(), none(), none(), none(), none()]
      },
      { // R3：T 方安包后引爆获胜（安包者 P1）；P1 用 AK 双杀，P3 用 MAC-10 击杀 1 人；P1–P3 存活
        enemyWon: true, winMethod: 'bomb', plant: 0, defuse: 'no',
        bounties: [[0, 2, 0, 0], [0, 0, 0, 0], [0, 0, 1, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        survivors: [true, true, true, false, false],
        buys: [
          { weapon: 'ak47', armor: 'full', utility: { flash: 1, smoke: 1, he: 0, fire: 0 } },
          { weapon: 'ak47', armor: 'full', utility: { flash: 1, smoke: 1, he: 0, fire: 0 } },
          { weapon: 'mac10', armor: 'full', utility: { flash: 1, smoke: 0, he: 0, fire: 0 } },
          { weapon: 'galil', armor: 'half', utility: { flash: 0, smoke: 1, he: 0, fire: 0 } },
          { weapon: 'ak47', armor: 'full', utility: { flash: 1, smoke: 0, he: 0, fire: 0 } }
        ]
      },
      { // R4：失利；P3 用 MAC-10 击杀 1 人；P3、P5 存活；五人购买全部未知 → 由引擎按经济推测
        enemyWon: false, winMethod: 'other', plant: 'no', defuse: 'no',
        bounties: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 1, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        survivors: [false, false, true, false, true],
        buys: [unk(), unk(), unk(), unk(), unk()]
      }
    ];
    return {
      match: { id: uid(), startSide: 'T', halfLength: 12, names: defaultNames(), rounds: rounds },
      prefs: defaultPrefs()
    };
  }
  function loadSampleMatch() {
    store = buildSampleStore();
    ui.tab = 'match';
    ui.scenario = 'neutral';
    ui.policy = 'likely';
    syncSim();
    persist();
    syncAfterLocalChange();
    render();
    window.scrollTo(0, 0);
    toast('已载入示例对局');
  }

  /* ---------------- 备份与导入 ---------------- */
  function exportBackup() {
    try {
      const payload = { app: 'cs2-enemy-eco', version: 1, exportedAt: new Date().toISOString(), store: store };
      const text = JSON.stringify(payload, null, 2);
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const pad = function (n) { return (n < 10 ? '0' : '') + n; };
      a.href = url;
      a.download = 'enemy-eco-backup-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
      toast('已导出备份文件');
    } catch (err) {
      toast('导出失败：' + (err && err.message ? err.message : '未知错误'));
    }
  }

  function handleImportFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      input.value = '';
      let obj;
      try { obj = JSON.parse(String(reader.result)); } catch (e) { toast('导入失败：文件不是有效的 JSON'); return; }
      const rawStore = (obj && obj.store) ? obj.store : obj;
      if (!rawStore || !rawStore.match || !Array.isArray(rawStore.match.rounds) || typeof rawStore.match.startSide !== 'string') {
        toast('导入失败：不是本应用的备份文件');
        return;
      }
      showConfirm('导入备份', '将用备份替换当前对局与提醒设置（当前有 ' + store.match.rounds.length + ' 个回合记录，备份有 ' + rawStore.match.rounds.length + ' 个），确定吗？', '导入并覆盖', function () {
        store = normalizeStore(rawStore);
        reconcileAlertHalf();
        syncSim();
        persist();
        syncAfterLocalChange();
        ui.tab = 'match';
        render();
        window.scrollTo(0, 0);
        toast('备份已导入');
      });
    };
    reader.onerror = function () { input.value = ''; toast('导入失败：无法读取文件'); };
    reader.readAsText(file);
  }

  // 向浏览器申请持久化存储，降低数据被系统回收的概率（不支持的浏览器会忽略）
  function requestPersistence() {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    } catch (e) { /* ignore */ }
  }

  /* ---------------- 团队同步码（无需服务器：压缩 + 文本分享） ---------------- */
  function bytesToB64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function b64UrlToBytes(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  function gzipBytes(bytes) {
    if (typeof CompressionStream === 'undefined') return Promise.resolve(null);
    try {
      const cs = new CompressionStream('gzip');
      const resP = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      writer.write(bytes).then(function () { return writer.close(); }).catch(function () {});
      return resP.then(function (ab) { return new Uint8Array(ab); }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function gunzipBytes(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.resolve(null);
    try {
      const ds = new DecompressionStream('gzip');
      const resP = new Response(ds.readable).arrayBuffer();
      const writer = ds.writable.getWriter();
      writer.write(bytes).then(function () { return writer.close(); }).catch(function () {});
      return resP.then(function (ab) { return new Uint8Array(ab); }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function makeSyncCode() {
    const payload = { app: 'cs2-enemy-eco', kind: 'sync', v: 1, at: Date.now(), match: store.match };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    return gzipBytes(bytes).then(function (gz) {
      if (gz && gz.length) return 'SYNC1G.' + bytesToB64Url(gz);
      return 'SYNC1J.' + bytesToB64Url(bytes);
    });
  }
  function parseSyncCode(text) {
    const t = String(text || '').replace(/\s+/g, '');
    let p;
    if (t.indexOf('SYNC1G.') === 0) {
      p = gunzipBytes(b64UrlToBytes(t.slice(7))).then(function (bytes) {
        return bytes ? new TextDecoder().decode(bytes) : null;
      });
    } else if (t.indexOf('SYNC1J.') === 0) {
      try { p = Promise.resolve(new TextDecoder().decode(b64UrlToBytes(t.slice(7)))); }
      catch (e) { return Promise.resolve(null); }
    } else {
      return Promise.resolve(null);
    }
    return Promise.resolve(p).then(function (json) {
      if (!json) return null;
      try {
        const obj = JSON.parse(json);
        if (!obj || obj.kind !== 'sync' || !obj.match || !Array.isArray(obj.match.rounds)) return null;
        return obj;
      } catch (e) { return null; }
    }).catch(function () { return null; });
  }

  function showShareSyncModal(code) {
    const wrap = $('#modalWrap');
    confirmCb = null;
    wrap.innerHTML = '<div class="modal-card">' +
      '<div class="modal-badge sync">团队同步码</div>' +
      '<h3>把同步码发给队友</h3>' +
      '<p class="modal-text">队友打开本页后点「接收同步码」，粘贴这段文字并应用，就能看到和你一样的对局进度（对局记录、玩家名、阵营/半场设置）。每记录完新回合，再分享一次即可。</p>' +
      '<textarea class="code-area" id="syncCodeOut" readonly spellcheck="false">' + esc(code) + '</textarea>' +
      '<div class="modal-actions">' +
        (navigator.share ? '<button type="button" class="btn btn-ghost" data-action="native-share-sync">系统分享</button>' : '') +
        '<button type="button" class="btn btn-primary grow" data-action="copy-sync-code">复制同步码</button>' +
      '</div>' +
      '<div class="modal-actions" style="margin-top:8px"><button type="button" class="btn btn-ghost" style="width:100%" data-action="close-modal">关闭</button></div>' +
    '</div>';
    wrap.hidden = false;
    const ta = document.querySelector('#syncCodeOut');
    if (ta) { try { ta.focus(); ta.select(); } catch (e) {} }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () { toast('同步码已复制，发给队友吧'); }).catch(function () {});
      }
    } catch (e) { /* ignore */ }
  }

  function showReceiveSyncModal() {
    const wrap = $('#modalWrap');
    confirmCb = null;
    wrap.innerHTML = '<div class="modal-card">' +
      '<div class="modal-badge sync">团队同步</div>' +
      '<h3>接收队友的同步码</h3>' +
      '<p class="modal-text">把队友发来的同步码粘贴到下面，点「应用同步」后你的对局将替换为队友的进度（对局记录、玩家名、阵营/半场设置）；你本机的提醒开关会保留。</p>' +
      '<textarea class="code-area" id="syncInput" placeholder="在这里粘贴同步码（以 SYNC1G. 或 SYNC1J. 开头）" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>' +
      '<div class="modal-error" id="syncError"></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary grow" data-action="apply-sync-code">应用同步</button>' +
      '</div>' +
    '</div>';
    wrap.hidden = false;
    const ta = document.querySelector('#syncInput');
    if (ta) { try { ta.focus(); } catch (e) {} }
  }

  function copySyncCode() {
    const ta = document.querySelector('#syncCodeOut');
    if (!ta) return;
    try { ta.focus(); ta.select(); } catch (e) {}
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(function () { toast('已复制同步码'); }, function () { legacyCopy(ta); });
    } else {
      legacyCopy(ta);
    }
  }
  function legacyCopy(ta) {
    try {
      ta.select();
      const ok = document.execCommand('copy');
      toast(ok ? '已复制同步码' : '请长按文本框全选复制');
    } catch (e) { toast('请长按文本框全选复制'); }
  }

  function applySyncFromInput() {
    const ta = document.querySelector('#syncInput');
    const errEl = document.querySelector('#syncError');
    const setErr = function (m) { if (errEl) errEl.textContent = m || ''; };
    const code = ta ? ta.value : '';
    if (!code || !code.trim()) { setErr('请先粘贴同步码'); return; }
    setErr('正在解析同步码…');
    parseSyncCode(code).then(function (obj) {
      if (!obj) { setErr('同步码无效或不完整，请让队友重新复制完整的同步码'); return; }
      const res = applyIncomingMatch(obj.match);
      closeModal();
      ui.tab = 'match';
      render();
      window.scrollTo(0, 0);
      toast('已同步队友进度：共 ' + res.rounds + ' 个回合');
      syncAfterLocalChange(80);
    }).catch(function () { setErr('解析失败，请重试'); });
  }

  /* ---------------- 团队实时同步（公共 MQTT over WebSocket 中继） ---------------- */
  const _syncEnc = new TextEncoder();
  const _syncDec = new TextDecoder();

  function roomTopics(code) {
    return { s: SYNC_TOPIC_PREFIX + code + '/s', q: SYNC_TOPIC_PREFIX + code + '/q' };
  }
  function normalizeRoom(v) {
    return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  }
  function genRoomCode() {
    let s = '';
    try {
      const arr = new Uint8Array(8);
      crypto.getRandomValues(arr);
      for (let i = 0; i < 8; i++) s += ROOM_ALPHABET[arr[i] % ROOM_ALPHABET.length];
    } catch (e) {
      for (let i = 0; i < 8; i++) s += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    return s;
  }
  function loadRoom() {
    try { return normalizeRoom(localStorage.getItem(ROOM_KEY) || ''); } catch (e) { return ''; }
  }
  function saveRoom(code) {
    try { if (code) localStorage.setItem(ROOM_KEY, code); else localStorage.removeItem(ROOM_KEY); } catch (e) { /* ignore */ }
  }
  function loadHost() {
    try { return normalizeRoom(localStorage.getItem(HOST_KEY) || ''); } catch (e) { return ''; }
  }
  function saveHost(code) {
    try { if (code) localStorage.setItem(HOST_KEY, code); else localStorage.removeItem(HOST_KEY); } catch (e) { /* ignore */ }
  }

  function syncStatusText() {
    if (sync.status === 'connected') return '实时同步中';
    if (sync.status === 'connecting') return '连接中…';
    if (sync.status === 'reconnecting') return '重连中…';
    if (sync.status === 'error') return '连接失败，重试中…';
    return '未连接';
  }
  function syncSetStatus(st) {
    if (sync.status === st) return;
    sync.status = st;
    updateSyncBadge();
  }
  function updateSyncBadge() {
    const els = document.querySelectorAll('[data-sync-badge]');
    for (let i = 0; i < els.length; i++) {
      els[i].textContent = syncStatusText();
      els[i].className = 'sync-state ' + sync.status;
    }
  }

  function _syncCat() {
    let len = 0;
    for (let i = 0; i < arguments.length; i++) len += arguments[i].length;
    const out = new Uint8Array(len);
    let off = 0;
    for (let i = 0; i < arguments.length; i++) { out.set(arguments[i], off); off += arguments[i].length; }
    return out;
  }
  function _mqStr(s) {
    const b = _syncEnc.encode(s);
    return _syncCat(new Uint8Array([b.length >> 8, b.length & 255]), b);
  }
  function _mqRem(n) {
    const a = [];
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; a.push(d); } while (n > 0);
    return new Uint8Array(a);
  }
  function _mqPacket(headByte, parts) {
    const body = _syncCat.apply(null, parts);
    return _syncCat(new Uint8Array([headByte]), _mqRem(body.length), body);
  }
  function _mqConnect(cid) {
    return _mqPacket(0x10, [_mqStr('MQTT'), new Uint8Array([0x04, 0x02, 0x00, 0x3C]), _mqStr(cid)]);
  }
  function _mqSubscribe(id, topics) {
    const parts = [new Uint8Array([id >> 8, id & 255])];
    for (let i = 0; i < topics.length; i++) parts.push(_mqStr(topics[i]), new Uint8Array([0x00]));
    return _mqPacket(0x82, parts);
  }
  function _mqPublish(topic, payloadStr, retain) {
    return _mqPacket(retain ? 0x31 : 0x30, [_mqStr(topic), _syncEnc.encode(payloadStr)]);
  }

  function syncPublishRaw(topic, payloadStr, retain) {
    if (!sync.ws || sync.ws.readyState !== 1 || !sync.connected) return false;
    try { sync.ws.send(_mqPublish(topic, payloadStr, retain)); return true; } catch (e) { return false; }
  }

  function syncAfterLocalChange(delay) {
    if (!sync.room) return;
    syncPushSoon(delay == null ? 60 : delay);
  }
  function syncPushSoon(delay) {
    if (!sync.room) return;
    clearTimeout(sync.pushTimer);
    sync.pushTimer = setTimeout(function () { syncPushNow(); }, delay == null ? 150 : delay);
  }
  function syncPushNow() {
    if (!sync.room) return;
    sync.ready = true;
    sync.rev = { t: Math.max(Date.now(), sync.rev.t + 1), c: sync.clientId };
    const payload = JSON.stringify({ v: 1, rev: sync.rev, match: store.match });
    if (!(sync.connected && sync.subscribed && syncPublishRaw(sync.topicState, payload, true))) {
      sync.pendingPush = true;
    } else {
      sync.pendingPush = false;
    }
  }
  function syncSendRequest() {
    if (!sync.room || !(sync.connected && sync.subscribed)) return;
    syncPublishRaw(sync.topicReq, JSON.stringify({ t: 'q', c: sync.clientId, at: Date.now() }), false);
  }
  function syncIsNewer(a, b) {
    if (!a) return false;
    if ((a.t | 0) !== (b.t | 0)) return (a.t | 0) > (b.t | 0);
    return String(a.c || '') > String(b.c || '');
  }
  function syncOnStateMessage(payload) {
    let msg;
    try { msg = JSON.parse(payload); } catch (e) { return; }
    if (!msg || !msg.match || !msg.rev) return;
    const inc = { t: msg.rev.t | 0, c: String(msg.rev.c || '') };
    sync.ready = true;
    if (syncIsNewer(inc, sync.rev)) {
      sync.rev = inc;
      const res = applyIncomingMatch(msg.match);
      if (!res.same) toast('已同步队友的更新 · 共 ' + res.rounds + ' 回合');
    } else if (syncIsNewer(sync.rev, inc)) {
      if (!sync.republishTimer) {
        sync.republishTimer = setTimeout(function () {
          sync.republishTimer = null;
          if (!sync.room || !(sync.connected && sync.subscribed)) return;
          syncPublishRaw(sync.topicState, JSON.stringify({ v: 1, rev: sync.rev, match: store.match }), true);
        }, 200 + Math.floor(Math.random() * 320));
      }
    }
  }
  function syncOnRequestMessage(payload) {
    let m;
    try { m = JSON.parse(payload); } catch (e) { return; }
    if (!m || m.t !== 'q' || m.c === sync.clientId) return;
    if (!sync.ready) return;
    const capturedT = sync.rev.t, capturedC = sync.rev.c;
    setTimeout(function () {
      if (!sync.room || !(sync.connected && sync.subscribed)) return;
      if (!sync.ready) return;
      if (sync.rev.t !== capturedT || sync.rev.c !== capturedC) return;
      syncPushNow();
    }, 90 + Math.floor(Math.random() * 280));
  }
  function syncHandlePacket(type, body) {
    if (type === 2) {
      if (body.length >= 2 && body[1] === 0) {
        sync.connected = true;
        sync.retryDelay = 800;
        clearInterval(sync.pingTimer);
        sync.pingTimer = setInterval(function () {
          if (sync.ws && sync.ws.readyState === 1) { try { sync.ws.send(new Uint8Array([0xC0, 0x00])); } catch (e) {} }
        }, 25000);
        sync.packetId = (sync.packetId % 65535) + 1;
        try { sync.ws.send(_mqSubscribe(sync.packetId, [sync.topicState, sync.topicReq])); } catch (e) {}
        syncSetStatus('connected');
      } else {
        syncSetStatus('error');
      }
    } else if (type === 9) {
      sync.subscribed = true;
      syncSendRequest();
      if (sync.pushOnConnect) { sync.pushOnConnect = false; syncPushNow(); }
      else if (sync.pendingPush) syncPushNow();
    } else if (type === 3) {
      if (body.length < 2) return;
      const tlen = (body[0] << 8) | body[1];
      if (body.length < 2 + tlen) return;
      const topic = _syncDec.decode(body.subarray(2, 2 + tlen));
      const payload = _syncDec.decode(body.subarray(2 + tlen));
      if (topic === sync.topicState) syncOnStateMessage(payload);
      else if (topic === sync.topicReq) syncOnRequestMessage(payload);
    }
  }
  function syncOnData(u8) {
    sync.rxBuf = _syncCat(sync.rxBuf, u8);
    for (;;) {
      const buf = sync.rxBuf;
      if (buf.length < 2) return;
      const type = buf[0] >> 4;
      let mult = 1, rem = 0, idx = 1, done = false;
      for (let k = 0; k < 4; k++) {
        if (idx >= buf.length) return;
        const b = buf[idx++];
        rem += (b & 127) * mult;
        mult *= 128;
        if ((b & 128) === 0) { done = true; break; }
      }
      if (!done || buf.length < idx + rem) return;
      const body = buf.subarray(idx, idx + rem);
      try { syncHandlePacket(type, body); } catch (e) { /* ignore */ }
      sync.rxBuf = buf.slice(idx + rem);
    }
  }
  function scheduleSyncReconnect() {
    if (!sync.room) return;
    clearTimeout(sync.reconnectTimer);
    sync.retryDelay = Math.min(10000, Math.round((sync.retryDelay || 800) * 1.6));
    sync.reconnectTimer = setTimeout(function () { if (sync.room) syncConnect(); }, sync.retryDelay);
  }
  function syncConnect() {
    if (!sync.room) return;
    if (sync.ws) {
      try { sync.ws.onclose = null; sync.ws.onerror = null; sync.ws.onmessage = null; sync.ws.close(); } catch (e) {}
      sync.ws = null;
    }
    clearTimeout(sync.reconnectTimer);
    clearInterval(sync.pingTimer);
    sync.connected = false; sync.subscribed = false;
    sync.rxBuf = new Uint8Array(0);
    syncSetStatus(sync.status === 'reconnecting' ? 'reconnecting' : 'connecting');
    let ws;
    try {
      ws = new WebSocket(SYNC_BROKER, 'mqtt');
      ws.binaryType = 'arraybuffer';
    } catch (e) {
      syncSetStatus('reconnecting');
      scheduleSyncReconnect();
      return;
    }
    sync.ws = ws;
    const myRoom = sync.room;
    ws.onopen = function () {
      if (sync.ws !== ws) return;
      try { ws.send(_mqConnect(sync.clientId)); } catch (e) {}
    };
    ws.onmessage = function (ev) {
      if (sync.ws !== ws) return;
      try { syncOnData(new Uint8Array(ev.data)); } catch (e) {}
    };
    ws.onclose = function () {
      if (sync.ws !== ws) return;
      sync.connected = false; sync.subscribed = false;
      clearInterval(sync.pingTimer);
      if (sync.room && sync.room === myRoom) {
        syncSetStatus('reconnecting');
        scheduleSyncReconnect();
      }
    };
    ws.onerror = function () { /* onclose 随后触发 */ };
  }
  function startRoom(code, created) {
    if (sync.ws) {
      try { sync.ws.onclose = null; sync.ws.onerror = null; sync.ws.onmessage = null; sync.ws.close(); } catch (e) {}
      sync.ws = null;
    }
    clearTimeout(sync.reconnectTimer); clearInterval(sync.pingTimer);
    clearTimeout(sync.pushTimer); clearTimeout(sync.republishTimer);
    sync.republishTimer = null; sync.pendingPush = false;
    sync.room = code;
    const tp = roomTopics(code);
    sync.topicState = tp.s; sync.topicReq = tp.q;
    sync.rev = { t: 0, c: '' };
    sync.ready = false;
    // 房主：创建者或本机之前创建过该房间的（重载后自动重发状态）
    const isHost = !!created || loadHost() === code;
    if (created) saveHost(code);
    else if (loadHost() !== code) saveHost('');
    sync.pushOnConnect = isHost;
    sync.connected = false; sync.subscribed = false;
    sync.retryDelay = 800;
    sync.rxBuf = new Uint8Array(0);
    saveRoom(code);
    syncConnect();
  }
  function stopRoom() {
    clearTimeout(sync.reconnectTimer); clearInterval(sync.pingTimer);
    clearTimeout(sync.pushTimer); clearTimeout(sync.republishTimer);
    sync.republishTimer = null; sync.pendingPush = false;
    if (sync.ws) {
      try { sync.ws.onclose = null; sync.ws.onerror = null; sync.ws.onmessage = null; sync.ws.close(); } catch (e) {}
      sync.ws = null;
    }
    sync.room = ''; sync.topicState = ''; sync.topicReq = '';
    sync.rev = { t: 0, c: '' };
    sync.connected = false; sync.subscribed = false; sync.ready = false;
    sync.status = 'off';
    saveRoom('');
    saveHost('');
  }
  function initSync() {
    sync.clientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    let urlRoom = '';
    try {
      const qs = new URLSearchParams(location.search || '');
      urlRoom = normalizeRoom(qs.get('room') || '');
      if (urlRoom) {
        qs.delete('room');
        const rest = qs.toString();
        if (history.replaceState) history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + (location.hash || ''));
      }
    } catch (e) { /* ignore */ }
    const room = urlRoom.length >= 4 ? urlRoom : loadRoom();
    if (room && room.length >= 4) {
      startRoom(room, false);
      render();
    }
  }

  function copyText(text, okMsg) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg || '已复制'); }, function () { legacyCopyText(text, okMsg); });
    } else {
      legacyCopyText(text, okMsg);
    }
  }
  function legacyCopyText(text, okMsg) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      toast(ok ? (okMsg || '已复制') : '复制失败，请手动复制');
    } catch (e) { toast('复制失败，请手动复制'); }
  }

  // 用远程（实时同步 / 同步码）的对局替换本机对局；只保留本机提醒类设置
  function applyIncomingMatch(incomingMatch) {
    const before = JSON.stringify(store.match);
    const norm = normalizeStore({ match: incomingMatch, prefs: store.prefs });
    const same = JSON.stringify(norm.match) === before;
    if (same) return { same: true, rounds: store.match.rounds.length };
    store.match = norm.match;
    store.prefs.lastLevels = [0, 0, 0, 0, 0];
    store.prefs.mutedThisHalf = {};
    store.prefs.perRound = {};
    store.prefs.alertHalf = Math.floor(store.match.rounds.length / store.match.halfLength);
    reconcileAlertHalf();
    syncSim();
    persist();
    return { same: false, rounds: store.match.rounds.length };
  }

  /* ---------------- 动作分发 ---------------- */
  function onAction(action, el) {
    const m = store.match, p = store.prefs;

    switch (action) {
      /* ---- 对局页 ---- */
      case 'open-round': openSheet(null); break;
      case 'edit-round': openSheet(+el.dataset.idx); break;
      case 'go-settings': ui.tab = 'settings'; render(); window.scrollTo(0, 0); break;

      /* ---- 录入弹层 ---- */
      case 'close-sheet': closeSheet(); break;
      case 'set-won': draft.enemyWon = el.dataset.v === '1'; renderSheet(); break;
      case 'set-method':
        draft.winMethod = el.dataset.v;
        if (draft.winMethod === 'bomb') {
          if (draft.side === 'T' && draft.plant === 'no') draft.plant = 'unknown';
          if (draft.side === 'CT' && draft.defuse === 'no') draft.defuse = 'unknown';
        }
        renderSheet(); break;
      case 'set-plant': draft.plant = parseChoice(el.dataset.v); renderSheet(); break;
      case 'set-defuse': draft.defuse = parseChoice(el.dataset.v); renderSheet(); break;
      case 'bounty-inc': {
        const i = +el.dataset.i, t = +el.dataset.t;
        const row = draft.bounties[i];
        if (row && row[t] < 9) row[t]++;
        renderSheet(); break;
      }
      case 'bounty-dec': {
        const i = +el.dataset.i, t = +el.dataset.t;
        const row = draft.bounties[i];
        if (row && row[t] > 0) row[t]--;
        renderSheet(); break;
      }
      case 'toggle-survivor': { const i = +el.dataset.i; draft.survivors[i] = !draft.survivors[i]; renderSheet(); break; }
      case 'survivors-all': { const v = el.dataset.v === '1'; draft.survivors = [v, v, v, v, v]; renderSheet(); break; }
      case 'toggle-buy': { const i = +el.dataset.i; draftOpen[i] = !draftOpen[i]; renderSheet(); break; }
      case 'set-bw': { const b = draft.buys[+el.dataset.i]; delete b.linkTo; b.weapon = el.dataset.v; renderSheet(); break; }
      case 'set-ba': { const b = draft.buys[+el.dataset.i]; delete b.linkTo; b.armor = el.dataset.v; renderSheet(); break; }
      case 'set-bu': {
        const i = +el.dataset.i, b = draft.buys[i];
        delete b.linkTo;
        if (el.dataset.v === 'unknown') b.utility = 'unknown';
        else if (b.utility === 'unknown') b.utility = emptyUtility();
        renderSheet(); break;
      }
      case 'set-link': {
        const i = +el.dataset.i, j = +el.dataset.v;
        if (j === i || draft.buys[j].linkTo != null) break;
        // 原本指向 i 的玩家改为指向 j，保持链深为 1
        for (let k = 0; k < 5; k++) {
          if (k !== i && draft.buys[k].linkTo === i) draft.buys[k].linkTo = j;
        }
        draft.buys[i].linkTo = j;
        renderSheet(); break;
      }
      case 'unlink-buy': {
        const i = +el.dataset.i;
        const raw = draft.buys[i];
        const src = draft.buys[effectiveBuyIndex(draft, i)];
        raw.weapon = src.weapon;
        raw.armor = src.armor;
        raw.utility = src.utility === 'unknown' ? 'unknown' : Object.assign(emptyUtility(), src.utility);
        delete raw.linkTo;
        renderSheet(); break;
      }
      case 'util-inc': case 'util-dec': {
        const i = +el.dataset.i, key = el.dataset.k;
        const b = draft.buys[i];
        if (!b.utility || b.utility === 'unknown') break;
        const u = b.utility;
        const total = u.flash + u.smoke + u.he + u.fire;
        const max = RULES.UTIL[key].max;
        if (action === 'util-inc') {
          if (total < RULES.UTIL_TOTAL_MAX && u[key] < max) u[key]++;
        } else if (u[key] > 0) u[key]--;
        renderSheet(); break;
      }
      case 'bulk-buy': {
        const v = el.dataset.v;
        draft.buys = draft.buys.map(function () {
          return v === 'none'
            ? { weapon: 'none', armor: 'none', utility: emptyUtility() }
            : { weapon: 'unknown', armor: 'unknown', utility: 'unknown' };
        });
        renderSheet(); break;
      }
      case 'toggle-remind': {
        const no = +el.dataset.no;
        if (p.perRound[no] === false) delete p.perRound[no]; else p.perRound[no] = false;
        persist(); renderSheet(); break;
      }
      case 'save-round': saveRoundFromDraft(); break;
      case 'delete-round': deleteCurrentRoundFromDraft(); break;

      /* ---- 弹窗 ---- */
      case 'close-modal': closeModal(); break;
      case 'mute-half-player': {
        const i = +el.dataset.i;
        p.mutedThisHalf[i] = true;
        persist();
        modalCands = modalCands.filter(function (c) { return c.i !== i; });
        if (modalCands.length) showAlertModal(modalCands, modalNextNo); else closeModal();
        break;
      }
      case 'mute-match-modal': p.matchMuted = true; persist(); closeModal(); render(); break;
      case 'confirm-ok': { const cb = confirmCb; confirmCb = null; closeModal(); if (cb) cb(); break; }
      case 'confirm-cancel': confirmCb = null; closeModal(); break;

      /* ---- 设置 ---- */
      case 'set-side': {
        const v = el.dataset.v;
        if (m.startSide === v) break;
        const apply = function () { m.startSide = v; reconcileAlertHalf(); syncSim(); persist(); syncAfterLocalChange(); render(); toast('已切换敌方开局阵营并重算'); };
        if (m.rounds.length) showConfirm('修改敌方开局阵营', '已有 ' + m.rounds.length + ' 个回合记录：修改后将按新阵营重新结算全部回合（武器池与奖励都会变化），确定吗？', '确定修改', apply);
        else apply();
        break;
      }
      case 'set-halflen': {
        const v = +el.dataset.v;
        if (m.halfLength === v) break;
        const apply = function () { m.halfLength = v; reconcileAlertHalf(); syncSim(); persist(); syncAfterLocalChange(); render(); toast('已修改半场回合数并重算'); };
        if (m.rounds.length) showConfirm('修改半场回合数', '已有 ' + m.rounds.length + ' 个回合记录：修改后将按新的半场划分重新结算全部回合，确定吗？', '确定修改', apply);
        else apply();
        break;
      }
      case 'new-match': {
        const doIt = function () {
          store.match = { id: uid(), startSide: m.startSide, halfLength: m.halfLength, names: m.names.slice(), rounds: [] };
          store.prefs = defaultPrefs();
          ui.tab = 'match';
          syncSim(); persist(); syncAfterLocalChange(); render(); window.scrollTo(0, 0);
          toast('已新建对局');
        };
        if (m.rounds.length) showConfirm('新建对局', '将清空当前对局的 ' + m.rounds.length + ' 个回合记录与提醒状态，确定吗？', '新建', doIt);
        else doIt();
        break;
      }
      case 'load-sample': {
        const doIt = function () { loadSampleMatch(); };
        if (m.rounds.length) showConfirm('载入示例对局', '将替换当前对局记录，并载入一份包含 4 个回合的示例数据，确定吗？', '载入', doIt);
        else doIt();
        break;
      }
      case 'toggle-alerts': p.alertsEnabled = !p.alertsEnabled; persist(); render(); break;
      case 'toggle-match-mute': p.matchMuted = !p.matchMuted; persist(); render(); break;
      case 'unmute-half': delete p.mutedThisHalf[+el.dataset.i]; persist(); render(); break;
      case 'unmute-match': delete p.mutedThisMatch[+el.dataset.i]; persist(); render(); break;
      case 'export-backup': exportBackup(); break;
      case 'import-backup': {
        const inp = document.querySelector('#importFile');
        if (inp) { inp.value = ''; inp.click(); }
        break;
      }
      case 'share-sync': {
        makeSyncCode().then(function (code) { showShareSyncModal(code); }).catch(function () { toast('生成同步码失败'); });
        break;
      }
      case 'receive-sync': showReceiveSyncModal(); break;
      case 'copy-sync-code': copySyncCode(); break;
      case 'native-share-sync': {
        const ta = document.querySelector('#syncCodeOut');
        if (ta && navigator.share) {
          navigator.share({ title: '敌方经济 · 团队同步码', text: ta.value }).catch(function () {});
        }
        break;
      }
      case 'apply-sync-code': applySyncFromInput(); break;
      case 'create-room': {
        const code = genRoomCode();
        startRoom(code, true);
        render();
        toast('已创建房间：' + code);
        break;
      }
      case 'join-room': {
        const inp = document.querySelector('#roomInput');
        const code = normalizeRoom(inp ? inp.value : '');
        if (code.length < 4) { toast('请输入 4–12 位房间码（字母 / 数字）'); break; }
        startRoom(code, false);
        render();
        toast('正在加入房间 ' + code);
        break;
      }
      case 'leave-room': {
        stopRoom();
        render();
        toast('已离开房间（本机数据保留）');
        break;
      }
      case 'copy-room': copyText(sync.room, '房间码已复制'); break;
      case 'copy-room-link': {
        if (location.protocol === 'file:') {
          copyText(sync.room, '当前为本地文件打开：已复制房间码，让队友打开网页后输入即可');
          break;
        }
        copyText(location.origin + location.pathname + '?room=' + encodeURIComponent(sync.room), '邀请链接已复制，发给队友即可');
        break;
      }

      /* ---- 预测页 ---- */
      case 'set-scenario': ui.scenario = el.dataset.v; render(); break;
      case 'set-policy': ui.policy = el.dataset.v; render(); break;
      case 'toggle-round-alert': {
        const no = +el.dataset.no;
        if (p.perRound[no] === false) delete p.perRound[no]; else p.perRound[no] = false;
        persist(); render(); break;
      }
    }
  }

  /* ---------------- 事件 ---------------- */
  function onClick(e) {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn && tabBtn.classList.contains('tab')) {
      const t = tabBtn.dataset.tab;
      if (ui.tab !== t) { ui.tab = t; render(); window.scrollTo(0, 0); }
      return;
    }
    if (e.target && e.target.id === 'modalWrap') {
      if (confirmCb) { confirmCb = null; closeModal(); } else closeModal();
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    onAction(el.dataset.action, el);
  }

  function onChange(e) {
    const el = e.target.closest('[data-change]');
    if (!el) return;
    const kind = el.dataset.change;
    if (kind === 'import-file') { handleImportFile(el); return; }
  }

  function onInput(e) {
    const el = e.target.closest('[data-input]');
    if (!el) return;
    if (el.dataset.input === 'player-name') {
      store.match.names[+el.dataset.i] = el.value.slice(0, 10);
      persist();
      syncSim();
      syncAfterLocalChange(400);
    }
  }

  /* ---------------- 离线（Service Worker） ---------------- */
  function initOffline() {
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.register('sw.js').then(function () {
        return navigator.serviceWorker.ready;
      }).then(function () {
        swReady = true;
        const badge = document.querySelector('[data-offline-badge]');
        if (badge) { badge.className = 'offline-badge on'; badge.textContent = '已缓存 ✓'; }
        try {
          if (!localStorage.getItem(OFFLINE_TOAST_KEY)) {
            localStorage.setItem(OFFLINE_TOAST_KEY, '1');
            toast('离线缓存完成，断网也能使用');
          }
        } catch (e) { /* ignore */ }
      }).catch(function () { /* 非安全上下文或注册失败：忽略 */ });
    } catch (e) { /* file:// 等环境：忽略 */ }
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    reconcileAlertHalf();
    syncSim();
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    // 同一浏览器多个标签页之间自动同步（storage 事件）
    window.addEventListener('storage', function (ev) {
      if (!ev) return;
      if (ev.key === ROOM_KEY) {
        const r = normalizeRoom(ev.newValue || '');
        if (r !== sync.room) {
          if (!r) stopRoom(); else startRoom(r, false);
          render();
        }
        return;
      }
      if (ev.key !== STORAGE_KEY || !ev.newValue) return;
      try {
        store = normalizeStore(JSON.parse(ev.newValue));
        reconcileAlertHalf();
        syncSim();
        render();
      } catch (e) { /* ignore */ }
    });
    render();
    initOffline();
    initSync();
  }

  init();
})();
