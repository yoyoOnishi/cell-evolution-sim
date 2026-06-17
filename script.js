'use strict';

/* =====================================================
 * 細胞進化シミュレーター — メインスクリプト
 * 高校生物基礎「生物の共通性と多様性」
 *
 * 構成:
 *  1. 設定定数 (CFG / COLORS)
 *  2. ゲーム状態 (state)
 *  3. Canvas 初期化・リサイズ
 *  4. 膜形状ノイズ生成
 *  5. パーティクルクラス
 *  6. 細胞描画関数群
 *  7. Stage 6 比較描画
 *  8. メイン描画ルーティング
 *  9. ステージ定義 (0〜6)
 * 10. UIヘルパー
 * 11. 共生イベントアニメーション
 * 12. タッチ・クリックイベント
 * 13. ゲームループ
 * 14. 初期化
 * ===================================================== */


/* ===================================================
 * 1. 設定定数
 * =================================================== */
const CFG = {
  maxCytoParticles: 55,   // 細胞質ブラウン運動粒子数
  maxAtpParticles:  22,   // ATP粒子の最大数
  membranePoints:   36,   // 膜の多角形頂点数 (多いほど滑らか)
  pulseMag:         5.5,  // 膜の脈動振幅 (px)
  pulseFreq:        0.65, // 脈動周波数 (Hz相当)
  energyMax:        100,
  energyStart:      65,
  energyGainTap:    6,    // キャンバスタップ時の回復量
  energyDrainStage2: 0.28, // Stage2 エネルギー消耗/秒
  energyDrainStage3Crisis: 1.4, // Stage3 酸素危機時の消耗/秒
  energyDrainStage3safe: 0.18, // Stage3 安全時の消耗/秒
  energyDrainLate:  0.14, // Stage4〜 の消耗/秒
};

/* 顕微鏡標本・生物資料集CGをイメージしたカラーパレット */
const CLR = {
  bg:            '#050a14',
  membraneOut:   'rgba(85, 148, 200, 0.90)',
  membraneIn:    'rgba(58, 108, 162, 0.55)',
  cytoFill0:     'rgba(155, 190, 220, 0.11)',
  cytoFill1:     'rgba(75,  110, 145, 0.04)',
  nucleus0:      'rgba(58,  80, 188, 0.55)',
  nucleus1:      'rgba(35,  52, 148, 0.82)',
  nucleusStroke: 'rgba(108, 138, 225, 0.88)',
  nucleusInner:  'rgba(72,  95, 195, 0.60)',
  nucleolus:     'rgba(115, 62, 168, 1.00)',
  mito0:         'rgba(215, 98,  52, 0.78)',
  mito1:         'rgba(155, 48,  22, 0.88)',
  mitoStroke:    'rgba(235, 118, 72, 0.92)',
  cristae:       'rgba(255, 155, 105, 0.55)',
  chloro0:       'rgba(42,  148, 58,  0.78)',
  chloro1:       'rgba(18,  88,  32,  0.92)',
  chloroStroke:  'rgba(58,  188, 82,  0.88)',
  thylakoid:     'rgba(68,  218, 98,  0.68)',
  cellWall:      'rgba(188, 155, 72,  0.62)',
  cellWallFiber: 'rgba(215, 182, 98,  0.22)',
  vacuole0:      'rgba(98,  148, 208, 0.20)',
  vacuole1:      'rgba(72,  115, 178, 0.30)',
  vacuoleStroke: 'rgba(118, 168, 228, 0.48)',
  flagella:      'rgba(118, 172, 215, 0.78)',
  ribosome:      'rgba(212, 188, 95,  0.72)',
  dnaStrand:     'rgba(102, 162, 228, 0.88)',
  atpInner:      'rgba(255, 220, 55,  {a})',
  atpOuter:      'rgba(255, 162, 18,  0)',
  cytoParticle:  'rgba(172, 198, 225, 0.32)',
  oxygenDot:     'rgba(108, 205, 255, 0.52)',
  symbiosisMito: 'rgba(200, 88,  42,  0.88)',
  symbiosisChl:  'rgba(38,  162, 62,  0.88)',
  mergeGlowM:    'rgba(225, 105, 58,  {a})',
  mergeGlowC:    'rgba(58,  205, 88,  {a})',
};

/* rgba文字列のアルファ値を置換するヘルパー */
function clrA(template, alpha) {
  return template.replace('{a}', alpha.toFixed(2));
}


/* ===================================================
 * 2. ゲーム状態
 * =================================================== */
const state = {
  stage:    0,
  substage: 0,
  energy:   CFG.energyStart,
  time:     0,       // 経過時間 (秒)
  frameTime: 0,      // 前フレームのtimestamp

  /* 獲得済みの細胞構造 */
  hasDNA:          false,
  hasMembrane:     false,
  hasCellWall:     false,
  hasFlagella:     false,
  hasMitochondria: false,
  hasNucleus:      false,
  hasChloroplast:  false,
  hasVacuole:      false,

  /* Stage5 分岐先 */
  cellType: null,  // 'animal' | 'plant'

  /* 酸素危機・共生イベント */
  oxygenCrisis:      false,
  oxygenIntensity:   0,    // 0→1 で徐々に増加
  symbiosisActive:   false,
  symbiosisProgress: 0,    // 0→1 共生アニメーション進行度
  symbiosisType:     null, // 'mito' | 'chloro'

  /* 膜の静的ノイズデータ */
  membraneNoise: [],

  /* パーティクル配列 */
  cytoParticles: [],
  atpParticles:  [],

  /* 獲得した知識リスト */
  knowledgeGained: [],
};

/* Canvas の論理サイズ・中心・細胞半径 (resize時に更新) */
let canvas, ctx, dpr;
let W, H, cx, cy, cellR;


/* ===================================================
 * 3. Canvas 初期化・リサイズ
 * =================================================== */
function initCanvas() {
  canvas = document.getElementById('cell-canvas');
  ctx    = canvas.getContext('2d');
  resizeCanvas();

  window.addEventListener('resize',            resizeCanvas);
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 150));
}

function resizeCanvas() {
  /* devicePixelRatio を最大2xに制限してiPadの過負荷を防ぐ */
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  const container = document.getElementById('canvas-container');
  W = container.clientWidth;
  H = container.clientHeight;

  canvas.width  = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width  = W + 'px';
  canvas.style.height = H + 'px';

  /* 毎フレームの ctx.scale を避けるため、初回スケールを適用 */
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  cx    = W / 2;
  cy    = H / 2;
  cellR = Math.min(W, H) * 0.31;

  /* 膜のノイズを再生成 */
  generateMembraneNoise();
}


/* ===================================================
 * 4. 膜形状ノイズ生成
 *    固定の微小ランダム偏差で有機的な形を作る
 * =================================================== */
function generateMembraneNoise() {
  state.membraneNoise = [];
  for (let i = 0; i < CFG.membranePoints; i++) {
    /* ±0〜9% の偏差 */
    state.membraneNoise.push((Math.random() - 0.5) * 0.09);
  }
}


/* ===================================================
 * 5. パーティクルクラス
 * =================================================== */
class Particle {
  constructor(type) {
    this.type = type;
    this.init();
  }

