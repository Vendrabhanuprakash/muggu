import {HandStyle} from '../types/muggu';

export interface HandDrawOptions {
  style: HandStyle;
  scale: number;
  liftAmount: number; // 0 (touching surface) to 1 (lifted moving between strokes)
  pencilLabel: string;
  customHandImage?: HTMLImageElement | null;
}

export function drawAnimatedHand(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  opts: HandDrawOptions
) {
  if (opts.style === 'none') return;

  if (opts.style === 'custom' && opts.customHandImage) {
    ctx.save();
    const liftX = opts.liftAmount * 10;
    const liftY = -opts.liftAmount * 14;
    ctx.translate(tipX + liftX, tipY + liftY);
    const s = opts.scale * (1 + opts.liftAmount * 0.03);
    ctx.scale(s, s);
    ctx.shadowColor = `rgba(0,0,0,${0.38 - opts.liftAmount * 0.14})`;
    ctx.shadowBlur = 14 + opts.liftAmount * 14;
    ctx.shadowOffsetX = 10 + opts.liftAmount * 10;
    ctx.shadowOffsetY = 14 + opts.liftAmount * 14;
    const targetW = 340;
    const targetH = (opts.customHandImage.height / Math.max(1, opts.customHandImage.width)) * targetW;
    // Align bottom-left pencil tip corner near (0,0)
    ctx.drawImage(opts.customHandImage, -14, -targetH * 0.56, targetW, targetH);
    ctx.restore();
    return;
  }

  if (opts.style === 'powder') {
    drawPowderPinchHand(ctx, tipX, tipY, opts);
    return;
  }

  drawHandWithYellowPencil(ctx, tipX, tipY, opts);
}

