// app.js — Game + Calibration panel + Detector thresholds persistence
import { AudioSDetector, DEFAULTS } from './audio.js';

// ---- Game constants ----
const GRID = 20;
const TICK_MS = 160;
const APPLE_POINTS = 5;
const GRACE_MS = 1000;
const CELL_BORDER = 0;

// ---- Canvas setup ----
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let DPR = 1;
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  DPR = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = Math.max(300, Math.floor(rect.width * DPR));
  canvas.height = Math.max(300, Math.floor(rect.width * DPR));
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

function logicalSize(){ return { w: canvas.width / DPR, h: canvas.height / DPR }; }
function cellSize(){ const {w,h} = logicalSize(); return Math.floor(Math.min(w,h) / GRID); }

// ---- State ----
const state = {
  snake: [{x: 8, y: 10}, {x:7,y:10}, {x:6,y:10}],
  dir: {x:1,y:0}, nextDir: {x:1,y:0},
  apple: {x: 14, y: 10},
  score: 0, alive: true, moving: false,
  decorations: [], mic: 'idle'
};

function makeDecorations() {
  const {w,h} = logicalSize();
  const decos = [];
  for (let i=0;i<45;i++){
    decos.push({
      kind: Math.random()<0.5?'rock':(Math.random()<0.5?'grass':'shell'),
      x: Math.random()*w, y: Math.random()*h, s: 4 + Math.random()*8, r: Math.random()*Math.PI
    });
  }
  state.decorations = decos;
}
makeDecorations();

// ---- Threshold persistence ----
const LS_KEY = 's-snake-thresholds';
function loadThresholds(){
  try{ const obj = JSON.parse(localStorage.getItem(LS_KEY)||'null'); if (obj && typeof obj==='object') return obj; }catch(e){}
  return {};
}
function saveThresholds(th){ localStorage.setItem(LS_KEY, JSON.stringify(th)); }

const initialThresholds = Object.assign({}, DEFAULTS, loadThresholds());

// ---- Audio detector ----
const micStatusEl = document.getElementById('micStatus');
const micLabel = document.getElementById('micLabel');
const detector = new AudioSDetector({
  graceMs: GRACE_MS,
  thresholds: initialThresholds,
  onState: (s)=>updateMicUI(s),
  onMetrics: (m)=>updateLiveReadout(m)
});

function updateMicUI(s) {
  state.mic = s;
  micStatusEl.classList.remove('green','yellow','red','gray');
  switch(s){
    case 'correct':      micStatusEl.classList.add('green');  micLabel.textContent='ס תקינה'; break;
    case 'interdental':  micStatusEl.classList.add('yellow'); micLabel.textContent='ס בין-שינית'; break;
    case 'noise':        micStatusEl.classList.add('red');    micLabel.textContent='רעש רקע'; break;
    case 'silence':      micStatusEl.classList.add('gray');   micLabel.textContent='שקט'; break;
    case 'mic-fail':     micStatusEl.classList.add('gray');   micLabel.textContent='כשל מיקרופון'; break;
    default:             micStatusEl.classList.add('gray');   micLabel.textContent='טרם הופעל';
  }
}

// ---- Calibration panel ----
const calBtn = document.getElementById('calBtn');
const calPanel = document.getElementById('calPanel');
const calClose = document.getElementById('calClose');
const calDefaults = document.getElementById('calDefaults');
const calSave = document.getElementById('calSave');

const fields = {
  th_hi_share: 'HI_SHARE_MIN',
  th_hi_mid: 'HI_MID_MIN',
  th_centroid: 'CENTROID_MIN_HZ',
  th_rolloff: 'ROLLOFF85_MIN_HZ',
  th_zcr: 'MIN_ZCR',
  th_peak: 'PEAKINESS_HIGH_MIN',
  th_inter_mid_share: 'INTER_MID_SHARE_MIN',
  th_inter_hi_mid_max: 'INTER_HI_MID_MAX',
  th_inter_rolloff_max: 'INTER_ROLLOFF85_MAX_HZ',
  th_inter_centroid_max: 'INTER_CENTROID_MAX_HZ',
  th_min_rms: 'MIN_RMS'
};

function openCal(){
  calPanel.classList.remove('hidden');
  // load current thresholds to UI
  const th = detector.getThresholds();
  for(const id in fields){
    const key = fields[id];
    const el = document.getElementById(id);
    el.value = th[key];
    updateValLabel(id, th[key]);
  }
}

function closeCal(){
  calPanel.classList.add('hidden');
}

function updateValLabel(id, v){
  const span = document.querySelector(`.val[data-for="${id}"]`);
  if (!span) return;
  const key = fields[id];
  if (key.includes('HZ')) span.textContent = `${Math.round(v)} Hz`;
  else if (key.includes('ZCR')) span.textContent = v.toFixed(3);
  else if (key.includes('MIN_RMS')) span.textContent = `${Math.round(v)} dB`;
  else span.textContent = `${(+v).toFixed(2)}`;
}