  init() {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.random() * (cellR - 22) * 0.80;

    this.x  = cx + Math.cos(angle) * r;
    this.y  = cy + Math.sin(angle) * r;
    this.vx = (Math.random() - 0.5) * 0.45;
    this.vy = (Math.random() - 0.5) * 0.45;

    if (this.type === 'atp') {
      /* ATP粒子: ミトコンドリア・葉緑体付近から発生して拡散 */
      const srcAngle = Math.random() * Math.PI * 2;
      const srcR = cellR * (0.35 + Math.random() * 0.25);
      this.x  = cx + Math.cos(srcAngle) * srcR;
      this.y  = cy + Math.sin(srcAngle) * srcR;
      this.vx = (Math.random() - 0.5) * 0.7;
      this.vy = (Math.random() - 0.5) * 0.7;
      this.life  = Math.random(); // 位相をばらつかせる
      this.decay = 0.0025 + Math.random() * 0.003;
      this.size  = 2.2 + Math.random() * 1.5;
    } else {
      /* 細胞質ブラウン運動粒子 */
      this.life = 0.2 + Math.random() * 0.8;
      this.size = 1.0 + Math.random() * 1.8;
    }
  }

  update(dt) {
    /* ブラウン運動: ランダムな微小加速度 */
    this.vx += (Math.random() - 0.5) * 0.18;
    this.vy += (Math.random() - 0.5) * 0.18;
    this.vx *= 0.93;
    this.vy *= 0.93;

    this.x += this.vx;
    this.y += this.vy;

    if (this.type === 'atp') {
      this.life -= this.decay;
      return this.life > 0;  // false になれば配列から除去
    } else {
      /* 細胞膜の外に出たらリセット */
      const dx = this.x - cx;
      const dy = this.y - cy;
      if (dx * dx + dy * dy > (cellR - 14) * (cellR - 14)) {
        this.init();
      }
      return true;
    }
  }
}

function initParticles() {
  state.cytoParticles = [];
  for (let i = 0; i < CFG.maxCytoParticles; i++) {
    state.cytoParticles.push(new Particle('cyto'));
  }
}

function initAtpParticles() {
  state.atpParticles = [];
  for (let i = 0; i < CFG.maxAtpParticles; i++) {
    state.atpParticles.push(new Particle('atp'));
  }
}


/* ===================================================
 * 6. 細胞描画関数群
 * =================================================== */

