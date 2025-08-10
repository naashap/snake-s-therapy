// app.js — Game + UI + audio glue
import { AudioSDetector } from './audio.js';

// ---- Game constants ----
const GRID = 20;                 // 20x20 cells => "size 1/20 of board"
const TICK_MS = 160;             // constant speed (lower = faster). game ticks only when moving
const APPLE_POINTS = 5;
const GRACE_MS = 1000;           // up to 1s tolerance after correct /s/
const CELL_BORDER = 0;           // 0 for clean look

// ---- Canvas setup ----
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// Scale for HiDPI
function resizeCanvas() {
  const dpr = Math.max(1, Math.floor(window.devicePixelRatio || 1));
  const size = Math.min(canvas.clientWidth, canvas.clientHeight);
  canvas.width = 600 * dpr;
  canvas.height = 600 * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

const cellSize = () => Math.floor(Math.min(canvas.width, canvas.height) / GRID);

// ---- State ----
const state = {
  snake: [{x: 8, y: 10}, {x:7,y:10}, {x:6,y:10}], // start length 3
  dir: {x:1,y:0},    // moving right initially
  nextDir: {x:1,y:0},
  apple: {x: 14, y: 10},
  score: 0,
  alive: true,
  moving: false,
  decorations: [],
  mic: 'idle' // for UI coloring
};

// Pre-generate desert decorations so they don't flicker
function makeDecorations() {
  const decos = [];
  const count = 45;
  for (let i=0;i<count;i++){
    decos.push({
      kind: Math.random()<0.5?'rock':(Math.random()<0.5?'grass':'shell'),
      x: Math.random()*canvas.width/ctx.getTransform().a,
      y: Math.random()*canvas.height/ctx.getTransform().d,
      s: 4 + Math.random()*8,
      r: Math.random()*Math.PI
    });
  }
  state.decorations = decos;
}
makeDecorations();

// ---- Audio ----
const micStatusEl = document.getElementById('micStatus');
const micLabel = document.getElementById('micLabel');

const detector = new AudioSDetector({
  graceMs: GRACE_MS,
  onState: (s) => updateMicUI(s)
});

function updateMicUI(s) {
  state.mic = s;
  micStatusEl.classList.remove('green','yellow','red','gray');
  switch(s){
    case 'correct':
      micStatusEl.classList.add('green'); micLabel.textContent='ס תקינה'; break;
    case 'interdental':
      micStatusEl.classList.add('yellow'); micLabel.textContent='ס בין‑שינית'; break;
    case 'noise':
      micStatusEl.classList.add('red'); micLabel.textContent='רעש רקע'; break;
    case 'silence':
      micStatusEl.classList.add('gray'); micLabel.textContent='שקט'; break;
    case 'mic-fail':
      micStatusEl.classList.add('gray'); micLabel.textContent='כשל מיקרופון'; break;
    default:
      micStatusEl.classList.add('gray'); micLabel.textContent='טרם הופעל';
  }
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
    errBox.textContent = 'אין גישה למיקרופון. ודאו שנתתם הרשאה ושהדפדפן מעודכן.';
    errBox.classList.remove('hidden');
  }
});

// ---- Controls (buttons only work while moving) ----
const upBtn = document.getElementById('upBtn');
const downBtn = document.getElementById('downBtn');
const leftBtn = document.getElementById('leftBtn');
const rightBtn = document.getElementById('rightBtn');
const arrows = [upBtn,downBtn,leftBtn,rightBtn];

function setArrowsEnabled(en){
  for(const b of arrows){ b.disabled = !en; }
}
setArrowsEnabled(false);

function changeDir(dx,dy){
  // disallow reverse
  if (dx === -state.dir.x && dy === -state.dir.y) return;
  state.nextDir = {x:dx,y:dy};
}
upBtn.addEventListener('click', ()=> state.moving && changeDir(0,-1));
downBtn.addEventListener('click', ()=> state.moving && changeDir(0, 1));
leftBtn.addEventListener('click', ()=> state.moving && changeDir(-1,0));
rightBtn.addEventListener('click',()=> state.moving && changeDir(1, 0));

// Keyboard optional (still constrained by moving)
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
  state.dir = {x:1,y:0};
  state.nextDir = {x:1,y:0};
  state.apple = randomEmptyCell();
  state.score = 0;
  state.alive = true;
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

  if (!state.moving) return; // snake only advances when moving

  // apply queued direction when moving
  state.dir = state.nextDir;

  const head = state.snake[0];
  const nx = head.x + state.dir.x;
  const ny = head.y + state.dir.y;

  // wall collision (no wrap)
  if (nx<0 || ny<0 || nx>=GRID || ny>=GRID){
    state.alive = false;
    return;
  }

  // self collision
  if (state.snake.some((p,i)=> i>0 && p.x===nx && p.y===ny)){
    state.alive = false;
    return;
  }

  // move
  state.snake.unshift({x:nx,y:ny});

  // apple?
  if (nx===state.apple.x && ny===state.apple.y){
    state.score += APPLE_POINTS;
    document.getElementById('score').textContent = state.score;
    state.apple = randomEmptyCell();
  }else{
    state.snake.pop();
  }
}