function drawHandWithYellowPencil(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  opts: HandDrawOptions
) {
  ctx.save();
  const liftX = opts.liftAmount * 9;
  const liftY = -opts.liftAmount * 14;
  ctx.translate(tipX + liftX, tipY + liftY);

  const scale = opts.scale * (1 + opts.liftAmount * 0.035);
  ctx.scale(scale, scale);

  // Soft cast shadow onto the floor
  ctx.save();
  const shadowAlpha = 0.42 - opts.liftAmount * 0.15;
  const shadowOffset = 14 + opts.liftAmount * 16;
  ctx.fillStyle = `rgba(12, 4, 2, ${shadowAlpha})`;
  ctx.filter = `blur(${10 + opts.liftAmount * 8}px)`;
  ctx.beginPath();
  ctx.ellipse(160 + shadowOffset * 0.5, 48 + shadowOffset, 155, 62, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(90 + shadowOffset * 0.4, -18 + shadowOffset * 0.8, 95, 22, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- LAYER 1: Curled under-fingers (middle, ring, pinky) behind pencil ---
  ctx.save();
  const underSkin = ctx.createLinearGradient(40, 10, 140, 80);
  underSkin.addColorStop(0, '#d89b72');
  underSkin.addColorStop(0.55, '#c27e54');
  underSkin.addColorStop(1, '#a15e38');
  ctx.fillStyle = underSkin;

  // Middle finger tucked beneath pencil collar
  ctx.beginPath();
  ctx.moveTo(42, 8);
  ctx.quadraticCurveTo(68, 34, 118, 42);
  ctx.quadraticCurveTo(132, 24, 108, 6);
  ctx.closePath();
  ctx.fill();

  // Ring & pinky fold shadow
  ctx.fillStyle = '#b46f46';
  ctx.beginPath();
  ctx.ellipse(108, 46, 36, 17, 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#9c5833';
  ctx.beginPath();
  ctx.ellipse(128, 62, 28, 13, 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- LAYER 2: Hexagonal Yellow Wooden Pencil (tip right at 0,0) ---
  ctx.save();
  ctx.rotate(-0.36); // Pencil angled ~ -20.6 degrees up-right

  // Sharpened white chalk/pencil tip right at (0,0)
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(14, -3.3);
  ctx.lineTo(14, 3.3);
  ctx.closePath();
  ctx.fill();

  // Sharpened cedar wood cone
  const woodGrad = ctx.createLinearGradient(12, -8, 12, 8);
  woodGrad.addColorStop(0, '#f3c99b');
  woodGrad.addColorStop(0.55, '#dfa46c');
  woodGrad.addColorStop(1, '#b67844');
  ctx.fillStyle = woodGrad;
  ctx.beginPath();
  ctx.moveTo(12, -2.8);
  ctx.lineTo(44, -8.8);
  ctx.lineTo(44, 8.8);
  ctx.lineTo(12, 2.8);
  ctx.closePath();
  ctx.fill();

  // Jagged wood collar edge
  ctx.fillStyle = '#d48d1d';
  ctx.beginPath();
  ctx.moveTo(42, -9);
  ctx.lineTo(48, -5);
  ctx.lineTo(44, 0);
  ctx.lineTo(48, 5);
  ctx.lineTo(42, 9);
  ctx.lineTo(44, 8.8);
  ctx.lineTo(44, -8.8);
  ctx.closePath();
  ctx.fill();

  // Hexagonal yellow pencil shaft (3 shaded bevel planes)
  const shaftStart = 44;
  const shaftEnd = 336;
  // Top bright facet
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(shaftStart, -9, shaftEnd - shaftStart, 5.5);
  // Middle primary facet
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(shaftStart, -3.5, shaftEnd - shaftStart, 7);
  // Bottom shaded facet
  ctx.fillStyle = '#d97706';
  ctx.fillRect(shaftStart, 3.5, shaftEnd - shaftStart, 5.5);

  // Crisp subtle specular edge along facet seams
  ctx.fillStyle = 'rgba(255, 248, 220, 0.35)';
  ctx.fillRect(shaftStart, -4, shaftEnd - shaftStart, 1);

  // Brass end cap
  const capGrad = ctx.createLinearGradient(shaftEnd, -9, shaftEnd, 9);
  capGrad.addColorStop(0, '#92400e');
  capGrad.addColorStop(0.45, '#fde68a');
  capGrad.addColorStop(1, '#78350f');
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.roundRect(shaftEnd - 2, -9, 10, 18, [0, 3, 3, 0]);
  ctx.fill();

  // Channel name along pencil barrel (between thumb & end)
  const labelText = opts.pencilLabel.trim();
  if (labelText) {
    ctx.save();
    ctx.fillStyle = '#2b1605';
    ctx.font = 'italic 600 10.5px "Satisfy", Georgia, cursive';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, 245, 0.5, 130);
    ctx.restore();
  }

  ctx.restore();

  // --- LAYER 3: Back of Hand, Wrist, & Forearm ---
  ctx.save();
  const handGrad = ctx.createLinearGradient(50, -35, 360, 210);
  handGrad.addColorStop(0, '#f4c7a4');
  handGrad.addColorStop(0.35, '#eab38b');
  handGrad.addColorStop(0.75, '#dc9b70');
  handGrad.addColorStop(1, '#c88358');

  ctx.fillStyle = handGrad;
  ctx.beginPath();
  // Top ridge from knuckle across back of hand to wrist
  ctx.moveTo(88, -62);
  ctx.bezierCurveTo(145, -86, 205, -72, 248, -22);
  ctx.bezierCurveTo(295, 34, 345, 92, 415, 148);
  ctx.lineTo(355, 232);
  // Bottom palm & wrist contour
  ctx.bezierCurveTo(285, 162, 235, 128, 178, 102);
  ctx.bezierCurveTo(135, 84, 94, 68, 78, 40);
  ctx.bezierCurveTo(64, 15, 62, -40, 88, -62);
  ctx.closePath();
  ctx.fill();

  // Subtle warm knuckle/tendon depth on back of hand
  const palmShade = ctx.createRadialGradient(175, 18, 12, 185, 22, 95);
  palmShade.addColorStop(0, 'rgba(255, 236, 220, 0.25)');
  palmShade.addColorStop(1, 'rgba(155, 84, 46, 0.18)');
  ctx.fillStyle = palmShade;
  ctx.fill();
  ctx.restore();

  // --- LAYER 4: Index Finger arching cleanly over the pencil ---
  ctx.save();
  const idxGrad = ctx.createLinearGradient(16, -24, 145, -75);
  idxGrad.addColorStop(0, '#f5c9a7');
  idxGrad.addColorStop(0.55, '#e8ae84');
  idxGrad.addColorStop(1, '#d8986d');
  ctx.fillStyle = idxGrad;

  ctx.beginPath();
  ctx.moveTo(22, -24);
  ctx.bezierCurveTo(38, -46, 74, -76, 128, -78);
  ctx.bezierCurveTo(162, -78, 178, -56, 152, -38);
  ctx.bezierCurveTo(118, -32, 74, -22, 42, -10);
  ctx.bezierCurveTo(26, -6, 14, -14, 22, -24);
  ctx.closePath();
  ctx.fill();

  // Soft knuckle fold line on index finger
  ctx.strokeStyle = 'rgba(150, 78, 42, 0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(86, -62);
  ctx.quadraticCurveTo(96, -54, 98, -46);
  ctx.stroke();

  // Index fingernail highlight
  ctx.fillStyle = 'rgba(255, 244, 236, 0.65)';
  ctx.beginPath();
  ctx.ellipse(27, -20, 7, 4, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- LAYER 5: Thumb gripping front of pencil ---
  ctx.save();
  const thumbGrad = ctx.createLinearGradient(34, -8, 155, 72);
  thumbGrad.addColorStop(0, '#f7cdb0');
  thumbGrad.addColorStop(0.5, '#e8ad83');
  thumbGrad.addColorStop(1, '#cf8e62');
  ctx.fillStyle = thumbGrad;

  ctx.beginPath();
  ctx.moveTo(35, -3);
  ctx.bezierCurveTo(46, -15, 76, -10, 108, 4);
  ctx.bezierCurveTo(142, 20, 175, 42, 182, 74);
  ctx.bezierCurveTo(166, 90, 128, 80, 96, 56);
  ctx.bezierCurveTo(64, 34, 42, 18, 35, 6);
  ctx.closePath();
  ctx.fill();

  // Subtle shadow under thumb crease
  ctx.strokeStyle = 'rgba(135, 65, 32, 0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, 10);
  ctx.bezierCurveTo(75, 36, 114, 62, 152, 74);
  ctx.stroke();

  // Thumb nail
  ctx.fillStyle = '#fceee5';
  ctx.beginPath();
  ctx.ellipse(46, -2, 8.5, 4.8, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 125, 92, 0.4)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  // --- LAYER 6: Traditional Red & Gold Embroidered Bangles on Wrist ---
  ctx.save();
  const bangleSpecs = [
    {offset: 0, color: '#b91c1c', width: 9.5, goldDots: true},
    {offset: 11, color: '#eab308', width: 4.5, goldDots: false},
    {offset: 18, color: '#dc2626', width: 10.5, goldDots: true},
    {offset: 30, color: '#f59e0b', width: 4.5, goldDots: false},
    {offset: 37, color: '#991b1b', width: 9.0, goldDots: true},
  ];

  bangleSpecs.forEach((b) => {
    const x1 = 248 + b.offset * 0.72;
    const y1 = -24 + b.offset * 0.56;
    const x2 = 190 + b.offset * 0.72;
    const y2 = 104 + b.offset * 0.56;
    const cx = 236 + b.offset * 0.72;
    const cy = 48 + b.offset * 0.56;

    // Bangle body
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();

    // Specular shine
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1 - 1, y1 + 4);
    ctx.quadraticCurveTo(cx - 1, cy + 2, x2 + 2, y2 - 4);
    ctx.stroke();

    // Gold bead embroidery along red bangles
    if (b.goldDots) {
      ctx.fillStyle = '#fde047';
      for (let t = 0.12; t <= 0.88; t += 0.15) {
        const omt = 1 - t;
        const gx = omt * omt * x1 + 2 * omt * t * cx + t * t * x2;
        const gy = omt * omt * y1 + 2 * omt * t * cy + t * t * y2;
        ctx.beginPath();
        ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  ctx.restore();

  ctx.restore();
}

function drawPowderPinchHand(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  opts: HandDrawOptions
) {
  ctx.save();
  const liftX = opts.liftAmount * 8;
  const liftY = -opts.liftAmount * 12;
  ctx.translate(tipX + liftX, tipY + liftY);
  const scale = opts.scale * 1.15 * (1 + opts.liftAmount * 0.03);
  ctx.scale(scale, scale);
  ctx.rotate(-0.42);

  // Soft shadow
  ctx.fillStyle = `rgba(0, 0, 0, ${0.34 - opts.liftAmount * 0.12})`;
  ctx.beginPath();
  ctx.ellipse(65, -26, 72, 32, -0.2, 0, Math.PI * 2);
  ctx.fill();

  const skinGrad = ctx.createLinearGradient(0, 0, 170, -130);
  skinGrad.addColorStop(0, '#e5aa7d');
  skinGrad.addColorStop(0.5, '#cd8d5e');
  skinGrad.addColorStop(1, '#ad6b3e');

  // Forearm & wrist
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  ctx.moveTo(16, -10);
  ctx.quadraticCurveTo(68, -50, 210, -145);
  ctx.lineTo(245, -92);
  ctx.quadraticCurveTo(105, -8, 44, 22);
  ctx.closePath();
  ctx.fill();

  // Traditional bangles
  const bangleColors = ['#dc2626', '#eab308', '#15803d', '#eab308', '#b91c1c'];
  bangleColors.forEach((col, idx) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(78 + idx * 6.5, -56 + idx * 4);
    ctx.lineTo(106 + idx * 6.5, -18 + idx * 4);
    ctx.stroke();
  });

  // Curled fingers
  ctx.fillStyle = '#c48354';
  ctx.beginPath();
  ctx.ellipse(32, 14, 18, 9, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(42, 22, 16, 8, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Index & thumb pinch
  ctx.fillStyle = '#eab388';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(22, -20, 58, -28);
  ctx.quadraticCurveTo(52, -8, 16, 4);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#da9a6c';
  ctx.beginPath();
  ctx.moveTo(2, 2);
  ctx.quadraticCurveTo(26, 14, 56, 3);
  ctx.quadraticCurveTo(46, -10, 14, -2);
  ctx.closePath();
  ctx.fill();

  // Pinch of white rice powder
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
