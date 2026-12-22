import {
  ActiveCombat,
  AIDifficulty,
  ArmyOrderMode,
  ClockState,
  Division,
  Faction,
  Province,
  TacticalEventType,
  TerrainType,
  WeatherType,
} from '../core/types';

export interface GameState {
  clock: ClockState;
  provinces: Record<string, Province>;
  playerFaction: Faction;
  aiDifficulty: AIDifficulty;
  armyOrders: Record<string, ArmyOrderMode>;
  divisions: Division[];
  combats?: Record<string, ActiveCombat>;
}

const SPEED_MS_PER_HOUR: Record<ClockState['speed'], number> = {
  0: Infinity,
  1: 1200,
  2: 650,
  3: 320,
  4: 150,
  5: 60,
};

const TERRAIN_MOD: Record<TerrainType, { atk: number; def: number; spd: number }> = {
  steppe: { atk: 1.0, def: 1.0, spd: 1.0 },
  forest: { atk: 0.85, def: 1.25, spd: 0.75 },
  urban: { atk: 0.7, def: 1.45, spd: 0.65 },
  river: { atk: 0.75, def: 1.3, spd: 0.7 },
  marsh: { atk: 0.65, def: 1.2, spd: 0.55 },
  hills: { atk: 0.8, def: 1.3, spd: 0.7 },
};