function drawBackground(){
  const w = canvas.width, h = canvas.height;
  // Sand base
  ctx.fillStyle = '#f9e7c0';
  ctx.fillRect(0,0,w,h);

  // Subtle dunes
  const grad = ctx.createLinearGradient(0,0,w,h);
  grad.addColorStop(0, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0.04)');
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,w,h);

  // Decorations
  for (const d of state.decorations){
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.r);
    if (d.kind==='rock'){
      ctx.fillStyle = '#cbb49b';
      ctx.beginPath();
      ctx.ellipse(0,0, d.s*1.2, d.s*0.9, 0, 0, Math.PI*2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.beginPath();
      ctx.ellipse(d.s*0.3, -d.s*0.2, d.s*0.6, d.s*0.4, 0, 0, Math.PI*2);
      ctx.fill();
    } else if (d.kind==='grass'){
      ctx.strokeStyle = '#7bb661';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0,d.s);
      ctx.quadraticCurveTo(-d.s*0.4, -d.s*0.2, 0, -d.s);
      ctx.moveTo(0,d.s);
      ctx.quadraticCurveTo(d.s*0.4, -d.s*0.1, d.s*0.3, -d.s*0.8);
      ctx.stroke();
    } else { // shell
      ctx.fillStyle = '#f4c8b8';
      ctx.beginPath();
      ctx.moveTo(-d.s, 0);
      ctx.quadraticCurveTo(0, -d.s*0.9, d.s, 0);
      ctx.quadraticCurveTo(0, d.s*0.6, -d.s, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.10)';
      ctx.beginPath();
      ctx.arc(0,0, d.s*0.45, 0, Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Grid (optional subtle)
  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = 1;
  const cs = cellSize();
  for (let i=1;i<GRID;i++){
    ctx.beginPath();
    ctx.moveTo(i*cs,0); ctx.lineTo(i*cs,h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0,i*cs); ctx.lineTo(w,i*cs);
    ctx.stroke();
  }
}

function drawSnake(){
  const cs = cellSize();
  // Color depends on mic state: green when 'correct', gray when interdental or silence/mic-fail
  let color = '#19a463';
  if (state.mic==='interdental') color = '#90959b';
  if (state.mic==='noise') color = '#90959b';
  if (state.mic==='silence' || state.mic==='mic-fail') color = '#90959b';

  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  for (let i=0;i<state.snake.length;i++){
    const p = state.snake[i];
    const x = p.x * cs, y = p.y * cs;
    const r = Math.floor(cs*0.18);
    // rounded rect cell
    roundRect(ctx, x+CELL_BORDER, y+CELL_BORDER, cs-CELL_BORDER*2, cs-CELL_BORDER*2, r);
    ctx.fill();
  }

  // Eyes for the head (fun!)
  const head = state.snake[0];
  const hx = head.x * cs + cs/2;
  const hy = head.y * cs + cs/2;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(hx-6, hy-6, 5, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx+6, hy-6, 5, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#333';
  ctx.beginPath(); ctx.arc(hx-6, hy-6, 2, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(hx+6, hy-6, 2, 0, Math.PI*2); ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y,   x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x,   y+h, r);
  ctx.arcTo(x,   y+h, x,   y,   r);
  ctx.arcTo(x,   y,   x+w, y,   r);
  ctx.closePath();
}

function drawApple(){
  const cs = cellSize();
  const x = state.apple.x * cs;
  const y = state.apple.y * cs;

  // Apple
  ctx.save();
  ctx.translate(x + cs/2, y + cs/2);
  ctx.scale(1, 0.95);
  ctx.fillStyle = '#e23e57';
  ctx.beginPath();
  ctx.arc(-8, 0, 10, 0, Math.PI*2);
  ctx.arc(8, 0, 10, 0, Math.PI*2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-18, 0); ctx.quadraticCurveTo(0, 20, 18, 0);
  ctx.fill();

  // leaf
  ctx.fillStyle = '#19a463';
  ctx.beginPath();
  ctx.ellipse(6, -14, 8, 4, 0.6, 0, Math.PI*2);
  ctx.fill();

  // stem
  ctx.strokeStyle = '#8b5a2b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -12); ctx.lineTo(0, -20);
  ctx.stroke();
  ctx.restore();
}

function drawGameOver(){
  if (state.alive) return;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0,0,canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 36px Heebo, Arial';
  ctx.textAlign = 'center';
  ctx.fillText('סוף המשחק!', canvas.width/2, canvas.height/2 - 10);
  ctx.font = '20px Heebo, Arial';
  ctx.fillText('לחצו התחלה מחדש', canvas.width/2, canvas.height/2 + 24);
  ctx.restore();
}

// ---- Main loop ----
let lastTick = 0;
function loop(ts){
  requestAnimationFrame(loop);
  const now = performance.now();
  if (now - lastTick >= TICK_MS){
    tick();
    lastTick = now;
  }
  // Draw
  drawBackground();
  drawApple();
  drawSnake();
  drawGameOver();
}
 
// ---- Utility: restart on click when dead ----
canvas.addEventListener('click', ()=>{
  if (!state.alive){
    resetGame();
  }
});
