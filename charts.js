/* ==========================================================================
   charts.js
   Простые диаграммы на <canvas> без сторонних библиотек.
   Работают полностью офлайн.
   ========================================================================== */

/** Подбирает цвет темы (для подписей/сетки) в зависимости от текущей темы */
function chartTextColor() {
  return document.documentElement.classList.contains('dark') ? '#E6E1E9' : '#1D1B20';
}
function chartGridColor() {
  return document.documentElement.classList.contains('dark') ? 'rgba(230,225,233,0.12)' : 'rgba(29,27,32,0.10)';
}

/** Готовит canvas под реальное разрешение экрана (чёткость на Retina/телефонах) */
function prepareCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || canvas.parentElement.clientWidth || 300;
  const height = rect.height || canvas.clientHeight || 220;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

/* ==========================================================================
   Круговая диаграмма (Pie chart)
   data: [{ label, value, color }]
   ========================================================================== */
function drawPieChart(canvas, data) {
  const { ctx, width, height } = prepareCanvas(canvas);
  ctx.clearRect(0, 0, width, height);

  const total = data.reduce((sum, d) => sum + d.value, 0);
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 8;

  if (total <= 0) {
    ctx.fillStyle = chartTextColor();
    ctx.font = '14px Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Нет данных', cx, cy);
    return;
  }

  let startAngle = -Math.PI / 2;
  data.forEach((slice) => {
    const sliceAngle = (slice.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, startAngle + sliceAngle);
    ctx.closePath();
    ctx.fillStyle = slice.color;
    ctx.fill();
    startAngle += sliceAngle;
  });

  // Дырка в центре (пончик) для более современного вида
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--surface-color') || (document.documentElement.classList.contains('dark') ? '#141218' : '#FFFBFE');
  ctx.fill();
}

/* ==========================================================================
   Линейный график (Line chart)
   points: [{ label, value }]
   ========================================================================== */
function drawLineChart(canvas, points, options = {}) {
  const { ctx, width, height } = prepareCanvas(canvas);
  ctx.clearRect(0, 0, width, height);

  const padding = { top: 16, right: 12, bottom: 26, left: 40 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  if (!points || points.length === 0) {
    ctx.fillStyle = chartTextColor();
    ctx.font = '14px Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Нет данных', width / 2, height / 2);
    return;
  }

  const values = points.map((p) => p.value);
  const maxVal = Math.max(...values, options.minMax || 0) * 1.15 || 1;
  const minVal = Math.min(0, ...values);

  const xStep = points.length > 1 ? chartW / (points.length - 1) : 0;
  const yScale = (v) => padding.top + chartH - ((v - minVal) / (maxVal - minVal || 1)) * chartH;
  const xPos = (i) => padding.left + xStep * i;

  // Сетка (горизонтальные линии)
  ctx.strokeStyle = chartGridColor();
  ctx.lineWidth = 1;
  const gridLines = 4;
  for (let i = 0; i <= gridLines; i++) {
    const y = padding.top + (chartH / gridLines) * i;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();

    const val = maxVal - ((maxVal - minVal) / gridLines) * i;
    ctx.fillStyle = chartTextColor();
    ctx.font = '10px Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(val), padding.left - 6, y + 3);
  }

  // Линия
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = xPos(i);
    const y = yScale(p.value);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = options.color || '#6750A4';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Заливка под линией
  ctx.lineTo(xPos(points.length - 1), padding.top + chartH);
  ctx.lineTo(xPos(0), padding.top + chartH);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + chartH);
  gradient.addColorStop(0, (options.color || '#6750A4') + '55');
  gradient.addColorStop(1, (options.color || '#6750A4') + '00');
  ctx.fillStyle = gradient;
  ctx.fill();

  // Точки + подписи по X
  points.forEach((p, i) => {
    const x = xPos(i);
    const y = yScale(p.value);
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = options.color || '#6750A4';
    ctx.fill();

    if (points.length <= 12 || i % Math.ceil(points.length / 8) === 0) {
      ctx.fillStyle = chartTextColor();
      ctx.font = '10px Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.label, x, height - 8);
    }
  });
}

/* ==========================================================================
   Столбчатая диаграмма (Bar chart)
   bars: [{ label, value, color }]
   ========================================================================== */
function drawBarChart(canvas, bars, options = {}) {
  const { ctx, width, height } = prepareCanvas(canvas);
  ctx.clearRect(0, 0, width, height);

  const padding = { top: 16, right: 12, bottom: 26, left: 34 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  if (!bars || bars.length === 0) {
    ctx.fillStyle = chartTextColor();
    ctx.font = '14px Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Нет данных', width / 2, height / 2);
    return;
  }

  const maxVal = Math.max(...bars.map((b) => b.value), 1) * 1.15;
  const gap = 8;
  const barWidth = (chartW - gap * (bars.length - 1)) / bars.length;

  bars.forEach((b, i) => {
    const barH = (b.value / maxVal) * chartH;
    const x = padding.left + i * (barWidth + gap);
    const y = padding.top + chartH - barH;

    const radius = Math.min(6, barWidth / 2);
    ctx.beginPath();
    ctx.moveTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.lineTo(x + barWidth - radius, y);
    ctx.arcTo(x + barWidth, y, x + barWidth, y + radius, radius);
    ctx.lineTo(x + barWidth, y + barH);
    ctx.lineTo(x, y + barH);
    ctx.closePath();
    ctx.fillStyle = b.color || options.color || '#6750A4';
    ctx.fill();

    ctx.fillStyle = chartTextColor();
    ctx.font = '10px Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(b.label, x + barWidth / 2, height - 8);
  });
}

/* ==========================================================================
   Кольцо прогресса (Progress ring) — для процента выполнения привычки/цели
   ========================================================================== */
function drawProgressRing(canvas, percent, color = '#6750A4') {
  const { ctx, width, height } = prepareCanvas(canvas);
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 6;

  // Фоновое кольцо
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = chartGridColor();
  ctx.lineWidth = 7;
  ctx.stroke();

  // Прогресс
  const angle = (Math.min(percent, 100) / 100) * Math.PI * 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + angle);
  ctx.strokeStyle = color;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.fillStyle = chartTextColor();
  ctx.font = 'bold 15px Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(percent)}%`, cx, cy);
  ctx.textBaseline = 'alphabetic';
}
