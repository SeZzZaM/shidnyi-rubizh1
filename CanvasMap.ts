import { Division, Province } from '../core/types';
import { GameState } from '../engine/GameEngine';

export interface SectorNode {
  id: string;
  x: number;
  y: number;
}

export class CanvasMap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private nodes: Record<string, SectorNode>;
  private onSelect: (provId: string) => void;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private isDragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  constructor(
    canvas: HTMLCanvasElement,
    nodes: Record<string, SectorNode>,
    onSelect: (provId: string) => void
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('2D canvas context is unavailable');
    }
    this.ctx = context;
    this.nodes = nodes;
    this.onSelect = onSelect;
    this.bindInput();
  }

  private bindInput(): void {
    this.canvas.addEventListener('pointerdown', (ev) => {
      this.isDragging = true;
      this.dragMoved = false;
      this.lastPointerX = ev.clientX;
      this.lastPointerY = ev.clientY;
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.isDragging) return;
      const dx = ev.clientX - this.lastPointerX;
      const dy = ev.clientY - this.lastPointerY;
      if (Math.hypot(dx, dy) > 4) {
        this.dragMoved = true;
      }
      this.offsetX += dx;
      this.offsetY += dy;
      this.lastPointerX = ev.clientX;
      this.lastPointerY = ev.clientY;
    });

    this.canvas.addEventListener('pointerup', (ev) => {
      const wasDrag = this.dragMoved;
      this.isDragging = false;
      if (wasDrag) return;

      const rect = this.canvas.getBoundingClientRect();
      const sx = (ev.clientX - rect.left - this.offsetX) / this.scale;
      const sy = (ev.clientY - rect.top - this.offsetY) / this.scale;

      let closestId: string | undefined;
      let bestDist = 36;
      for (const node of Object.values(this.nodes)) {
        const dist = Math.hypot(node.x - sx, node.y - sy);
        if (dist < bestDist) {
          bestDist = dist;
          closestId = node.id;
        }
      }
      if (closestId) {
        this.onSelect(closestId);
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.1 : 0.9;
        this.scale = Math.max(0.4, Math.min(2.5, this.scale * factor));
      },
      { passive: false }
    );
  }

  public render(state: GameState, selectedId?: string): void {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // 1. Зв'язки між провінціями
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    for (const prov of Object.values(state.provinces)) {
      const a = this.nodes[prov.id];
      if (!a) continue;
      for (const nid of prov.neighbors) {
        if (prov.id > nid) continue;
        const b = this.nodes[nid];
        if (!b) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // 2. Сектори
    const showLabels = this.scale >= 0.7;
    for (const prov of Object.values(state.provinces)) {
      const node = this.nodes[prov.id];
      if (!node) continue;
      this.drawProvince(prov, node, prov.id === selectedId, showLabels);
    }

    // 3. Активні бої та стрілки руху
    for (const combat of Object.values(state.combats ?? {})) {
      const from = this.nodes[combat.attackerProvinceId];
      const to = this.nodes[combat.defenderProvinceId];
      if (!from || !to) continue;

      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();

      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2;
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(mx, my, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${combat.progress}%`, mx, my + 3);
    }

    // 4. Фішки дивізій (стеки)
    const stacks: Record<string, Division[]> = {};
    for (const d of state.divisions) {
      if (!stacks[d.provinceId]) stacks[d.provinceId] = [];
      stacks[d.provinceId].push(d);
    }

    for (const [provId, divs] of Object.entries(stacks)) {
      const node = this.nodes[provId];
      if (!node || divs.length === 0) continue;
      this.drawDivisionStack(divs, node);
    }

    ctx.restore();
  }

  private drawProvince(
    prov: Province,
    node: SectorNode,
    isSelected: boolean,
    showLabel: boolean
  ): void {
    const { ctx } = this;
    ctx.fillStyle = prov.owner === 'UA' ? '#1d4ed8' : '#b91c1c';
    ctx.beginPath();
    ctx.arc(node.x, node.y, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = isSelected ? 3.5 : 1.5;
    ctx.strokeStyle = isSelected ? '#facc15' : '#e2e8f0';
    ctx.stroke();

    if (showLabel) {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(prov.name, node.x, node.y + 34);
    }
  }

  private drawDivisionStack(divs: Division[], node: SectorNode): void {
    const { ctx } = this;
    const lead = divs[0];
    const x = node.x - 16;
    const y = node.y - 38;

    ctx.fillStyle = lead.faction === 'UA' ? '#0f172a' : '#450a0a';
    ctx.fillRect(x, y, 32, 18);
    ctx.strokeStyle = lead.supplied ? '#22c55e' : '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, 32, 18);

    // Смужка HP (зелена) та Організації (помаранчева)
    const hpRatio = Math.max(0, Math.min(1, lead.hp / lead.maxHp));
    const orgRatio = Math.max(0, Math.min(1, lead.org / lead.maxOrg));
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(x + 2, y + 13, 28 * hpRatio, 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x + 2, y + 15, 28 * orgRatio, 2);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${divs.length}`, node.x, y + 11);
  }
}
