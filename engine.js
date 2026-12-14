/* ============================================================
 * 敌方经济 · 规则与推算引擎（纯逻辑，无 DOM）
 * 规则按本项目确认的自定义规则实现。
 * 同时支持浏览器（window.Engine）与 Node（module.exports）。
 * ============================================================ */
(function (root, factory) {
  const Engine = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------------- 规则常量 ---------------- */
  const RULES = Object.freeze({
    START_MONEY: 800,
    CAP: 16000,
    LOSS_BASE: 1400,
    LOSS_STEP: 500,
    LOSS_MAX_SLOTS: 4,
    INITIAL_SLOTS: 1,
    WIN_ELIM: 3250,
    WIN_BOMB: 3500,
    PLANTER_BONUS: 300,
    POST_PLANT_LOSS: 600,
    DEFUSER_BONUS: 300,
    AWP_PRICE: 4750,
    ARMOR_HALF: 650,
    ARMOR_FULL: 1000,
    UTIL_TOTAL_MAX: 4,
    UTIL: {
      flash: { label: '闪光弹', price: 200, max: 2 },
      smoke: { label: '烟雾弹', price: 300, max: 1 },
      he: { label: '手雷', price: 300, max: 1 },
      fire: { label: '燃烧弹', price: { T: 400, CT: 500 }, max: 1 }
    }
  });

  const WEAPONS = {
    tec9: { id: 'tec9', label: 'Tec-9', side: 'T', price: 500, kill: 300 },
    mac10: { id: 'mac10', label: 'MAC-10', side: 'T', price: 1050, kill: 600 },
    galil: { id: 'galil', label: 'Galil', side: 'T', price: 1800, kill: 300 },
    ak47: { id: 'ak47', label: 'AK-47', side: 'T', price: 2700, kill: 300 },
    fn57: { id: 'fn57', label: 'Five-SeveN', side: 'CT', price: 500, kill: 300 },
    mp9: { id: 'mp9', label: 'MP9', side: 'CT', price: 1250, kill: 600 },
    famas: { id: 'famas', label: 'FAMAS', side: 'CT', price: 1950, kill: 300 },
    m4: { id: 'm4', label: 'M4A1/M4A4', side: 'CT', price: 2900, kill: 300 },
    awp: { id: 'awp', label: 'AWP', side: 'BOTH', price: 4750, kill: 100 }
  };

  const POOL = {
    T: ['tec9', 'mac10', 'galil', 'ak47', 'awp'],
    CT: ['fn57', 'mp9', 'famas', 'm4', 'awp']
  };

  // 默认购买模板的升级顺序（不含 AWP）
  const RIFLE_UPGRADE = {
    T: ['ak47', 'galil', 'mac10', 'tec9'],
    CT: ['m4', 'famas', 'mp9', 'fn57']
  };

  const KILL_ONLY = {
    pistol: { label: '默认手枪', kill: 300 },
    knife: { label: '刀', kill: 1500 }
  };

  // 击杀赏金四档（按顺序）：$100 / $300 / $600 / $1,500
  const KILL_TIERS = [100, 300, 600, 1500];

  // 将回合的击杀信息统一成 5×4 的赏金次数矩阵 [玩家][档位下标]
  // 兼容旧数据：没有 bounties 时由 kills（击杀者 + 武器 + 数量）换算
  function normalizeBounties(r) {
    const out = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    if (r && Array.isArray(r.bounties) && r.bounties.length === 5) {
      for (let i = 0; i < 5; i++) {
        const b = r.bounties[i];
        if (!Array.isArray(b)) continue;
        for (let t = 0; t < 4; t++) out[i][t] = Math.max(0, Math.min(9, b[t] | 0));
      }
      return out;
    }
    if (r && Array.isArray(r.kills)) {
      for (let k = 0; k < r.kills.length; k++) {
        const kk = r.kills[k];
        if (!kk || typeof kk.killer !== 'number' || kk.killer < 0 || kk.killer >= 5) continue;
        const idx = KILL_TIERS.indexOf(killRewardOf(kk.weapon));
        if (idx < 0) continue;
        const n = Math.max(0, (kk.count == null ? 1 : kk.count) | 0);
        out[kk.killer][idx] = Math.min(9, out[kk.killer][idx] + n);
      }
    }
    return out;
  }

  function killRewardsFromBounties(bounties) {
    const rw = [0, 0, 0, 0, 0];
    for (let i = 0; i < 5; i++) {
      const b = bounties[i] || [0, 0, 0, 0];
      rw[i] = (b[0] || 0) * KILL_TIERS[0] + (b[1] || 0) * KILL_TIERS[1] +
        (b[2] || 0) * KILL_TIERS[2] + (b[3] || 0) * KILL_TIERS[3];
    }
    return rw;
  }

  // 由击杀赏金推断武器：$100 → AWP；$600 → 本方冲锋枪（T: MAC-10 / CT: MP9）；
  // $300 对应默认手枪 / 步枪 / Tec-9 / Five-SeveN，无法确定具体枪；$1500 → 刀。
  function inferWeaponsFromBounties(bounties, side) {
    const smg = side === 'T' ? 'mac10' : 'mp9';
    const out = [];
    for (let i = 0; i < 5; i++) {
      const b = bounties[i] || [0, 0, 0, 0];
      const set = {};
      if ((b[0] || 0) > 0) set.awp = true;
      if ((b[2] || 0) > 0) set[smg] = true;
      const keys = Object.keys(set);
      out.push(keys.length === 1 ? keys[0] : null);
    }
    return out;
  }

  /* ---------------- 小工具 ---------------- */
  function otherSide(s) { return s === 'T' ? 'CT' : 'T'; }

  // roundIdx0: 0 开始的回合下标
  function sideOfRound(setup, roundIdx0) {
    const half = Math.floor(roundIdx0 / setup.halfLength);
    return half % 2 === 0 ? setup.startSide : otherSide(setup.startSide);
  }

  function lossBonusForSlots(slots) {
    return RULES.LOSS_BASE + RULES.LOSS_STEP * slots;
  }

  // 某回合开始前（该回合尚未结算）的连败格子数
  function lossSlotsBefore(setup, rounds, index) {
    let slots = RULES.INITIAL_SLOTS;
    const hl = setup.halfLength;
    for (let i = 0; i < index && i < rounds.length; i++) {
      if (i > 0 && i % hl === 0) slots = RULES.INITIAL_SLOTS;
      slots = rounds[i].enemyWon
        ? Math.max(0, slots - 2)
        : Math.min(RULES.LOSS_MAX_SLOTS, slots + 1);
    }
    if (index > 0 && index % hl === 0) slots = RULES.INITIAL_SLOTS;
    return slots;
  }

  function utilityCost(side, u) {
    if (!u) return 0;
    return (u.flash || 0) * RULES.UTIL.flash.price +
      (u.smoke || 0) * RULES.UTIL.smoke.price +
      (u.he || 0) * RULES.UTIL.he.price +
      (u.fire || 0) * RULES.UTIL.fire.price[side];
  }

  // 已知购买的确定性花费；有未知项返回 null
  function buyCost(side, buy) {
    if (!buy) return null;
    if (!buy.weapon || buy.weapon === 'unknown') return null;
    if (!buy.armor || buy.armor === 'unknown') return null;
    if (!buy.utility || buy.utility === 'unknown') return null;
    let c = 0;
    if (buy.weapon !== 'none') {
      const w = WEAPONS[buy.weapon];
      if (!w) return null;
      c += w.price;
    }
    if (buy.armor === 'half') c += RULES.ARMOR_HALF;
    else if (buy.armor === 'full') c += RULES.ARMOR_FULL;
    else if (buy.armor !== 'none') return null;
    c += utilityCost(side, buy.utility);
    return c;
  }

  function killRewardOf(weaponId) {
    if (KILL_ONLY[weaponId]) return KILL_ONLY[weaponId].kill;
    if (WEAPONS[weaponId]) return WEAPONS[weaponId].kill;
    return 0;
  }

  function killWeaponOptions(side) {
    const list = [
      { id: 'pistol', label: KILL_ONLY.pistol.label, kill: KILL_ONLY.pistol.kill },
      { id: 'knife', label: KILL_ONLY.knife.label, kill: KILL_ONLY.knife.kill }
    ];
    POOL[side].forEach(function (id) {
      list.push({ id: id, label: WEAPONS[id].label, kill: WEAPONS[id].kill });
    });
    return list;
  }

  /* ---------------- 随机数与哈希 ---------------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /* ---------------- 未知购买的抽样 ---------------- */
  // 行为类别：full 全起 / force 半起强起 / save 存钱
  function pickClass(rng, money) {
    let pFull, pForce;
    if (money >= 4500) { pFull = 0.72; pForce = 0.13; }
    else if (money >= 2500) { pFull = 0.50; pForce = 0.30; }
    else if (money >= 1200) { pFull = 0.32; pForce = 0.38; }
    else { pFull = 0.12; pForce = 0.23; }
    const r = rng();
    if (r < pFull) return 'full';
    if (r < pFull + pForce) return 'force';
    return 'save';
  }

  function pickBestGun(side, budget, includeAwp) {
    if (includeAwp && budget >= WEAPONS.awp.price) return 'awp';
    const list = RIFLE_UPGRADE[side];
    for (let i = 0; i < list.length; i++) {
      if (WEAPONS[list[i]].price <= budget) return list[i];
    }
    return null;
  }

  // 根据行为类别补全未知项（也可只补全部分未知项；已知项直接采用）
  function buildUnknownCombo(side, money, carried, cls, opts) {
    opts = opts || {};
    const buy = opts.buy || {};
    const inferred = opts.inferred || null;
    let budget = money;
    let spent = 0;
    let weapon = carried.weapon || null;
    let armor = carried.armor || 'none';

    /* --- 武器 --- */
    let w = (buy.weapon === undefined) ? 'unknown' : buy.weapon;
    if (w === 'unknown') {
      if (inferred && WEAPONS[inferred]) {
        if (carried.weapon === inferred) w = 'none';
        else if (WEAPONS[inferred].price <= budget) w = inferred;
        else w = 'none';
      } else if (opts.upgradeAwp && carried.weapon !== 'awp' && budget >= WEAPONS.awp.price) {
        w = 'awp';
      } else if (carried.weapon) {
        w = 'none';
      } else if (cls === 'save') {
        w = 'none';
      } else {
        const g = pickBestGun(side, budget, !!opts.includeAwp);
        w = g || 'none';
      }
    }
    if (w !== 'none') {
      const price = WEAPONS[w].price;
      budget -= price; spent += price; weapon = w;
    }

    /* --- 护甲 --- */
    let a = (buy.armor === undefined) ? 'unknown' : buy.armor;
    if (a === 'unknown') {
      if (carried.armor === 'full') a = 'none';
      else if (cls === 'full') {
        if (budget >= RULES.ARMOR_FULL) a = 'full';
        else if (carried.armor === 'none' && budget >= RULES.ARMOR_HALF) a = 'half';
        else a = 'none';
      } else if (cls === 'force') {
        a = (carried.armor === 'none' && budget >= RULES.ARMOR_HALF) ? 'half' : 'none';
      } else {
        a = 'none';
      }
    }
    if (a === 'half') { budget -= RULES.ARMOR_HALF; spent += RULES.ARMOR_HALF; armor = 'half'; }
    else if (a === 'full') { budget -= RULES.ARMOR_FULL; spent += RULES.ARMOR_FULL; armor = 'full'; }

    /* --- 道具 --- */
    let u;
    if (buy.utility && buy.utility !== 'unknown') {
      u = {
        flash: buy.utility.flash || 0,
        smoke: buy.utility.smoke || 0,
        he: buy.utility.he || 0,
        fire: buy.utility.fire || 0
      };
    } else {
      u = { flash: 0, smoke: 0, he: 0, fire: 0 };
      if (cls === 'force') {
        if (budget >= RULES.UTIL.flash.price) { u.flash = 1; budget -= RULES.UTIL.flash.price; }
      } else if (cls === 'full') {
        // 默认全起道具：烟 + 火 + 两个闪（资金不足时按此顺序尽量购买，不再自动买雷）
        const order = ['smoke', 'fire', 'flash', 'flash'];
        for (let k = 0; k < order.length; k++) {
          const key = order[k];
          const total = u.flash + u.smoke + u.he + u.fire;
          if (total >= RULES.UTIL_TOTAL_MAX) break;
          if (u[key] >= RULES.UTIL[key].max) continue;
          const price = key === 'fire' ? RULES.UTIL.fire.price[side] : RULES.UTIL[key].price;
          if (budget >= price) { u[key]++; budget -= price; }
        }
      }
    }
    spent += utilityCost(side, u);

    return { equippedWeapon: weapon, equippedArmor: armor, utility: u, spent: spent };
  }

  function resolveBuy(rng, side, money, carried, buy, inferred) {
    buy = buy || {};
    const anyUnknown = buy.weapon === undefined || buy.weapon === 'unknown' ||
      buy.armor === undefined || buy.armor === 'unknown' ||
      buy.utility === undefined || buy.utility === 'unknown';
    const cls = anyUnknown ? pickClass(rng, money) : 'save';
    return buildUnknownCombo(side, money, carried, cls, { buy: buy, inferred: inferred || null });
  }

  /* ---------------- 回合结果与奖励 ---------------- */
  function inferWeapons(kills, side) {
    const sets = [new Set(), new Set(), new Set(), new Set(), new Set()];
    const pool = POOL[side];
    (kills || []).forEach(function (k) {
      if (!k || k.killer == null) return;
      if (pool.indexOf(k.weapon) >= 0) sets[k.killer].add(k.weapon);
    });
    return sets.map(function (s) { return s.size === 1 ? Array.from(s)[0] : null; });
  }

  function killRewardsFromInput(kills) {
    const rw = [0, 0, 0, 0, 0];
    (kills || []).forEach(function (k) {
      if (!k || k.killer == null) return;
      const count = Math.max(0, k.count == null ? 1 : k.count);
      rw[k.killer] += killRewardOf(k.weapon) * count;
    });
    return rw;
  }

  // 解析已记录回合的结果类字段（对「不知道」进行一致性抽样）
  function resolveActualOutcome(rng, r, side) {
    const won = !!r.enemyWon;
    let planted = false, planter = -1, defused = false, defuser = -1, winMethod = null;

    if (side === 'T') {
      const pv = r.plant;
      if (pv === 'no') {
        planted = false;
      } else if (typeof pv === 'number' && pv >= 0 && pv < 5) {
        planted = true; planter = pv;
      } else {
        // unknown：未安包 / 安包 各 50%
        if (won && r.winMethod === 'bomb') {
          planted = true; planter = (rng() * 5) | 0;
        } else {
          planted = rng() < 0.5;
          if (planted) planter = (rng() * 5) | 0;
        }
      }
      if (won) {
        if (r.winMethod === 'bomb') winMethod = 'bomb';
        else if (r.winMethod === 'other') winMethod = 'other';
        else winMethod = planted ? (rng() < 0.4 ? 'bomb' : 'other') : 'other';
      }
    } else {
      // CT 敌方：只会出现拆包
      if (won) {
        const dv = r.defuse;
        if (r.winMethod === 'bomb' && (dv === 'unknown' || dv == null || typeof dv !== 'number')) {
          // 已知以拆包/爆燃方式获胜时，CT 必然是拆包
          if (typeof dv === 'number' && dv >= 0 && dv < 5) { defused = true; defuser = dv; }
          else { defused = true; defuser = (rng() * 5) | 0; }
          winMethod = 'bomb';
        } else if (typeof dv === 'number' && dv >= 0 && dv < 5) {
          defused = true; defuser = dv; winMethod = 'bomb';
        } else if (dv === 'no') {
          defused = false; winMethod = (r.winMethod === 'bomb') ? 'bomb' : 'other';
        } else if (r.winMethod === 'bomb') {
          defused = true; defuser = (rng() * 5) | 0; winMethod = 'bomb';
        } else if (r.winMethod === 'other') {
          defused = false; winMethod = 'other';
        } else {
          defused = rng() < 0.4;
          if (defused) defuser = (rng() * 5) | 0;
          winMethod = defused ? 'bomb' : 'other';
        }
      }
    }
    return { won: won, winMethod: winMethod, planted: planted, planter: planter, defused: defused, defuser: defuser };
  }

  // 未来回合的典型结果先验（无输入）
  function sampleFutureOutcome(rng, side, won) {
    let planted = false, planter = -1, defused = false, defuser = -1, winMethod = null;
    if (side === 'T') {
      if (won) {
        planted = rng() < 0.7;
        if (planted) { planter = (rng() * 5) | 0; winMethod = rng() < 0.4 ? 'bomb' : 'other'; }
        else winMethod = 'other';
      } else {
        planted = rng() < 0.45;
        if (planted) planter = (rng() * 5) | 0;
      }
    } else {
      if (won) {
        defused = rng() < 0.38;
        if (defused) { defuser = (rng() * 5) | 0; winMethod = 'bomb'; }
        else winMethod = 'other';
      }
    }
    return { won: won, winMethod: winMethod, planted: planted, planter: planter, defused: defused, defuser: defuser };
  }

  function computeRewards(outcome, side, lossSlots, killRewards) {
    const rw = [0, 0, 0, 0, 0];
    if (outcome.won) {
      const base = outcome.winMethod === 'bomb' ? RULES.WIN_BOMB : RULES.WIN_ELIM;
      for (let i = 0; i < 5; i++) rw[i] += base;
    } else {
      const lb = lossBonusForSlots(lossSlots);
      for (let i = 0; i < 5; i++) rw[i] += lb;
    }
    if (side === 'T' && outcome.planted) {
      if (!outcome.won) for (let i = 0; i < 5; i++) rw[i] += RULES.POST_PLANT_LOSS;
      if (outcome.planter >= 0) rw[outcome.planter] += RULES.PLANTER_BONUS;
    }
    if (side === 'CT' && outcome.defused && outcome.defuser >= 0) {
      rw[outcome.defuser] += RULES.DEFUSER_BONUS;
    }
    if (killRewards) for (let i = 0; i < 5; i++) rw[i] += killRewards[i];
    return rw;
  }

  function sampleFutureKills(rng, won) {
    const rw = [0, 0, 0, 0, 0];
    const count = won ? 2 + Math.floor(rng() * 4) : 1 + Math.floor(rng() * 3);
    for (let k = 0; k < count; k++) rw[(rng() * 5) | 0] += 300;
    return rw;
  }

  /* ---------------- 模拟当前回合序列 ---------------- */
  function runSamples(setup, rounds, N, seed) {
    const rng = mulberry32(seed);
    const halfLen = setup.halfLength;
    const nRounds = rounds.length;
    const roundIncomeSum = new Float64Array(nRounds);
    const roundIncomeMin = new Float64Array(nRounds);
    const roundIncomeMax = new Float64Array(nRounds);
    for (let i = 0; i < nRounds; i++) { roundIncomeMin[i] = Infinity; roundIncomeMax[i] = -Infinity; }

    const states = new Array(N);
    let slotsFinal = RULES.INITIAL_SLOTS;

    // 预先计算每回合的击杀赏金矩阵、击杀收入与武器推断（与采样无关）
    const preBounties = rounds.map(function (r) { return normalizeBounties(r); });
    const preInferred = preBounties.map(function (b, ri) { return inferWeaponsFromBounties(b, sideOfRound(setup, ri)); });
    const preKillRewards = preBounties.map(killRewardsFromBounties);

    for (let s = 0; s < N; s++) {
      let money = [800, 800, 800, 800, 800];
      let weapon = [null, null, null, null, null];
      let armor = ['none', 'none', 'none', 'none', 'none'];
      let slots = RULES.INITIAL_SLOTS;

      for (let ri = 0; ri < nRounds; ri++) {
        if (ri > 0 && ri % halfLen === 0) {
          // 半场换边：资金、连败、装备全部重置
          money = [800, 800, 800, 800, 800];
          weapon = [null, null, null, null, null];
          armor = ['none', 'none', 'none', 'none', 'none'];
          slots = RULES.INITIAL_SLOTS;
        }
        const side = sideOfRound(setup, ri);
        const input = rounds[ri] || {};
        const outcome = resolveActualOutcome(rng, input, side);
        const inferred = preInferred[ri];
        const nextWeapon = new Array(5), nextArmor = new Array(5);

        for (let i = 0; i < 5; i++) {
          const buy = (input.buys && input.buys[i]) ? input.buys[i] : { weapon: 'unknown', armor: 'unknown', utility: 'unknown' };
          const rb = resolveBuy(rng, side, money[i], { weapon: weapon[i], armor: armor[i] }, buy, inferred[i]);
          money[i] -= rb.spent;
          nextWeapon[i] = rb.equippedWeapon;
          nextArmor[i] = rb.equippedArmor;
        }

        const rewards = computeRewards(outcome, side, slots, preKillRewards[ri]);
        let teamIncome = 0;
        for (let i = 0; i < 5; i++) {
          teamIncome += rewards[i];
          money[i] = Math.min(RULES.CAP, money[i] + rewards[i]);
        }
        roundIncomeSum[ri] += teamIncome;
        if (teamIncome < roundIncomeMin[ri]) roundIncomeMin[ri] = teamIncome;
        if (teamIncome > roundIncomeMax[ri]) roundIncomeMax[ri] = teamIncome;

        slots = outcome.won
          ? Math.max(0, slots - 2)
          : Math.min(RULES.LOSS_MAX_SLOTS, slots + 1);

        const surv = input.survivors || [];
        for (let i = 0; i < 5; i++) {
          if (surv[i]) { weapon[i] = nextWeapon[i]; armor[i] = nextArmor[i]; }
          else { weapon[i] = null; armor[i] = 'none'; }
        }
      }
      slotsFinal = slots;
      states[s] = { money: money, weapon: weapon, armor: armor, slots: slots };
    }

    const roundStats = [];
    for (let ri = 0; ri < nRounds; ri++) {
      roundStats.push({
        income: {
          mean: roundIncomeSum[ri] / N,
          min: roundIncomeMin[ri],
          max: roundIncomeMax[ri]
        }
      });
    }
    return { states: states, roundStats: roundStats, slotsFinal: slotsFinal };
  }

  function seedForCurrent(setup, rounds) {
    return (hashStr(JSON.stringify({
      s: setup.startSide, hl: setup.halfLength, r: rounds
    })) ^ 0x51ed270b) >>> 0;
  }

  /* ---------------- 当前状态总览 ---------------- */
  function simulate(setup, rounds, opts) {
    opts = opts || {};
    const N = opts.samples || 400;
    const halfLen = setup.halfLength;
    const nRounds = rounds.length;
    const seed = (opts.seed != null) ? opts.seed : seedForCurrent(setup, rounds);
    const run = runSamples(setup, rounds, N, seed);
    const states = run.states;

    const sum = new Float64Array(5);
    const min = new Float64Array(5).fill(Infinity);
    const max = new Float64Array(5).fill(-Infinity);
    const geAwp = new Int32Array(5);
    const heldCnt = new Int32Array(5);
    const weaponTally = [{}, {}, {}, {}, {}];
    const armorTally = [{}, {}, {}, {}, {}];
    let teamSum = 0, teamMin = Infinity, teamMax = -Infinity;

    for (let s = 0; s < N; s++) {
      const st = states[s];
      let ts = 0;
      for (let i = 0; i < 5; i++) {
        const m = st.money[i];
        ts += m;
        sum[i] += m;
        if (m < min[i]) min[i] = m;
        if (m > max[i]) max[i] = m;
        if (m >= RULES.AWP_PRICE) geAwp[i]++;
        const w = st.weapon[i] || 'none';
        weaponTally[i][w] = (weaponTally[i][w] || 0) + 1;
        if (w === 'awp') heldCnt[i]++;
        const a = st.armor[i];
        armorTally[i][a] = (armorTally[i][a] || 0) + 1;
      }
      teamSum += ts;
      if (ts < teamMin) teamMin = ts;
      if (ts > teamMax) teamMax = ts;
    }

    const halfBreak = nRounds > 0 && nRounds % halfLen === 0;
    const matchOver = nRounds >= 2 * halfLen;
    const halfIndexNext = Math.min(Math.floor(nRounds / halfLen), 1);
    const resetNext = halfBreak || nRounds === 0;
    const nextSide = sideOfRound(setup, Math.min(nRounds, 2 * halfLen - 1));
    const nextSlots = (nRounds === 0 || halfBreak) ? RULES.INITIAL_SLOTS : run.slotsFinal;

    const names = setup.names || ['P1', 'P2', 'P3', 'P4', 'P5'];
    const players = [];
    for (let i = 0; i < 5; i++) {
      const p = {
        idx: i,
        name: names[i],
        money: { mean: sum[i] / N, min: min[i], max: max[i] },
        probCanBuy: geAwp[i] / N,
        probHeldAwp: heldCnt[i] / N,
        weaponDist: weaponTally[i],
        armorDist: armorTally[i],
        awpLevel: 'none'
      };
      if (!resetNext && !matchOver) {
        if (p.probHeldAwp > 0.5) p.awpLevel = 'held';
        else if (p.money.min >= RULES.AWP_PRICE) p.awpLevel = 'certain';
        else if (p.money.max >= RULES.AWP_PRICE) p.awpLevel = 'possible';
      }
      players.push(p);
    }

    return {
      sampleCount: N,
      players: players,
      team: { mean: teamSum / N, min: teamMin, max: teamMax },
      nextRoundNo: nRounds + 1,
      nextSide: nextSide,
      nextSlots: nextSlots,
      nextLossBonus: lossBonusForSlots(nextSlots),
      halfLen: halfLen,
      halfBreak: halfBreak,
      matchOver: matchOver,
      halfIndexNext: halfIndexNext,
      roundsRecorded: nRounds,
      roundStats: run.roundStats
    };
  }

  /* ---------------- 未来预测（本半场） ---------------- */
  function resolvePolicyBuy(side, money, carried, policy) {
    if (policy === 'none') {
      return {
        equippedWeapon: carried.weapon || null,
        equippedArmor: carried.armor || 'none',
        utility: { flash: 0, smoke: 0, he: 0, fire: 0 },
        spent: 0
      };
    }
    if (policy === 'max') {
      return buildUnknownCombo(side, money, carried, 'full', { includeAwp: true, upgradeAwp: true });
    }
    // 'likely'
    const cls = money >= 2000 ? 'full' : (money >= 600 ? 'force' : 'save');
    return buildUnknownCombo(side, money, carried, cls, {});
  }

  function predict(setup, rounds, opts) {
    opts = opts || {};
    const scenario = opts.scenario || 'neutral';
    const policy = opts.policy || 'likely';
    const N = opts.samples || 300;
    const halfLen = setup.halfLength;
    const n = rounds.length;
    const matchOver = n >= 2 * halfLen;
    const halfBreak = n > 0 && n % halfLen === 0;

    let future = [];
    if (!matchOver && !halfBreak) {
      const halfEnd = (Math.floor(n / halfLen) + 1) * halfLen;
      for (let no = n + 1; no <= halfEnd; no++) future.push(no);
    }
    if (!future.length) {
      return { future: [], players: [], scenario: scenario, policy: policy, sampleCount: 0 };
    }

    const seed = seedForCurrent(setup, rounds);
    const run = runSamples(setup, rounds, N, seed);
    const states = run.states;
    const rng = mulberry32((seed ^ hashStr(scenario + '|' + policy)) >>> 0);
    const F = future.length;
    const afford = [];
    for (let fi = 0; fi < F; fi++) afford.push(new Int32Array(5));

    for (let s = 0; s < N; s++) {
      const st0 = states[s];
      const money = st0.money.slice();
      const weapon = st0.weapon.slice();
      const armor = st0.armor.slice();
      let slots = st0.slots;

      for (let fi = 0; fi < F; fi++) {
        const roundNo = future[fi];
        const side = sideOfRound(setup, roundNo - 1);

        // 回合开始时（冻结时间）是否买得起 AWP
        for (let i = 0; i < 5; i++) {
          if (money[i] >= RULES.AWP_PRICE) afford[fi][i]++;
        }

        const won = scenario === 'win' ? true : (scenario === 'lose' ? false : (rng() < 0.5));

        // 按消费假设扣费
        for (let i = 0; i < 5; i++) {
          const rb = resolvePolicyBuy(side, money[i], { weapon: weapon[i], armor: armor[i] }, policy);
          money[i] -= rb.spent;
          weapon[i] = rb.equippedWeapon;
          armor[i] = rb.equippedArmor;
        }

        const oc = sampleFutureOutcome(rng, side, won);
        const killRw = sampleFutureKills(rng, won);
        const rewards = computeRewards(oc, side, slots, killRw);
        for (let i = 0; i < 5; i++) {
          money[i] = Math.min(RULES.CAP, money[i] + rewards[i]);
        }
        slots = won ? Math.max(0, slots - 2) : Math.min(RULES.LOSS_MAX_SLOTS, slots + 1);

        // 未来存活抽样（影响装备保留与下回合消费）
        const pAlive = won ? 0.72 : 0.32;
        for (let i = 0; i < 5; i++) {
          if (rng() >= pAlive) { weapon[i] = null; armor[i] = 'none'; }
        }
      }
    }

    const names = setup.names || ['P1', 'P2', 'P3', 'P4', 'P5'];
    const players = [];
    for (let i = 0; i < 5; i++) {
      players.push({
        idx: i,
        name: names[i],
        probs: future.map(function (no, fi) { return afford[fi][i] / N; })
      });
    }
    return { future: future, players: players, scenario: scenario, policy: policy, sampleCount: N };
  }

  return {
    RULES: RULES,
    WEAPONS: WEAPONS,
    POOL: POOL,
    KILL_ONLY: KILL_ONLY,
    KILL_TIERS: KILL_TIERS,
    sideOfRound: sideOfRound,
    lossBonusForSlots: lossBonusForSlots,
    lossSlotsBefore: lossSlotsBefore,
    utilityCost: utilityCost,
    buyCost: buyCost,
    killRewardOf: killRewardOf,
    killWeaponOptions: killWeaponOptions,
    normalizeBounties: normalizeBounties,
    killRewardsFromBounties: killRewardsFromBounties,
    simulate: simulate,
    predict: predict,
    // 供单元测试使用的内部函数
    _test: { buildUnknownCombo: buildUnknownCombo, resolvePolicyBuy: resolvePolicyBuy }
  };
});