const WEATHER_MOD: Record<WeatherType, { atk: number; spd: number }> = {
  clear: { atk: 1.0, spd: 1.0 },
  rain: { atk: 0.9, spd: 0.85 },
  fog: { atk: 0.85, spd: 0.9 },
  mud: { atk: 0.75, spd: 0.6 },
  frost: { atk: 0.9, spd: 0.8 },
};

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export class GameEngine {
  public state: GameState;
  private accumulatorMs = 0;

  constructor(initialState: GameState) {
    this.state = {
      ...initialState,
      combats: initialState.combats ?? {},
    };
  }

  public setSpeed(speed: ClockState['speed']): void {
    this.state.clock.speed = speed;
  }

  public setArmyOrder(armyId: string, mode: ArmyOrderMode): void {
    this.state.armyOrders[armyId] = mode;
  }

  public orderMove(divId: string, targetProvinceId: string, appendQueue = false): void {
    const div = this.state.divisions.find((d) => d.id === divId);
    if (!div) return;
    div.supportAttackTarget = undefined;

    if (appendQueue) {
      if (div.queue[div.queue.length - 1] !== targetProvinceId) {
        div.queue.push(targetProvinceId);
      }
    } else {
      div.queue = [targetProvinceId];
      div.moveProgress = 0;
    }
  }

  public orderSupportAttack(divId: string, targetProvinceId: string): void {
    const div = this.state.divisions.find((d) => d.id === divId);
    if (!div) return;
    const current = this.state.provinces[div.provinceId];
    if (!current || !current.neighbors.includes(targetProvinceId)) return;
    div.supportAttackTarget = targetProvinceId;
  }

  public update(dtMs: number): void {
    const stepMs = SPEED_MS_PER_HOUR[this.state.clock.speed];
    if (!Number.isFinite(stepMs) || dtMs <= 0) return;

    this.accumulatorMs += Math.min(dtMs, 1000);
    while (this.accumulatorMs >= stepMs) {
      this.accumulatorMs -= stepMs;
      this.tickHour();
    }
  }

  private tickHour(): void {
    this.advanceClock();
    this.updateSupplyAndEncirclement();
    this.processMovement();
    this.resolveCombats();
    this.runAutoFronts();
    this.runAdaptiveAI();
  }

  private advanceClock(): void {
    const c = this.state.clock;
    c.hour += 1;
    if (c.hour >= 24) {
      c.hour = 0;
      c.day += 1;
      const maxDays = DAYS_IN_MONTH[(c.month - 1) % 12];
      if (c.day > maxDays) {
        c.day = 1;
        c.month += 1;
        if (c.month > 12) {
          c.month = 1;
          c.year += 1;
        }
      }
    }
    c.isNight = c.hour >= 21 || c.hour < 5;
  }

  private updateSupplyAndEncirclement(): void {
    const provCounts: Record<string, number> = {};
    for (const d of this.state.divisions) {
      provCounts[d.provinceId] = (provCounts[d.provinceId] ?? 0) + 1;
    }

    const survivors: Division[] = [];
    for (const d of this.state.divisions) {
      const prov = this.state.provinces[d.provinceId];
      if (!prov) continue;

      const hasFriendlyNeighbor = prov.neighbors.some(
        (nid) => this.state.provinces[nid]?.owner === d.faction
      );
      d.encircled = !hasFriendlyNeighbor && !prov.isCapital && !prov.isHub;

      const overCapacity = (provCounts[d.provinceId] ?? 1) > prov.supplyCapacity;
      d.supplied = !d.encircled && !overCapacity;

      if (d.encircled) {
        d.encircledHours = (d.encircledHours ?? 0) + 1;
        d.org = Math.max(0, d.org - 0.8);
        d.hp = Math.max(0, d.hp - 0.25);
        // Таймер капітуляції в котлі (72 години без виходу)
        if (d.encircledHours >= 72 && d.org <= 5) {
          continue;
        }
      } else {
        d.encircledHours = 0;
        const inCombat = this.isDivisionInCombat(d.id);
        if (!inCombat && d.supplied) {
          d.org = Math.min(d.maxOrg, d.org + 1.4);
          d.hp = Math.min(d.maxHp, d.hp + 0.2);
          d.entrenchment = Math.min(1, d.entrenchment + 0.02);
        } else if (!d.supplied) {
          d.hp = Math.max(1, d.hp - 0.15);
        }
      }

      if (d.hp > 0) {
        survivors.push(d);
      }
    }
    this.state.divisions = survivors;
  }

  private processMovement(): void {
    for (const d of this.state.divisions) {
      if (d.queue.length === 0) continue;
      const nextId = d.queue[0];
      const current = this.state.provinces[d.provinceId];
      const target = this.state.provinces[nextId];

      if (!current || !target || !current.neighbors.includes(nextId)) {
        d.queue.shift();
        d.moveProgress = 0;
        continue;
      }

      // Якщо провінція ворожа — зав'язуємо бій замість миттєвого проходу
      if (target.owner !== d.faction) {
        const defenders = this.state.divisions.filter(
          (e) => e.provinceId === nextId && e.faction !== d.faction
        );
        if (defenders.length > 0) {
          this.ensureCombat(current, target);
          continue;
        }
      }

      const spd = TERRAIN_MOD[target.terrain].spd * WEATHER_MOD[target.weather].spd;
      const supplyFactor = d.supplied ? 1 : 0.6;
      d.moveProgress = (d.moveProgress ?? 0) + 12 * spd * supplyFactor;

      // Пересування скидає окопування (штраф на хаотичні переміщення)
      d.entrenchment = Math.max(0, d.entrenchment - 0.15);

      if (d.moveProgress >= 100) {
        d.provinceId = nextId;
        d.queue.shift();
        d.moveProgress = 0;
        if (target.owner !== d.faction) {
          target.owner = d.faction;
        }
      }
    }
  }

  private ensureCombat(from: Province, to: Province): void {
    const combats = this.state.combats ?? {};
    const key = `${from.id}->${to.id}`;
    if (!combats[key]) {
      combats[key] = {
        id: key,
        attackerProvinceId: from.id,
        defenderProvinceId: to.id,
        attackerIds: [],
        defenderIds: [],
        reserveAttackerIds: [],
        reserveDefenderIds: [],
        progress: 50,
      };
    }
    this.state.combats = combats;
  }

  private resolveCombats(): void {
    const combats = this.state.combats ?? {};
    const activeKeys = Object.keys(combats);

    for (const key of activeKeys) {
      const combat = combats[key];
      const defProv = this.state.provinces[combat.defenderProvinceId];
      const atkProv = this.state.provinces[combat.attackerProvinceId];
      if (!defProv || !atkProv || defProv.owner === atkProv.owner) {
        delete combats[key];
        continue;
      }

      const allAttackers = this.state.divisions.filter(
        (d) =>
          d.faction === atkProv.owner &&
          ((d.provinceId === atkProv.id && d.queue[0] === defProv.id) ||
            d.supportAttackTarget === defProv.id)
      );
      const allDefenders = this.state.divisions.filter(
        (d) => d.faction === defProv.owner && d.provinceId === defProv.id
      );

      if (allAttackers.length === 0) {
        delete combats[key];
        continue;
      }

      if (allDefenders.length === 0) {
        defProv.owner = atkProv.owner;
        for (const a of allAttackers) {
          if (a.queue[0] === defProv.id) {
            a.provinceId = defProv.id;
            a.queue.shift();
            a.moveProgress = 0;
          }
          a.supportAttackTarget = undefined;
        }
        delete combats[key];
        continue;
      }

      // Застосовуємо бойову ширину провінції та механіку резервів
      const { frontline: atkFront, reserves: atkRes } = this.fitCombatWidth(
        allAttackers,
        defProv.combatWidth
      );
      const { frontline: defFront, reserves: defRes } = this.fitCombatWidth(
        allDefenders,
        defProv.combatWidth
      );

      combat.attackerIds = atkFront.map((d) => d.id);
      combat.reserveAttackerIds = atkRes.map((d) => d.id);
      combat.defenderIds = defFront.map((d) => d.id);
      combat.reserveDefenderIds = defRes.map((d) => d.id);

      // Тактична подія бою
      if (Math.random() < 0.15) {
        const events: TacticalEventType[] = [
          'breakthrough',
          'counterattack',
          'artillery_prep',
          'ambush',
          'counter_battery',
        ];
        combat.activeEvent = events[Math.floor(Math.random() * events.length)];
      }

      const nightMod = this.state.clock.isNight ? 0.8 : 1.0;
      const tMod = TERRAIN_MOD[defProv.terrain];
      const wMod = WEATHER_MOD[defProv.weather];
      const fortPenalty = Math.max(0.4, 1 - defProv.fortLevel * 0.12);

      let totalAtkPower = 0;
      for (const a of atkFront) {
        const sup = a.supplied ? 1 : 0.45;
        totalAtkPower +=
          (a.softAttack + a.hardAttack * 0.5) *
          tMod.atk *
          wMod.atk *
          nightMod *
          fortPenalty *
          sup;
      }

      let totalDefPower = 0;
      for (const d of defFront) {
        const sup = d.supplied ? 1 : 0.5;
        const entrenchBonus = 1 + d.entrenchment * 0.35;
        totalDefPower += d.defense * tMod.def * entrenchBonus * sup;
      }

      const ratio = totalAtkPower / Math.max(1, totalAtkPower + totalDefPower);
      combat.progress = Math.max(5, Math.min(95, Math.round(ratio * 100)));

      // Роздільні втрати: спочатку організація, паралельно частина в HP
      for (const d of defFront) {
        d.org = Math.max(0, d.org - (totalAtkPower / Math.max(1, defFront.length)) * 0.12);
        d.hp = Math.max(0, d.hp - (totalAtkPower / Math.max(1, defFront.length)) * 0.03);
      }
      for (const a of atkFront) {
        a.org = Math.max(0, a.org - (totalDefPower / Math.max(1, atkFront.length)) * 0.1);
        a.hp = Math.max(0, a.hp - (totalDefPower / Math.max(1, atkFront.length)) * 0.025);
      }

      // Відступ при падінні організації до 0 або знищення в оточенні
      this.handleBrokenDivisions(defFront, defProv.owner);
      this.handleBrokenDivisions(atkFront, atkProv.owner);
    }
  }

  private fitCombatWidth(
    units: Division[],
    maxWidth: number
  ): { frontline: Division[]; reserves: Division[] } {
    const frontline: Division[] = [];
    const reserves: Division[] = [];
    let used = 0;

    for (const u of units) {
      if (u.org <= 0 || u.hp <= 0) continue;
      if (used + u.width <= maxWidth || frontline.length === 0) {
        frontline.push(u);
        used += u.width;
      } else {
        reserves.push(u);
      }
    }
    return { frontline, reserves };
  }

  private handleBrokenDivisions(units: Division[], faction: Faction): void {
    const toRemove = new Set<string>();
    for (const u of units) {
      if (u.hp <= 0) {
        toRemove.add(u.id);
        continue;
      }
      if (u.org <= 0) {
        const prov = this.state.provinces[u.provinceId];
        const safeNeighbor = prov?.neighbors.find(
          (nid) => this.state.provinces[nid]?.owner === faction
        );
        if (safeNeighbor && !u.encircled) {
          u.provinceId = safeNeighbor;
          u.queue = [];
          u.supportAttackTarget = undefined;
          u.moveProgress = 0;
          u.entrenchment = 0;
          u.org = 10;
        } else {
          // У котлі при програші бою дивізія знищується
          toRemove.add(u.id);
        }
      }
    }

    if (toRemove.size > 0) {
      this.state.divisions = this.state.divisions.filter((d) => !toRemove.has(d.id));
    }
  }

  private runAutoFronts(): void {
    for (const d of this.state.divisions) {
      if (d.queue.length > 0 || d.org < 35) continue;
      const order = this.state.armyOrders[d.armyId] ?? 'defense';
      const prov = this.state.provinces[d.provinceId];
      if (!prov) continue;

      const enemyNeighbors = prov.neighbors
        .map((id) => this.state.provinces[id])
        .filter((p): p is Province => Boolean(p && p.owner !== d.faction));

      // Автоперегрупування: якщо ми в тилу, а поруч є порожня прифронтова клітинка — закриваємо діру
      if (enemyNeighbors.length === 0) {
        const emptyFront = prov.neighbors.find((nid) => {
          const np = this.state.provinces[nid];
          if (!np || np.owner !== d.faction) return false;
          const touchesEnemy = np.neighbors.some(
            (x) => this.state.provinces[x]?.owner !== d.faction
          );
          const hasUnits = this.state.divisions.some(
            (u) => u.provinceId === nid && u.faction === d.faction
          );
          return touchesEnemy && !hasUnits;
        });
        if (emptyFront) {
          this.orderMove(d.id, emptyFront);
        }
        continue;
      }

      if (order === 'defense') continue;

      const minOrgRatio = order === 'cautious' ? 0.75 : order === 'normal' ? 0.55 : 0.35;
      if (d.org / d.maxOrg < minOrgRatio) continue;

      // Ланцюгова атака найслабшої сусідньої клітинки
      let weakest: Province | undefined;
      let lowestPower = Infinity;

      for (const target of enemyNeighbors) {
        const defenders = this.state.divisions.filter(
          (e) => e.provinceId === target.id && e.faction !== d.faction
        );
        const power = defenders.reduce((acc, e) => acc + e.defense * (e.org / e.maxOrg), 0);
        if (power < lowestPower) {
          lowestPower = power;
          weakest = target;
        }
      }

      if (weakest) {
        const atkPower = d.softAttack + d.hardAttack * 0.5;
        const threshold = order === 'aggressive' ? 1.5 : order === 'normal' ? 1.0 : 0.75;
        if (lowestPower === 0 || atkPower * threshold >= lowestPower) {
          this.orderMove(d.id, weakest.id);
        }
      }
    }
  }

  private runAdaptiveAI(): void {
    if (this.state.clock.hour % 6 !== 0) return;

    const aiFaction = this.state.playerFaction === 'UA' ? 'RU' : 'UA';
    const aggression =
      this.state.aiDifficulty === 'hardcore'
        ? 0.9
        : this.state.aiDifficulty === 'hard'
          ? 0.75
          : this.state.aiDifficulty === 'normal'
            ? 0.55
            : 0.35;

    for (const d of this.state.divisions) {
      if (d.faction !== aiFaction || d.queue.length > 0) continue;
      const prov = this.state.provinces[d.provinceId];
      if (!prov) continue;

      // Пріоритет оборони ключових вузлів
      if ((prov.isCapital || prov.isBridge || prov.isHub) && d.org < 80) {
        continue;
      }

      const enemyTargets = prov.neighbors
        .map((id) => this.state.provinces[id])
        .filter((p): p is Province => Boolean(p && p.owner !== aiFaction));

      if (enemyTargets.length > 0 && d.org / d.maxOrg > 1 - aggression * 0.5) {
        // Обираємо найслабшу ціль для адаптивного прориву
        let bestTarget = enemyTargets[0];
        let minDef = Infinity;
        for (const t of enemyTargets) {
          const defs = this.state.divisions.filter((e) => e.provinceId === t.id);
          const defScore = defs.reduce((acc, e) => acc + e.defense, 0);
          if (defScore < minDef) {
            minDef = defScore;
            bestTarget = t;
          }
        }

        if (minDef === 0 || d.softAttack > minDef * (1.2 - aggression * 0.4)) {
          this.orderMove(d.id, bestTarget.id);
        }
      }
    }
  }

  private isDivisionInCombat(divId: string): boolean {
    const combats = this.state.combats ?? {};
    for (const c of Object.values(combats)) {
      if (c.attackerIds.includes(divId) || c.defenderIds.includes(divId)) {
        return true;
      }
    }
    return false;
  }
}