for (const id in fields){
  const el = document.getElementById(id);
  el.addEventListener('input', (e)=>{
    updateValLabel(id, +e.target.value);
  });
}

calBtn.addEventListener('click', openCal);
calClose.addEventListener('click', closeCal);
calPanel.addEventListener('click', (e)=>{ if (e.target === calPanel) closeCal(); });

calDefaults.addEventListener('click', ()=>{
  for (const id in fields){
    const key = fields[id];
    const el = document.getElementById(id);
    el.value = DEFAULTS[key];
    updateValLabel(id, DEFAULTS[key]);
  }
});

calSave.addEventListener('click', ()=>{
  const th = detector.getThresholds();
  for (const id in fields){
    const key = fields[id];
    const el = document.getElementById(id);
    th[key] = +el.value;
  }
  detector.setThresholds(th);
  saveThresholds(th);
  closeCal();
});

// live readout
function updateLiveReadout({centroid, rolloff85, hiShare, hiMidRatio, zcr}){
  const fmtHz = (x)=> isFinite(x) ? Math.round(x) : '—';
  const g = (id, v)=>{ const el = document.getElementById(id); if (el) el.textContent = v; };
  g('rd_centroid', fmtHz(centroid));
  g('rd_rolloff', fmtHz(rolloff85));
  g('rd_himidr', hiMidRatio ? hiMidRatio.toFixed(2) : '—');
  g('rd_hishare', hiShare ? hiShare.toFixed(2) : '—');
  g('rd_zcr', zcr ? zcr.toFixed(3) : '—');
}

// ---- UI: overlay & start ----
const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('startBtn');
const errBox = document.getElementById('errorBox');
startBtn.addEventListener('click', async () => {
  errBox.classList.add('hidden');
  try {
    await detector.start();
    overlay.style.display = 'none';
    resetGame();
    loop();
  } catch (e) {
    console.error(e);
    errBox.textContent = 'אין גישה למיקרופון. ודאו שנתתם הרשאה ושהדפדפן מעודכן (והעמוד ב-HTTPS).';
    errBox.classList.remove('hidden');
  }
});

// ---- Controls (only when moving) ----
const upBtn = document.getElementById('upBtn');
const downBtn = document.getElementById('downBtn');
const leftBtn = document.getElementById('leftBtn');
const rightBtn = document.getElementById('rightBtn');
const arrows = [upBtn,downBtn,leftBtn,rightBtn];
function setArrowsEnabled(en){ for(const b of arrows){ b.disabled = !en; } }
setArrowsEnabled(false);
function changeDir(dx,dy){
  if (dx === -state.dir.x && dy === -state.dir.y) return;
  state.nextDir = {x:dx,y:dy};
}
upBtn.addEventListener('click', ()=> state.moving && changeDir(0,-1));
downBtn.addEventListener('click', ()=> state.moving && changeDir(0, 1));
leftBtn.addEventListener('click', ()=> state.moving && changeDir(-1,0));
rightBtn.addEventListener('click',()=> state.moving && changeDir(1, 0));
window.addEventListener('keydown', (e)=>{
  if (!state.moving) return;
  switch(e.key){
    case 'ArrowUp': changeDir(0,-1); break;
    case 'ArrowDown': changeDir(0,1); break;
    case 'ArrowLeft': changeDir(-1,0); break;
    case 'ArrowRight': changeDir(1,0); break;
  }
});

// ---- Game helpers ----
function resetGame(){
  state.snake = [{x:8,y:10},{x:7,y:10},{x:6,y:10}];
  state.dir = {x:1,y:0}; state.nextDir = {x:1,y:0};
  state.apple = randomEmptyCell();
  state.score = 0; state.alive = true;
  document.getElementById('score').textContent = state.score;
}

function randomEmptyCell(){
  while(true){
    const pos = {x: Math.floor(Math.random()*GRID), y: Math.floor(Math.random()*GRID)};
    const onSnake = state.snake.some(p=>p.x===pos.x && p.y===pos.y);
    if (!onSnake) return pos;
  }
}

function tick(){
  if (!state.alive) return;
  const now = performance.now();
  const res = detector.step(now);
  state.moving = res.moving;
  setArrowsEnabled(state.moving);
  if (!state.moving) return;
  state.dir = state.nextDir;
  const head = state.snake[0];
  const nx = head.x + state.dir.x;
  const ny = head.y + state.dir.y;
  if (nx<0 || ny<0 || nx>=GRID || ny>=GRID){ state.alive = false; return; }
  if (state.snake.some((p,i)=> i>0 && p.x===nx && p.y===ny)){ state.alive = false; return; }
  state.snake.unshift({x:nx,y:ny});
  if (nx===state.apple.x && ny===state.apple.y){
    state.score += APPLE_POINTS;
    document.getElementById('score').textContent = state.score;
    state.apple = randomEmptyCell();
  } else {
    state.snake.pop();
  }
}