/* ---- 背景 ---- */
function drawBackground() {
  ctx.fillStyle = CLR.bg;
  ctx.fillRect(0, 0, W, H);

  /* 中央に向かう僅かな輝き (顕微鏡の照明ハロー) */
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.65);
  g.addColorStop(0,   'rgba(18, 38, 80, 0.18)');
  g.addColorStop(1,   'rgba(0,  0,  0,  0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/* ---- 細胞形状パスを生成 ----
 *  脈動(正弦波の重ね合わせ)と静的ノイズで有機的な形を作る */
function buildCellPath(t, rx, ry) {
  const n   = CFG.membranePoints;
  const pm  = CFG.pulseMag;
  const pf  = CFG.pulseFreq;

  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const idx   = i % n;
    const angle = (i / n) * Math.PI * 2;
    const noise = state.membraneNoise[idx] * rx;

    /* 3つの周波数を重ねて自然な脈動 */
    const pulse =
      Math.sin(t * pf         + angle * 2) * pm * 0.55 +
      Math.sin(t * pf * 1.35  + angle * 3) * pm * 0.27 +
      Math.sin(t * pf * 0.72  + angle    ) * pm * 0.18;

    const r = rx + noise + pulse;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * (ry / rx) * r;

    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/* ---- 細胞壁 ---- */
function drawCellWall(t) {
  if (!state.hasCellWall) return;
  ctx.save();

  if (state.cellType === 'plant') {
    /* 植物細胞壁: 硬い矩形 (セルロース繊維) */
    const hw = cellR * 1.11;
    const hh = cellR * 1.08;
    ctx.strokeStyle = CLR.cellWall;
    ctx.lineWidth   = cellR * 0.078;
    ctx.lineJoin    = 'round';
    ctx.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);

    /* セルロース繊維的な横線テクスチャ */
    ctx.strokeStyle = CLR.cellWallFiber;
    ctx.lineWidth   = 1;
    const lines = 8;
    for (let i = -lines; i <= lines; i++) {
      const ly = cy + (i / lines) * hh;
      ctx.beginPath();
      ctx.moveTo(cx - hw, ly);
      ctx.lineTo(cx + hw, ly);
      ctx.stroke();
    }
  } else {
    /* 原核生物細胞壁 (ペプチドグリカン層) */
    buildCellPath(t, cellR * 1.06, cellR * 1.04);
    ctx.strokeStyle = CLR.cellWall;
    ctx.lineWidth   = cellR * 0.07;
    ctx.globalAlpha = 0.62;
    ctx.stroke();
  }

  ctx.restore();
}

/* ---- 細胞膜 (リン脂質二重層) ---- */
function drawCellMembrane(t) {
  if (!state.hasMembrane) return;
  ctx.save();

  /* 外葉 */
  buildCellPath(t, cellR, cellR);
  ctx.strokeStyle = CLR.membraneOut;
  ctx.lineWidth   = 3.8;
  ctx.stroke();

  /* 内葉 (わずかに小さい) */
  buildCellPath(t, cellR * 0.962, cellR * 0.962);
  ctx.strokeStyle = CLR.membraneIn;
  ctx.lineWidth   = 2.2;
  ctx.stroke();

  ctx.restore();
}

/* ---- 細胞質の充填 ---- */
function drawCytoplasmFill(t) {
  ctx.save();
  buildCellPath(t, cellR, cellR);
  const g = ctx.createRadialGradient(cx - cellR * 0.1, cy - cellR * 0.1, 0, cx, cy, cellR);
  g.addColorStop(0, CLR.cytoFill0);
  g.addColorStop(1, CLR.cytoFill1);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

/* ---- 核様体DNA (原核生物) ---- */
function drawNucleoidDNA(t) {
  if (!state.hasDNA || state.hasNucleus) return;
  ctx.save();

  const r = cellR * 0.26;
  ctx.strokeStyle = CLR.dnaStrand;
  ctx.lineWidth   = 1.8;
  ctx.globalAlpha = 0.75;

  /* 2本の環状DNAで二重らせんを暗示 */
  for (let strand = 0; strand < 2; strand++) {
    ctx.beginPath();
    const segs = 44;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2 + t * 0.18;
      const wobble = Math.sin(i * 0.55 + t * 0.85) * r * 0.14;
      const rr = r + wobble + (strand === 0 ? 0 : 5);
      const x  = cx + Math.cos(a) * rr;
      const y  = cy + Math.sin(a) * rr * 0.48;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/* ---- 核 (真核生物) ---- */
function drawNucleus(t) {
  if (!state.hasNucleus) return;
  ctx.save();

  const nucX = cx - cellR * 0.04;
  const nucY = cy + cellR * 0.02;
  const nucR = cellR * 0.315;
  const pulse = 1 + Math.sin(t * 0.42) * 0.014;

  /* 核内部 (クロマチン質) */
  const g = ctx.createRadialGradient(nucX - nucR * 0.22, nucY - nucR * 0.22, 0, nucX, nucY, nucR * pulse);
  g.addColorStop(0,   CLR.nucleus0);
  g.addColorStop(0.75, CLR.nucleus1);
  g.addColorStop(1,   'rgba(22, 35, 115, 0.85)');

  ctx.beginPath();
  ctx.ellipse(nucX, nucY, nucR * pulse, nucR * 0.91 * pulse, -0.08, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();

  /* 核小体 (Nucleolus) — 高密度なRNA合成の場 */
  const nolR = nucR * 0.275;
  ctx.beginPath();
  ctx.ellipse(nucX + nucR * 0.08, nucY - nucR * 0.09, nolR, nolR * 0.82, 0.35, 0, Math.PI * 2);
  ctx.fillStyle = CLR.nucleolus;
  ctx.globalAlpha = 0.88;
  ctx.fill();
  ctx.globalAlpha = 1;

  /* 核膜外膜 */
  ctx.beginPath();
  ctx.ellipse(nucX, nucY, nucR * pulse, nucR * 0.91 * pulse, -0.08, 0, Math.PI * 2);
  ctx.strokeStyle = CLR.nucleusStroke;
  ctx.lineWidth   = 2.5;
  ctx.stroke();

  /* 核膜内膜 */
  ctx.beginPath();
  ctx.ellipse(nucX, nucY, nucR * pulse * 0.925, nucR * 0.91 * pulse * 0.925, -0.08, 0, Math.PI * 2);
  ctx.strokeStyle = CLR.nucleusInner;
  ctx.lineWidth   = 1.5;
  ctx.stroke();

  /* 核膜孔 (nuclear pores) — 膜上の等間隔な輸送チャネル */
  const poreCount = 10;
  ctx.fillStyle = 'rgba(148, 168, 232, 0.62)';
  for (let i = 0; i < poreCount; i++) {
    const a  = (i / poreCount) * Math.PI * 2 - 0.08;
    const px = nucX + Math.cos(a) * nucR * pulse;
    const py = nucY + Math.sin(a) * nucR * 0.91 * pulse;
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/* ---- ミトコンドリア ---- */
function drawMitochondria(t) {
  if (!state.hasMitochondria) return;
  ctx.save();

  /* 核を避けた配置 (左右・下に分散) */
  const positions = [
    { dx:  0.50, dy: -0.26, rot:  0.30, sc: 1.00 },
    { dx: -0.46, dy:  0.22, rot: -0.48, sc: 0.86 },
    { dx:  0.22, dy:  0.50, rot:  1.02, sc: 0.90 },
    { dx: -0.32, dy: -0.44, rot: -0.18, sc: 0.80 },
  ];

  positions.forEach(({ dx, dy, rot, sc }, i) => {
    const px = cx + cellR * dx;
    const py = cy + cellR * dy;

    /* 細胞内かどうか確認 */
    const distSq = (px - cx) ** 2 + (py - cy) ** 2;
    if (distSq > (cellR - 25) ** 2) return;

    /* 活動に応じた脈動 (エネルギー生産中は活発) */
    const pulse = 1 + Math.sin(t * 1.18 + i * 1.52) * 0.055;
    const mw = 29 * sc * pulse;
    const mh = 13 * sc * pulse;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot + Math.sin(t * 0.28 + i) * 0.04);

    /* 外膜 (グラデーション) */
    ctx.beginPath();
    ctx.ellipse(0, 0, mw, mh, 0, 0, Math.PI * 2);
    const mg = ctx.createRadialGradient(-mw * 0.2, -mh * 0.25, 0, 0, 0, mw);
    mg.addColorStop(0, CLR.mito0);
    mg.addColorStop(1, CLR.mito1);
    ctx.fillStyle = mg;
    ctx.fill();

    ctx.strokeStyle = CLR.mitoStroke;
    ctx.lineWidth   = 1.8;
    ctx.stroke();

    /* クリステ (内膜のひだ) — 折りたたまれた内膜でATP合成酵素が並ぶ */
    ctx.strokeStyle = CLR.cristae;
    ctx.lineWidth   = 1.3;
    const cristaCount = 3;
    for (let c = 1; c <= cristaCount; c++) {
      const cx2 = -mw * 0.55 + (mw / (cristaCount + 1)) * c * 1.1;
      const ch  = mh * 0.68;
      ctx.beginPath();
      ctx.moveTo(cx2, -ch);
      /* ベジェ曲線でひだの湾曲を表現 */
      ctx.bezierCurveTo(cx2 + 5, -ch * 0.3, cx2 - 5, ch * 0.3, cx2, ch);
      ctx.stroke();
    }

    ctx.restore();
  });

  ctx.restore();
}

/* ---- 葉緑体 ---- */
function drawChloroplast(t) {
  if (!state.hasChloroplast) return;
  ctx.save();

  const positions = [
    { dx: -0.52, dy: -0.12, rot:  0.20 },
    { dx:  0.12, dy: -0.54, rot: -0.28 },
    { dx:  0.54, dy:  0.16, rot:  0.80 },
    { dx: -0.22, dy:  0.54, rot: -0.58 },
  ];

  positions.forEach(({ dx, dy, rot }, i) => {
    const px = cx + cellR * dx;
    const py = cy + cellR * dy;

    const distSq = (px - cx) ** 2 + (py - cy) ** 2;
    if (distSq > (cellR - 25) ** 2) return;

    const cw = 34;
    const ch = 17;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);

    /* 外形 */
    ctx.beginPath();
    ctx.ellipse(0, 0, cw, ch, 0, 0, Math.PI * 2);
    const cg = ctx.createRadialGradient(-cw * 0.2, -ch * 0.28, 0, 0, 0, cw);
    cg.addColorStop(0, CLR.chloro0);
    cg.addColorStop(1, CLR.chloro1);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = CLR.chloroStroke;
    ctx.lineWidth   = 1.8;
    ctx.stroke();

    /* チラコイド (グラナ) — 光エネルギーを吸収する膜系
     * 光活動に連動して明るさを変化させる */
    const lightPulse = 0.45 + Math.abs(Math.sin(t * 0.88 + i * 0.75)) * 0.55;
    ctx.strokeStyle = `rgba(68, 218, 98, ${(lightPulse * 0.68).toFixed(2)})`;
    ctx.lineWidth   = 1.5;
    const stacks = 4;
    for (let s = 0; s < stacks; s++) {
      const sx = -cw * 0.55 + (cw / stacks) * (s + 0.55);
      const sh = ch * 0.62;
      for (let layer = -2; layer <= 2; layer++) {
        const ly = layer * (sh / 2.5);
        ctx.beginPath();
        ctx.moveTo(sx - 5, ly);
        ctx.lineTo(sx + 5, ly);
        ctx.stroke();
      }
    }

    ctx.restore();
  });

  ctx.restore();
}

/* ---- リボソーム (すべての細胞に存在) ---- */
function drawRibosomes(t) {
  if (!state.hasDNA) return;
  ctx.save();
  ctx.fillStyle   = CLR.ribosome;
  ctx.globalAlpha = 0.65;

  /* 細胞内に散在 — 擬似固定配置にブラウン運動を重ねる */
  const seeds = [
    [0.28, -0.40], [-0.34, 0.20], [0.48, 0.28],
    [-0.20, -0.55], [0.14, 0.62], [-0.55, -0.14],
    [0.62, -0.08], [-0.42, 0.50], [0.20, -0.68],
    [-0.62, 0.35], [0.42, 0.55], [-0.14, 0.50],
  ];

  seeds.forEach(([rx, ry], i) => {
    const px = cx + cellR * rx;
    const py = cy + cellR * ry;

    /* 細胞膜の内側かチェック */
    const dx = px - cx, dy = py - cy;
    if (dx * dx + dy * dy > (cellR - 20) * (cellR - 20)) return;

    /* 微小なブラウン運動 */
    const bx = px + Math.sin(t * 2.0 + i * 3.72) * 1.6;
    const by = py + Math.cos(t * 1.75 + i * 2.28) * 1.6;

    ctx.beginPath();
    ctx.arc(bx, by, 2.6, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

/* ---- 液胞 (植物細胞の中央液胞) ---- */
function drawVacuole(t) {
  if (!state.hasVacuole) return;
  ctx.save();

  const vr    = cellR * 0.44;
  const pulse = 1 + Math.sin(t * 0.32) * 0.018;

  const vg = ctx.createRadialGradient(cx, cy, 0, cx, cy, vr * pulse);
  vg.addColorStop(0,   CLR.vacuole0);
  vg.addColorStop(0.85, CLR.vacuole1);
  vg.addColorStop(1,   CLR.vacuole1);

  ctx.beginPath();
  ctx.ellipse(cx, cy, vr * pulse, vr * 0.88 * pulse, 0, 0, Math.PI * 2);
  ctx.fillStyle   = vg;
  ctx.fill();
  ctx.strokeStyle = CLR.vacuoleStroke;
  ctx.lineWidth   = 1.5;
  ctx.stroke();

  ctx.restore();
}

/* ---- 鞭毛 ---- */
function drawFlagella(t) {
  if (!state.hasFlagella) return;
  ctx.save();

  ctx.strokeStyle = CLR.flagella;
  ctx.lineWidth   = 2.2;

  /* 細胞右端から伸びる波打つ鞭毛 */
  const baseX   = cx + cellR * 0.98;
  const baseY   = cy;
  const length  = cellR * 0.88;
  const segments = 22;

  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  for (let i = 1; i <= segments; i++) {
    const p = i / segments;
    const x = baseX + p * length;
    /* 進行方向に沿った波 */
    const y = baseY + Math.sin(p * Math.PI * 2.8 - t * 4.2) * 16 * p;
    ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.restore();
}

/* ---- ATPパーティクル (エネルギー通貨の流れ) ---- */
function drawAtpParticles() {
  if (!state.hasMitochondria && !state.hasChloroplast) return;
  ctx.save();

  state.atpParticles.forEach(p => {
    const alpha = Math.max(0, p.life) * 0.88;
    if (alpha < 0.02) return;

    /* 中心が明るく外に向かって消えるグロー */
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.5);
    g.addColorStop(0, clrA('rgba(255, 220, 55, {a})', alpha));
    g.addColorStop(1, 'rgba(255, 162, 18, 0)');

    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 2.5, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    /* 中心の点 */
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 240, 100, ${alpha})`;
    ctx.fill();
  });

  ctx.restore();
}

/* ---- 細胞質ブラウン運動パーティクル ---- */
function drawCytoParticles() {
  ctx.save();
  ctx.fillStyle = CLR.cytoParticle;

  state.cytoParticles.forEach(p => {
    ctx.globalAlpha = p.life * 0.55;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

/* ---- 酸素増加エフェクト ---- */
function drawOxygenEffect(t) {
  if (!state.oxygenCrisis) return;
  ctx.save();

  const intensity = state.oxygenIntensity;

  /* 画面周縁から酸素が満ちてくる表現 */
  const edgeGrad = ctx.createRadialGradient(cx, cy, cellR * 1.5, cx, cy, Math.max(W, H));
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, `rgba(80, 180, 255, ${intensity * 0.18})`);
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, W, H);

  /* 酸素分子を浮かせる */
  ctx.fillStyle = CLR.oxygenDot;
  ctx.font      = '9px monospace';
  const count = Math.round(20 * intensity);
  for (let i = 0; i < count; i++) {
    /* 位相をずらして分散配置 */
    const x = ((i * 138.6 + t * 28) % W);
    const y = ((i *  97.4 + t * 19) % H);
    const r = 1.5 + Math.sin(t + i) * 0.8;

    ctx.globalAlpha = intensity * 0.55;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    if (i % 4 === 0) {
      ctx.globalAlpha = intensity * 0.35;
      ctx.fillStyle   = 'rgba(140, 215, 255, 0.85)';
      ctx.fillText('O₂', x + 4, y + 3);
      ctx.fillStyle = CLR.oxygenDot;
    }
  }

  ctx.restore();
}

/* ---- 共生イベントアニメーション ----
 *  外から細菌が近づき細胞内に取り込まれる */
function drawSymbiosisEvent(t) {
  if (!state.symbiosisActive) return;
  ctx.save();

  const prog  = state.symbiosisProgress;
  const isChl = state.symbiosisType === 'chloro';

  /* 共生細菌の開始位置 (画面右上) → 到着位置 (細胞内) */
  const startX = cx + cellR * 2.4;
  const startY = cy - cellR * 1.0;
  const endX   = cx + cellR * (isChl ? -0.48 : 0.46);
  const endY   = cy + cellR * (isChl ? -0.12 : -0.24);

  const bx = startX + (endX - startX) * prog;
  const by = startY + (endY - startY) * prog;

  if (prog < 0.88) {
    /* 共生細菌本体 */
    const bColor  = isChl ? CLR.symbiosisChl : CLR.symbiosisMito;
    const bStroke = isChl ? 'rgba(68, 200, 88, 0.95)' : 'rgba(235, 108, 68, 0.95)';

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(t * 0.55);

    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle   = bColor;
    ctx.globalAlpha = 1 - Math.max(0, (prog - 0.72) / 0.16);
    ctx.fill();
    ctx.strokeStyle = bStroke;
    ctx.lineWidth   = 1.5;
    ctx.stroke();

    /* 細菌の鞭毛 */
    ctx.strokeStyle = 'rgba(175, 200, 225, 0.65)';
    ctx.lineWidth   = 1;
    ctx.beginPath();
    ctx.moveTo(17, 0);
    for (let j = 1; j <= 8; j++) {
      const p2 = j / 8;
      ctx.lineTo(17 + p2 * 28, Math.sin(p2 * Math.PI * 2.5 - t * 5) * 9 * p2);
    }
    ctx.stroke();

    ctx.restore();
  }

  /* 融合グロー */
  if (prog > 0.68) {
    const glowAlpha = Math.min(1, (prog - 0.68) / 0.32) * 0.55;
    const glowR     = 38 * glowAlpha;
    const glowColor = isChl
      ? `rgba(58, 205, 88, ${glowAlpha})`
      : `rgba(225, 105, 58, ${glowAlpha})`;

    ctx.beginPath();
    ctx.arc(endX, endY, glowR, 0, Math.PI * 2);
    ctx.fillStyle = glowColor;
    ctx.fill();
  }

  ctx.restore();
}

/* ---- Stage1 の「DNAが宇宙に浮かぶ」演出 ---- */
function drawStage1Intro(t) {
  if (state.hasMembrane) return;
  ctx.save();

  if (!state.hasDNA) {
    /* DNA二重らせんのシルエット (やや暗い) */
    ctx.globalAlpha = 0.38 + Math.sin(t * 1.2) * 0.12;
    ctx.strokeStyle = CLR.dnaStrand;
    ctx.lineWidth   = 2;

    for (let strand = 0; strand < 2; strand++) {
      ctx.beginPath();
      const turns = 2.5;
      for (let i = 0; i <= 52; i++) {
        const a = (i / 52) * turns * Math.PI * 2;
        const x = cx + (i / 52 - 0.5) * 100 + Math.cos(a) * 28;
        const y = cy + Math.sin(a) * 14 + (strand === 0 ? 0 : 5);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    /* DNA獲得後 — 膜形成前の「むき出しの遺伝情報」を表現 */
    drawNucleoidDNA(t);
    ctx.save();
    ctx.globalAlpha = 0.45 + Math.sin(t * 0.9) * 0.15;
    ctx.strokeStyle = CLR.membraneOut;
    ctx.lineWidth   = 1.5;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, cellR * 0.6, cellR * 0.6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}


/* ===================================================
 * 7. Stage 6 比較描画 — 3種類の細胞を横並び
 * =================================================== */

/* 比較用の個別細胞を指定座標・半径で描く (state非依存) */
function drawCompCell(type, ox, oy, r, t) {
  /* テンポラリにグローバル座標を切り替えて描画関数を流用 */
  const [sCx, sCy, sCR] = [cx, cy, cellR];
  cx = ox; cy = oy; cellR = r;

  /* 全タイプ共通: 細胞膜 */
  const tempMem = state.hasMembrane;
  state.hasMembrane = true;
  drawCytoplasmFill(t);
  drawCellMembrane(t);
  state.hasMembrane = tempMem;

  if (type === 'bacteria') {
    /* 細菌: 核様体 + 細胞壁 + リボソーム */
    ctx.save();
    ctx.strokeStyle = CLR.dnaStrand;
    ctx.lineWidth   = 1.6;
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.ellipse(ox, oy, r * 0.33, r * 0.19, t * 0.08, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    /* 細胞壁 */
    ctx.save();
    buildCellPath(t, r * 1.06, r * 1.04);
    ctx.strokeStyle = CLR.cellWall;
    ctx.lineWidth   = r * 0.075;
    ctx.globalAlpha = 0.62;
    ctx.stroke();
    ctx.restore();

    /* リボソーム (小さな点) */
    ctx.save();
    ctx.fillStyle   = CLR.ribosome;
    ctx.globalAlpha = 0.62;
    for (let i = 0; i < 8; i++) {
      const a  = (i / 8) * Math.PI * 2;
      const rr = r * 0.54;
      ctx.beginPath();
      ctx.arc(ox + Math.cos(a) * rr, oy + Math.sin(a) * rr, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

  } else if (type === 'animal') {
    /* 動物細胞: 核 + ミトコンドリア2つ */
    const nr = r * 0.34;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ox, oy, nr, nr * 0.9, 0, 0, Math.PI * 2);
    const ng = ctx.createRadialGradient(ox - nr * 0.2, oy - nr * 0.2, 0, ox, oy, nr);
    ng.addColorStop(0, CLR.nucleus0);
    ng.addColorStop(1, CLR.nucleus1);
    ctx.fillStyle   = ng;
    ctx.fill();
    ctx.strokeStyle = CLR.nucleusStroke;
    ctx.lineWidth   = 2;
    ctx.stroke();
    /* 核小体 */
    ctx.beginPath();
    ctx.arc(ox + nr * 0.1, oy - nr * 0.1, nr * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = CLR.nucleolus;
    ctx.fill();
    ctx.restore();

    /* ミトコンドリア */
    [[ox + r * 0.54, oy - r * 0.22, 0.3], [ox - r * 0.50, oy + r * 0.32, -0.5]].forEach(([mx, my, rot]) => {
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.24, r * 0.115, 0, 0, Math.PI * 2);
      const mg = ctx.createRadialGradient(-r * 0.1, 0, 0, 0, 0, r * 0.24);
      mg.addColorStop(0, CLR.mito0);
      mg.addColorStop(1, CLR.mito1);
      ctx.fillStyle   = mg;
      ctx.fill();
      ctx.strokeStyle = CLR.mitoStroke;
      ctx.lineWidth   = 1.5;
      ctx.stroke();
      /* クリステ */
      ctx.strokeStyle = CLR.cristae;
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.085);
      ctx.lineTo(0,  r * 0.085);
      ctx.stroke();
      ctx.restore();
    });

  } else if (type === 'plant') {
    /* 植物細胞: 細胞壁 + 液胞 + 葉緑体 + 核 */
    /* 細胞壁 (矩形) */
    ctx.save();
    ctx.strokeStyle = CLR.cellWall;
    ctx.lineWidth   = r * 0.082;
    ctx.lineJoin    = 'round';
    ctx.strokeRect(ox - r * 1.08, oy - r * 1.08, r * 2.16, r * 2.16);
    ctx.restore();

    /* 中央液胞 */
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ox, oy, r * 0.54, r * 0.50, 0, 0, Math.PI * 2);
    const vg = ctx.createRadialGradient(ox, oy, 0, ox, oy, r * 0.54);
    vg.addColorStop(0, CLR.vacuole0);
    vg.addColorStop(1, CLR.vacuole1);
    ctx.fillStyle   = vg;
    ctx.fill();
    ctx.strokeStyle = CLR.vacuoleStroke;
    ctx.lineWidth   = 1.5;
    ctx.stroke();
    ctx.restore();

    /* 葉緑体 3つ */
    [[ox - r * 0.65, oy, 0.2], [ox, oy - r * 0.65, -0.3], [ox - r * 0.45, oy + r * 0.52, 0.6]].forEach(([gx, gy, grot]) => {
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(grot);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.21, r * 0.105, 0, 0, Math.PI * 2);
      const cg = ctx.createRadialGradient(-r * 0.1, 0, 0, 0, 0, r * 0.21);
      cg.addColorStop(0, CLR.chloro0);
      cg.addColorStop(1, CLR.chloro1);
      ctx.fillStyle   = cg;
      ctx.fill();
      ctx.strokeStyle = CLR.chloroStroke;
      ctx.lineWidth   = 1.5;
      ctx.stroke();
      ctx.restore();
    });

    /* 核 (端に寄る) */
    const nr = r * 0.27;
    const nox = ox + r * 0.44, noy = oy + r * 0.44;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(nox, noy, nr, nr * 0.88, 0, 0, Math.PI * 2);
    const ng = ctx.createRadialGradient(nox, noy, 0, nox, noy, nr);
    ng.addColorStop(0, CLR.nucleus0);
    ng.addColorStop(1, CLR.nucleus1);
    ctx.fillStyle   = ng;
    ctx.fill();
    ctx.strokeStyle = CLR.nucleusStroke;
    ctx.lineWidth   = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  /* グローバル座標を復元 */
  cx = sCx; cy = sCy; cellR = sCR;
}

/* Stage6: 比較モードの描画 */
function drawComparisonStage(t) {
  ctx.fillStyle = CLR.bg;
  ctx.fillRect(0, 0, W, H);

  const types  = ['bacteria', 'animal', 'plant'];
  const labels = ['細菌\n(原核生物)', '動物細胞\n(真核生物)', '植物細胞\n(真核生物)'];
  const secW   = W / 3;
  const r      = Math.min(secW * 0.33, H * 0.25);
  const cellY  = H * 0.40;

  types.forEach((type, i) => {
    const ox = secW * (i + 0.5);
    drawCompCell(type, ox, cellY, r, t);

    /* ラベル */
    ctx.save();
    ctx.fillStyle  = 'rgba(185, 215, 242, 0.92)';
    ctx.textAlign  = 'center';
    ctx.font       = `600 ${Math.min(12, r * 0.24)}px -apple-system, sans-serif`;
    labels[i].split('\n').forEach((line, li) => {
      ctx.fillText(line, ox, cellY + r * 1.32 + li * 18);
    });
    ctx.restore();
  });

  /* 区切り線 */
  ctx.save();
  ctx.strokeStyle = 'rgba(88, 128, 165, 0.28)';
  ctx.lineWidth   = 1;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(secW * i, 0);
    ctx.lineTo(secW * i, H * 0.72);
    ctx.stroke();
  }
  ctx.restore();
}


/* ===================================================
 * 8. メイン描画ルーティング
 * =================================================== */
function render(t) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (state.stage === 6) {
    drawComparisonStage(t);
    return;
  }

  drawBackground();

  /* Stage1 の導入演出 */
  if (state.stage === 1 && !state.hasMembrane) {
    drawStage1Intro(t);
    return;
  }

  if (!state.hasMembrane) return;

  /* 描画順: 奥から手前へ */
  drawCellWall(t);         // 最外壁
  drawCytoplasmFill(t);    // 細胞質の充填色
  drawVacuole(t);          // 液胞
  drawChloroplast(t);      // 葉緑体
  drawMitochondria(t);     // ミトコンドリア
  drawNucleus(t);          // 核
  drawNucleoidDNA(t);      // 核様体DNA (原核のみ)
  drawRibosomes(t);        // リボソーム
  drawCytoParticles();     // 細胞質ブラウン粒子
  drawAtpParticles();      // ATPの流れ
  drawFlagella(t);         // 鞭毛
  drawCellMembrane(t);     // 細胞膜 (最後に重ねて輪郭を際立たせる)

  /* オーバーレイ効果 */
  drawOxygenEffect(t);
  drawSymbiosisEvent(t);
}


/* ===================================================
 * 9. ステージ定義
 * =================================================== */
const stages = [

  /* ----- Stage 0: タイトル / イントロ ----- */
  {
    label: '細胞進化シミュレーター',
    init() {
      setNarrative([
        '38億年前、地球に最初の生命が誕生した。',
        'あなたはたった1つの分子から始まる。',
        '「生きる」とはどういうことか、体験しながら学ぼう。',
      ]);
      showBtn('primary', '始める', () => goNextStage());
      hideBtn('secondary');
    },
    update(_t, _dt) {},
  },

  /* ----- Stage 1: 生命誕生 ----- */
  {
    label: 'Stage 1: 生命誕生 — DNAと細胞膜',
    init() {
      state.substage = 0;
      state.hasDNA = false;
      state.hasMembrane = false;
      setNarrative([
        '最初に「遺伝情報」が必要だ。',
        '<strong>DNA</strong>は生命活動の設計図。',
        'ボタンを押してDNAを活性化しよう。',
      ]);
      showBtn('primary', 'DNAを活性化する', () => {
        state.hasDNA     = true;
        state.substage   = 1;
        setNarrative([
          'DNAができた。しかしむき出しのままでは壊れてしまう。',
          '自分を外界から隔てる「<strong>膜</strong>」が必要だ。',
          '膜があることで「自己」が生まれる。',
        ]);
        showBtn('primary', '細胞膜を形成する', () => {
          state.hasMembrane = true;
          addKnowledge('すべての生物はDNAを持つ');
          addKnowledge('すべての生物は細胞膜を持つ');
          showLearnModal(
            '💡 生命の共通性',
            `地球上のすべての生物は<strong>DNA</strong>と<strong>細胞膜</strong>を持つ。
これが「<strong>生物の共通性</strong>」の出発点だ。

細胞膜はリン脂質の二重層でできており、
水溶性の物質を選択的に通過させる。
内と外を区別することで「自己」が生まれ、
生命活動を維持できる。`,
            () => goNextStage()
          );
        });
      });
      hideBtn('secondary');
    },
    update(_t, _dt) {},
  },

  /* ----- Stage 2: 原核細胞 ----- */
  {
    label: 'Stage 2: 原核細胞 — 細菌の世界',
    init() {
      state.hasCellWall = false;
      state.hasFlagella  = false;
      setNarrative([
        '細胞膜だけでは浸透圧の変化で破裂してしまう。',
        '強固な「<strong>細胞壁</strong>」で自分を守ろう。',
        '（エネルギーが減ってきたら細胞をタップして補給）',
      ]);
      showBtn('primary', '細胞壁を形成する', () => {
        state.hasCellWall = true;
        setNarrative([
          '丈夫になった。しかし栄養は遠くにある。',
          '「<strong>鞭毛</strong>」を生やして自力で移動しよう。',
        ]);
        showBtn('primary', '鞭毛を形成する', () => {
          state.hasFlagella = true;
          addKnowledge('原核生物: 核膜を持たず、DNAが細胞質に存在');
          addKnowledge('細菌は細胞壁(ペプチドグリカン)を持つ');
          addKnowledge('鞭毛はモータータンパク質で回転する運動器官');
          showLearnModal(
            '💡 原核細胞',
            `DNAが<strong>核膜</strong>に包まれていない細胞を「<strong>原核細胞</strong>」という。
すべての細菌は原核生物だ。

<strong>細胞壁</strong>: ペプチドグリカンからなり、浸透圧から細胞を守る
<strong>鞭毛</strong>: タンパク質でできた回転式運動器官

核はないが、DNA・細胞膜・リボソームは持つ。
これは<strong>共通性</strong>の証拠だ。`,
            () => goNextStage()
          );
        });
      });
      hideBtn('secondary');
    },
    update(_t, dt) {
      drainEnergy(dt * CFG.energyDrainStage2);
    },
  },

  /* ----- Stage 3: 酸素増加・細胞壁喪失・ミトコンドリア共生 ----- */
  {
    label: 'Stage 3: 酸素危機 — ミトコンドリアとの共生',
    init() {
      state.oxygenCrisis    = true;
      state.oxygenIntensity = 0;
      state.symbiosisActive = false;
      setNarrative([
        '⚠ 大気中の酸素濃度が急上昇している！',
        '酸素は当時の生物にとって<strong>猛毒</strong>だった。',
        'エネルギーが急速に失われていく…',
      ]);

      /* ステップ1: 周囲を探索 */
      showBtn('primary', '周囲を探索する', () => {
        setNarrative([
          '酸素を<strong>利用</strong>して生きる好気性細菌を発見した。',
          'あの細菌を取り込めれば、酸素からATPを大量生産できる。',
          'しかし、硬い<strong>細胞壁</strong>があると他の細胞を飲み込めない…',
        ]);

        /* ステップ2: 細胞壁を溶かす (新規ステップ) */
        showBtn('primary', '細胞壁を溶かす', () => {

          /* 細胞壁が消える演出 */
          state.hasCellWall = false;

          showLearnModal(
            '🔬 細胞壁の喪失 — ここは科学的な謎',
            `細胞壁を溶かすことで膜が<strong>柔軟</strong>になり、
他の細胞を取り込む「<strong>食作用</strong>」が可能になった。

しかしここには科学的に未解明の問題がある。

<strong>なぜ細胞壁を失ったのか？</strong>
有力な仮説はいくつかあるが、まだ決定的な証拠はない。

• <strong>食作用仮説</strong>: 捕食のために膜を柔軟にした
• <strong>インサイドアウト仮説</strong>(Baum 2014):
　膜が外側に突起を伸ばし細菌を包み込んだ
• <strong>共生が先か喪失が先か</strong>も議論中

細胞壁の喪失とミトコンドリアの共生が
どちらが先で、どう連動したかは
<strong>現在も研究が続いている進化生物学の重要課題</strong>だ。

このゲームでは「取り込むために溶かした」という
わかりやすいモデルを採用しているが、
実際の経緯はもっと複雑かもしれない。`,
            () => {
              setNarrative([
                '膜が柔軟になった。好気性細菌を取り込める。',
                '「共に生きる」ことでお互いが得をする。',
                'これが<strong>細胞内共生</strong>の始まりだ。',
              ]);

              /* ステップ3: 共生を受け入れる */
              showBtn('primary', '共生を受け入れる', () => {
                startSymbiosis('mito', () => {
                  state.oxygenCrisis    = false;
                  state.oxygenIntensity = 0;
                  state.hasMitochondria = true;
                  state.hasFlagella     = false;
                  addKnowledge('ミトコンドリアは酸素を使ってATPを大量生産する');
                  addKnowledge('細胞内共生説: ミトコンドリアは元々独立した好気性細菌');
                  addKnowledge('根拠: 独自DNA・二重膜・細菌型リボソーム');
                  addKnowledge('細胞壁の喪失が食作用を可能にした（仮説）');
                  showLearnModal(
                    '💡 細胞内共生説とミトコンドリア',
                    `<strong>ミトコンドリア</strong>は約20億年前、
好気性細菌が宿主細胞に取り込まれて共生した
と考えられている (<strong>細胞内共生説</strong>)。

<strong>共生の根拠:</strong>
• 独自のDNAを持つ
• 二重膜構造 (外膜=宿主由来・内膜=細菌由来)
• 分裂によって増殖する
• リボソームが細菌型に近い

<strong>クリステ</strong>(内膜のひだ)にATP合成酵素が並び、
酸素を使って<strong>ATP</strong>(エネルギー通貨)を大量生産する。

毒だった酸素が、共生によってエネルギー源に変わった。`,
                    () => goNextStage()
                  );
                });
              });
              hideBtn('secondary');
            }
          );
        });
        hideBtn('secondary');
      });
      hideBtn('secondary');
    },
    update(_t, dt) {
      /* 酸素が徐々に増加 */
      if (state.oxygenCrisis) {
        state.oxygenIntensity = Math.min(1, state.oxygenIntensity + dt * 0.12);
        drainEnergy(dt * CFG.energyDrainStage3Crisis);
      } else {
        drainEnergy(dt * CFG.energyDrainStage3safe);
      }
    },
  },

  /* ----- Stage 4: 核の獲得 ----- */
  {
    label: 'Stage 4: 核の獲得 — 真核細胞へ',
    init() {
      state.hasFlagella = false;
      setNarrative([
        'DNAの量が増加し、管理が困難になってきた。',
        '重要な遺伝情報を守るための「区画」が必要だ。',
        '<strong>核</strong>を発達させてDNAを核膜で保護しよう。',
      ]);
      showBtn('primary', '核を形成する', () => {
        state.hasNucleus = true;
        addKnowledge('真核細胞は核膜に包まれた核を持つ');
        addKnowledge('核の中に染色体(DNA+ヒストンタンパク質)がある');
        addKnowledge('核小体ではリボソームRNAが合成される');
        showLearnModal(
          '💡 真核細胞の誕生',
          `<strong>核膜</strong>でDNAを包んだ構造を「<strong>核</strong>」という。
核を持つ細胞を「<strong>真核細胞</strong>」、
持たない細胞を「<strong>原核細胞</strong>」という。

<strong>核の構造:</strong>
• 核膜 (二重膜、核膜孔で物質を輸送)
• 染色体 (DNA + ヒストンタンパク質)
• 核小体 (リボソームRNA合成の場)

※ 核の起源については諸説あり、
　現在も研究が続いている未解明の問題だ。`,
          () => goNextStage()
        );
      });
      hideBtn('secondary');
    },
    update(_t, dt) {
      drainEnergy(dt * CFG.energyDrainLate);
    },
  },

  /* ----- Stage 5: 分岐進化 ----- */
  {
    label: 'Stage 5: 分岐進化 — 動物か植物か',
    init() {
      setNarrative([
        '真核細胞になった。次の進化の方向を選ぼう。',
        'どの環境で生きるか — それが次の構造を決める。',
      ]);
      showBtn('primary',
        '🐾 動物細胞へ\n他の生物を取り込んで栄養を得る',
        () => {
          state.cellType = 'animal';
          /* 動物細胞は細胞壁・葉緑体を持たない */
          state.hasCellWall   = false;
          state.hasChloroplast = false;
          addKnowledge('動物細胞: 細胞壁・葉緑体を持たない');
          addKnowledge('動物細胞: 形を変えやすく運動性が高い');
          showLearnModal(
            '💡 動物細胞の完成',
            `<strong>動物細胞</strong>の特徴:
✓ 細胞膜のみ (細胞壁なし → 形を変えやすい)
✓ ミトコンドリアでATPを生産
✓ 核でDNAを管理
✗ 葉緑体なし → 他の生物を食べる (<strong>従属栄養</strong>)
✗ 大きな液胞なし

細胞壁がないため食作用(ファゴサイトーシス)など
動的な形態変化が可能だ。`,
            () => goNextStage()
          );
        }
      );
      showBtn('secondary',
        '🌿 植物細胞へ\n光のエネルギーで生きる',
        () => {
          state.cellType    = 'plant';
          state.hasCellWall = true;
          startSymbiosis('chloro', () => {
            state.hasChloroplast = true;
            state.hasVacuole     = true;
            addKnowledge('植物細胞: 葉緑体で光合成 (CO₂+H₂O→グルコース+O₂)');
            addKnowledge('植物細胞: セルロースの細胞壁を持つ');
            addKnowledge('植物細胞: 大きな中央液胞を持つ');
            addKnowledge('葉緑体の起源: シアノバクテリアとの細胞内共生');
            showLearnModal(
              '💡 植物細胞の完成',
              `<strong>植物細胞</strong>の特徴:
✓ <strong>葉緑体</strong>: 光合成でグルコースとO₂を生産
　 (チラコイドで光反応・ストロマでカルビン回路)
　 起源: シアノバクテリアとの細胞内共生
✓ <strong>細胞壁</strong>: セルロース繊維で強固な構造を形成
✓ <strong>中央液胞</strong>: 水分・無機塩類・老廃物の貯蔵
✓ ミトコンドリア・核も持つ

光エネルギーを使って自分でエネルギーを合成する
「<strong>独立栄養</strong>」生物だ。`,
              () => goNextStage()
            );
          });
        }
      );
    },
    update(_t, dt) {
      drainEnergy(dt * CFG.energyDrainLate);
    },
  },

  /* ----- Stage 6: 比較モード ----- */
  {
    label: 'Stage 6: 比較モード — 共通性と多様性',
    init() {
      setNarrative(['']);
      /* ナラティブエリアに比較表を埋め込む */
      buildComparisonTable();
      showBtn('primary', '最初からプレイ', () => restartGame());
      hideBtn('secondary');
    },
    update(_t, _dt) {},
  },
];


/* ===================================================
 * 10. UIヘルパー
 * =================================================== */

function setNarrative(lines) {
  const el = document.getElementById('narrative-text');
  if (!el) return;
  if (state.stage === 6) return; /* Stage6は比較表で上書きするため */
  el.innerHTML = Array.isArray(lines)
    ? lines.map(l => `<p>${l}</p>`).join('')
    : `<p>${lines}</p>`;
}

function showBtn(id, label, cb) {
  const el = document.getElementById(id === 'primary' ? 'primary-btn' : 'secondary-btn');
  if (!el) return;
  el.innerHTML = label;       /* pre-line で改行あり */
  el.classList.remove('hidden');
  el.onclick = cb;
}

function hideBtn(id) {
  const el = document.getElementById(id === 'primary' ? 'primary-btn' : 'secondary-btn');
  if (el) el.classList.add('hidden');
}

function hideAllBtns() {
  hideBtn('primary');
  hideBtn('secondary');
}

let pendingModalCb = null;

function showLearnModal(title, content, cb) {
  pendingModalCb = cb;
  document.getElementById('modal-title').textContent = title;
  /* 改行をBRに変換、strongタグはそのまま通す */
  document.getElementById('modal-content').innerHTML =
    content.replace(/\n/g, '<br>');
  document.getElementById('learning-modal').classList.remove('hidden');
}

function closeLearnModal() {
  document.getElementById('learning-modal').classList.add('hidden');
}

function addKnowledge(text) {
  if (state.knowledgeGained.includes(text)) return;
  state.knowledgeGained.push(text);

  const list = document.getElementById('knowledge-list');
  if (!list) return;
  const li = document.createElement('li');
  li.textContent = text;
  list.appendChild(li);
}

function drainEnergy(amount) {
  state.energy = Math.max(0, state.energy - amount);
  refreshEnergyUI();
  if (state.energy < 1) {
    state.energy = 18;
    flashEnergy();
  }
}

function refreshEnergyUI() {
  const inner = document.getElementById('energy-bar-inner');
  const val   = document.getElementById('energy-value');
  if (inner) {
    inner.style.width           = state.energy + '%';
    inner.style.backgroundColor =
      state.energy > 55 ? '#4a9eff' :
      state.energy > 28 ? '#f0a020' : '#e74c3c';
  }
  if (val) val.textContent = Math.round(state.energy);
}

function flashEnergy() {
  const outer = document.getElementById('energy-bar-outer');
  if (!outer) return;
  outer.classList.remove('flash');
  void outer.offsetWidth; /* reflow でアニメーションをリセット */
  outer.classList.add('flash');
  setTimeout(() => outer.classList.remove('flash'), 900);
}

function updateStageLabel() {
  const el = document.getElementById('stage-label');
  if (el) el.textContent = stages[state.stage].label;
}

/* 比較表を #narrative-text に生成 */
function buildComparisonTable() {
  const el = document.getElementById('narrative-text');
  if (!el) return;

  const rows = [
    ['特徴',          '細菌',  '動物細胞', '植物細胞'],
    ['細胞膜',        '○',    '○',       '○'],
    ['DNA',           '○',    '○',       '○'],
    ['リボソーム',    '○',    '○',       '○'],
    ['核 (核膜あり)', '×',    '○',       '○'],
    ['ミトコンドリア','×',    '○',       '○'],
    ['葉緑体',        '×',    '×',       '○'],
    ['細胞壁',        '○',    '×',       '○'],
    ['大きな液胞',    '×',    '×',       '○'],
  ];

  /* 全列が○の行は「全生物共通」 */
  const universal = new Set(
    rows.slice(1)
        .filter(r => r.slice(1).every(v => v === '○'))
        .map(r => r[0])
  );

  let html = `
    <p style="font-size:13px;color:#93c5fd;font-weight:700;margin-bottom:8px">
      🔬 生物の共通性と多様性
    </p>
    <div id="comparison-table-wrap">
    <table id="comparison-table">`;

  rows.forEach((row, ri) => {
    html += '<tr>';
    row.forEach((cell, ci) => {
      const tag = ri === 0 ? 'th' : 'td';
      let cls = '';
      if (ri > 0 && ci > 0) {
        if (universal.has(row[0])) cls = 'universal';
        else if (cell === '○')    cls = 'present';
        else if (cell === '×')    cls = 'absent';
      }
      html += `<${tag}${cls ? ` class="${cls}"` : ''}>${cell}</${tag}>`;
    });
    html += '</tr>';
  });

  html += `</table></div>
    <div id="table-legend">
      <span class="legend-universal">■ 全生物共通</span>
      <span class="legend-present">■ 存在する</span>
      <span class="legend-absent">□ 存在しない</span>
    </div>
    <p style="font-size:12px;color:#94a3b8;margin-top:10px">
      上のキャンバスで3種類の細胞を比較できます。
    </p>`;

  el.innerHTML = html;
}

/* ステージ遷移 */
function goNextStage() {
  state.stage++;
  if (state.stage >= stages.length) state.stage = stages.length - 1;
  closeLearnModal();
  hideAllBtns();
  updateStageLabel();
  stages[state.stage].init();
}

/* ゲームリセット */
function restartGame() {
  Object.assign(state, {
    stage: 0, substage: 0,
    energy: CFG.energyStart,
    hasDNA: false, hasMembrane: false,
    hasCellWall: false, hasFlagella: false,
    hasMitochondria: false, hasNucleus: false,
    hasChloroplast: false, hasVacuole: false,
    cellType: null,
    oxygenCrisis: false, oxygenIntensity: 0,
    symbiosisActive: false, symbiosisProgress: 0, symbiosisType: null,
    knowledgeGained: [],
  });
  document.getElementById('knowledge-list').innerHTML = '';
  closeLearnModal();
  hideAllBtns();
  generateMembraneNoise();
  initParticles();
  initAtpParticles();
  updateStageLabel();
  refreshEnergyUI();
  stages[0].init();
}


/* ===================================================
 * 11. 共生イベントアニメーション
 * =================================================== */
function startSymbiosis(type, onComplete) {
  state.symbiosisActive   = true;
  state.symbiosisProgress = 0;
  state.symbiosisType     = type;
  hideAllBtns();

  const duration = 3200; /* ms */
  const start    = performance.now();

  (function tick(now) {
    state.symbiosisProgress = Math.min(1, (now - start) / duration);
    if (state.symbiosisProgress < 1) {
      requestAnimationFrame(tick);
    } else {
      state.symbiosisActive   = false;
      state.symbiosisProgress = 0;
      onComplete();
    }
  })(start);
}


/* ===================================================
 * 12. タッチ・クリックイベント
 * =================================================== */
function initEvents() {
  /* キャンバスタップ → エネルギー回復 + ATPエフェクト */
  canvas.addEventListener('touchstart', onCanvasTouch, { passive: false });
  canvas.addEventListener('click',      onCanvasClick);

  /* 学習モーダル OK */
  document.getElementById('modal-ok').addEventListener('click', () => {
    closeLearnModal();
    if (pendingModalCb) {
      const cb = pendingModalCb;
      pendingModalCb = null;
      cb();
    }
  });

  /* 知識パネル */
  document.getElementById('knowledge-toggle').addEventListener('click', () => {
    document.getElementById('knowledge-panel').classList.toggle('hidden');
  });
  document.getElementById('close-knowledge').addEventListener('click', () => {
    document.getElementById('knowledge-panel').classList.add('hidden');
  });
}

function onCanvasTouch(e) {
  e.preventDefault(); /* ページスクロールを防ぐ */
  const touch = e.changedTouches[0];
  const rect  = canvas.getBoundingClientRect();
  handleInteraction(touch.clientX - rect.left, touch.clientY - rect.top);
}

function onCanvasClick(e) {
  const rect = canvas.getBoundingClientRect();
  handleInteraction(e.clientX - rect.left, e.clientY - rect.top);
}

function handleInteraction(x, y) {
  /* 細胞内をタップしたときのみ反応 */
  const dx = x - cx, dy = y - cy;
  if (dx * dx + dy * dy > cellR * cellR * 1.15) return;

  state.energy = Math.min(CFG.energyMax, state.energy + CFG.energyGainTap);
  refreshEnergyUI();

  /* タップ位置にATP風のエフェクトを発生 */
  for (let i = 0; i < 4; i++) {
    const p  = new Particle('atp');
    p.x      = x + (Math.random() - 0.5) * 18;
    p.y      = y + (Math.random() - 0.5) * 18;
    p.life   = 0.75 + Math.random() * 0.2;
    p.size   = 2.5 + Math.random() * 1.5;
    state.atpParticles.push(p);
  }
}


/* ===================================================
 * 13. ゲームループ
 * =================================================== */
function gameLoop(timestamp) {
  /* dt: 前フレームからの経過秒数 (最大0.1秒でスパイクを抑制) */
  const dt = Math.min((timestamp - state.frameTime) / 1000, 0.1);
  state.frameTime = timestamp;
  state.time += dt;

  /* 細胞質パーティクル更新 */
  if (state.hasMembrane) {
    state.cytoParticles.forEach(p => p.update(dt));
  }

  /* ATPパーティクル更新 + 補充 */
  state.atpParticles = state.atpParticles.filter(p => p.update(dt));
  if ((state.hasMitochondria || state.hasChloroplast) &&
      state.atpParticles.length < CFG.maxAtpParticles) {
    state.atpParticles.push(new Particle('atp'));
  }

  /* ステージごとの更新ロジック */
  const stg = stages[state.stage];
  if (stg && stg.update) stg.update(state.time, dt);

  /* 描画 */
  render(state.time);

  requestAnimationFrame(gameLoop);
}


/* ===================================================
 * 14. 初期化
 * =================================================== */
function init() {
  initCanvas();
  initParticles();
  initAtpParticles();
  initEvents();
  refreshEnergyUI();
  updateStageLabel();
  stages[0].init();

  state.frameTime = performance.now();
  requestAnimationFrame(gameLoop);
}

document.addEventListener('DOMContentLoaded', init);