function drawBackground(){
  const {w,h} = logicalSize();
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle = '#f9e7c0';
  ctx.fillRect(0,0,w,h);
  const grad = ctx.createLinearGradient(0,0,w,h);
  grad.addColorStop(0, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0.04)');
  ctx.fillStyle = grad; ctx.fillRect(0,0,w,h);
  const cs = cellSize();
  for (const d of state.decorations){
    ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.r);
    if (d.kind==='rock'){
      ctx.fillStyle = '#cbb49b'; ctx.beginPath(); ctx.ellipse(0,0, d.s*1.2, d.s*0.9, 0, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.beginPath(); ctx.ellipse(d.s*0.3, -d.s*0.2, d.s*0.6, d.s*0.4, 0, 0, Math.PI*2); ctx.fill();
    } else if (d.kind==='grass'){
      ctx.strokeStyle = '#7bb661'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0,d.s); ctx.quadraticCurveTo(-d.s*0.4, -d.s*0.2, 0, -d.s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0,d.s); ctx.quadraticCurveTo(d.s*0.4, -d.s*0.1, d.s*0.3, -d.s*0.8); ctx.stroke();
    } else {
      ctx.fillStyle = '#f4c8b8';
      ctx.beginPath(); ctx.moveTo(-d.s, 0); ctx.quadraticCurveTo(0, -d.s*0.9, d.s, 0); ctx.quadraticCurveTo(0, d.s*0.6, -d.s, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.10)'; ctx.beginPath(); ctx.arc(0,0, d.s*0.45, 0, Math.PI); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.06)'; ctx.lineWidth = 1;
  for (let i=1;i<GRID;i++){ ctx.beginPath(); ctx.moveTo(i*cs,0); ctx.lineTo(i*cs,h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0,i*cs); ctx.lineTo(w,i*cs); ctx.stroke(); }
}

function drawSnake(){
  const cs = cellSize();
  let color = '#19a463'; if (state.mic!=='correct') color = '#90959b';
  ctx.fillStyle = color;
  for (let i=0;i<state.snake.length;i++){
    const p = state.snake[i]; const x = p.x * cs, y = p.y * cs; const r = Math.floor(cs*0.18);
    roundRect(ctx, x+CELL_BORDER, y+CELL_BORDER, cs-CELL_BORDER*2, cs-CELL_BORDER*2, r);
    ctx.fill();
  }
  const head = state.snake[0]; const hx = head.x * cs + cs/2; const hy = head.y * cs + cs/2;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx-6, hy-6, 5, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx+6, hy-6, 5, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(hx-6, hy-6, 2, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx+6, hy-6, 2, 0, Math.PI*2); ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x+r, y); ctx.arcTo(x+w, y,   x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x,   y+h, r); ctx.arcTo(x,   y+h, x,   y,   r);
  ctx.arcTo(x,   y,   x+w, y,   r); ctx.closePath();
}

function drawApple(){
  const cs = cellSize();
  const x = state.apple.x * cs; const y = state.apple.y * cs;
  ctx.save(); ctx.translate(x + cs/2, y + cs/2); ctx.scale(1, 0.95);
  ctx.fillStyle = '#e23e57'; ctx.beginPath(); ctx.arc(-8, 0, 10, 0, Math.PI*2); ctx.arc(8, 0, 10, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-18, 0); ctx.quadraticCurveTo(0, 20, 18, 0); ctx.fill();
  ctx.fillStyle = '#19a463'; ctx.beginPath(); ctx.ellipse(6, -14, 8, 4, 0.6, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = '#8b5a2b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, -20); ctx.stroke();
  ctx.restore();
}

function drawGameOver(){
  if (state.alive) return;
  const {w,h} = logicalSize();
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0,0,w,h);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 36px Heebo, Arial'; ctx.textAlign = 'center';
  ctx.fillText('סוף המשחק!', w/2, h/2 - 10);
  ctx.font = '20px Heebo, Arial'; ctx.fillText('לחצו התחלה מחדש', w/2, h/2 + 24);
  ctx.restore();
}

// ---- Main loop ----
let lastTick = 0;
function loop(){
  requestAnimationFrame(loop);
  const now = performance.now();
  if (now - lastTick >= TICK_MS){ tick(); lastTick = now; }
  drawBackground(); drawApple(); drawSnake(); drawGameOver();
}

canvas.addEventListener('click', ()=>{ if (!state.alive){ resetGame(); } });
