const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreLabel = document.getElementById("scoreLabel");
const highScoreLabel = document.getElementById("highScoreLabel");
const statusBadge = document.getElementById("statusBadge");
const pauseBadge = document.getElementById("pauseBadge");

const STORAGE_KEY = "flappy-commit-high-score";
const PIPE_LABELS = [
  "KONFLIK MERGE", "DETACHED HEAD", "REBASE GAGAL", "STASH CONFLICT", "REJECTED PUSH",
  "PERMISSION DENIED", "UNCOMMITTED CHANGES", "AUTH FAILED", "INDEX LOCKED", "REF NOT FOUND",
  "DIVERGED BRANCHES", "INVALID REMOTE", "PACKFILE CORRUPT", "NOT A GIT REPO", "SSH TIMEOUT",
  "FAST-FORWARD ONLY", "UNTRACKED FILES", "UPSTREAM MISMATCH", "CHERRY-PICK ERROR", "AMEND FAILED"
];

const game = {
  width: 0,
  height: 0,
  groundHeight: 88,
  state: "start",
  score: 0,
  highScore: Number(localStorage.getItem(STORAGE_KEY) || 0),
  pipes: [],
  particles: [],
  lastTime: 0,
  spawnTimer: 0,
  spawnInterval: 1.8,
  speed: 170,
  gravity: 980,
  flashTimer: 0,
  shakeTimer: 0,
  scanOffset: 0,
  inputLockedUntilRelease: false
};

const gitIcon = new Image();
gitIcon.src = "git.svg";

class Player {
  constructor() {
    this.width = 42;
    this.height = 42;
    this.reset();
  }

  reset() {
    this.x = game.width * 0.23;
    this.y = game.height * 0.42;
    this.velocity = 0;
    this.rotation = 0;
  }

  flap() {
    const lift = game.gravity < 0 ? 260 : -310;
    this.velocity = lift;
    audio.flap();
  }

  update(dt) {
    this.velocity += game.gravity * dt;
    this.y += this.velocity * dt;
    const targetRotation = Math.max(-0.5, Math.min(0.6, this.velocity / 450));
    this.rotation += (targetRotation - this.rotation) * Math.min(1, dt * 10);
  }

  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);

    // Removed background box per user request
    // ctx.fillStyle = "#181818";
    // ctx.fillRect(-this.width / 2, -this.height / 2, this.width, this.height);

    // Draw Git Icon from SVG
    if (gitIcon.complete) {
      ctx.save();
      // Apply white filter to the SVG (since git.svg is likely black or colored)
      ctx.filter = "brightness(0) invert(1)";
      const iconSize = 28;
      ctx.drawImage(gitIcon, -iconSize / 2, -iconSize / 2, iconSize, iconSize);
      ctx.restore();
    } else {
      // Fallback while loading
      ctx.fillStyle = "#f5f5f5";
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  getBounds() {
    // Narrower bounds for the square for fairer collision
    const padding = 4;
    return {
      left: this.x - this.width / 2 + padding,
      right: this.x + this.width / 2 - padding,
      top: this.y - this.height / 2 + padding,
      bottom: this.y + this.height / 2 - padding
    };
  }
}

class Pipe {
  constructor(x) {
    this.width = Math.max(86, game.width * 0.14);
    this.x = x;
    this.passed = false;
    this.label = PIPE_LABELS[Math.floor(Math.random() * PIPE_LABELS.length)];

    const safeTop = 90;
    const safeBottom = game.height - game.groundHeight - 90;
    const difficulty = Math.min(1, game.score / 25);
    const gap = clamp(game.height * (0.29 - difficulty * 0.05), 150, 230);
    const center = randomRange(safeTop + gap / 2, safeBottom - gap / 2);

    this.gapTop = center - gap / 2;
    this.gapBottom = center + gap / 2;
  }

  update(dt) {
    this.x -= game.speed * dt;
  }

  draw() {
    const pipeColor = "#151515";
    const edge = "#dedede";
    const labelColor = "rgba(255,255,255,0.72)";

    drawPipeSegment(this.x, 0, this.width, this.gapTop, pipeColor, edge);
    drawPipeSegment(
      this.x,
      this.gapBottom,
      this.width,
      game.height - game.groundHeight - this.gapBottom,
      pipeColor,
      edge
    );

    ctx.save();
    ctx.translate(this.x + this.width / 2, (this.gapTop + this.gapBottom) / 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
    const fontSize = Math.max(11, game.width * 0.016);
    ctx.font = `bold ${fontSize}px "Courier New", Courier, monospace`;
    const textWidth = ctx.measureText(this.label).width;
    
    // Background cap for better readability
    ctx.fillRect(-textWidth / 2 - 4, -fontSize / 2 - 2, textWidth + 8, fontSize + 4);
    
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.label, 0, 0);
    ctx.restore();
  }

  collides(bounds) {
    const overlapsX = bounds.right > this.x && bounds.left < this.x + this.width;
    if (!overlapsX) {
      return false;
    }
    return bounds.top < this.gapTop || bounds.bottom > this.gapBottom;
  }
}

class Particle {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.vx = randomRange(-220, 220);
    this.vy = randomRange(-240, 240);
    this.life = randomRange(0.28, 0.6);
    this.maxLife = this.life;
    this.size = randomRange(2, 6);
  }

  update(dt) {
    this.life -= dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vx *= 0.98;
    this.vy *= 0.98;
  }

  draw() {
    if (this.life <= 0) {
      return;
    }
    ctx.save();
    ctx.globalAlpha = this.life / this.maxLife;
    ctx.fillStyle = "#ff3355";
    ctx.fillRect(this.x, this.y, this.size, this.size);
    ctx.restore();
  }
}


const player = new Player();

const audio = {
  ctx: null,
  enabled: true,
  ensure() {
    if (!this.enabled) {
      return null;
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        this.enabled = false;
        return null;
      }
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }
    return this.ctx;
  },
  beep(freq, duration, type = "square", volume = 0.03, rampDown = true) {
    const ctx = this.ensure();
    if (!ctx) {
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = volume;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    osc.start(now);
    if (rampDown) {
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    }
    osc.stop(now + duration);
  },
  flap() {
    this.beep(520, 0.08, "square", 0.02);
  },
  hit() {
    this.beep(110, 0.28, "sawtooth", 0.05);
  },
  score() {
    this.beep(780, 0.06, "triangle", 0.025);
    setTimeout(() => this.beep(980, 0.08, "triangle", 0.02), 40);
  }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomRange(min, max) {
  return Math.random() * (max - min) + min;
}


function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function drawPipeSegment(x, y, width, height, fill, stroke) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.fillRect(x, y, width, height);
  ctx.strokeRect(x, y, width, height);

  ctx.fillStyle = "rgba(255,255,255,0.05)";
  for (let i = 0; i < width; i += 14) {
    ctx.fillRect(x + i, y, 3, height);
  }

  const capHeight = 18;
  ctx.fillStyle = "#0d0d0d";
  ctx.fillRect(x - 6, y + height - capHeight, width + 12, capHeight);
  ctx.strokeRect(x - 6, y + height - capHeight, width + 12, capHeight);
}

function wrapText(text, centerX, centerY, maxWidth, lineHeight) {
  const words = text.split(" ");
  const lines = [];
  let current = "";

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) {
    lines.push(current);
  }

  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    ctx.fillText(line, centerX, startY + index * lineHeight);
  });
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  game.width = rect.width;
  game.height = rect.height;
  game.groundHeight = Math.max(72, game.height * 0.11);
  player.reset();
  updateLabels();
}

function updateLabels() {
  scoreLabel.textContent = `Commits Pushed: ${game.score}`;
  highScoreLabel.textContent = `High Score: ${game.highScore}`;
}


function showStatus(text) {
  statusBadge.textContent = text;
  statusBadge.classList.remove("hidden");
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => statusBadge.classList.add("hidden"), 1400);
}

function spawnPipe() {
  game.pipes.push(new Pipe(game.width + 40));
}
//f
function addCrashParticles() {
  for (let i = 0; i < 24; i += 1) {
    game.particles.push(new Particle(player.x, player.y));
  }
}

function startGame() {
  game.state = "playing";
  game.score = 0;
  game.speed = 170;
  game.gravity = 980;
  game.pipes = [];
  game.particles = [];
  game.spawnTimer = 1.3; // First pipe will spawn much sooner (after 0.5s instead of 1.8s)
  game.flashTimer = 0;
  game.shakeTimer = 0;
  player.reset();
  updateLabels();
}

function gameOver() {
  game.state = "gameover";
  game.flashTimer = 0.35;
  game.shakeTimer = 0.35;
  addCrashParticles();
  audio.hit();

  if (game.score > game.highScore) {
    game.highScore = game.score;
    localStorage.setItem(STORAGE_KEY, String(game.highScore));
  }
  updateLabels();
}

function togglePause() {
  if (game.state !== "playing" && game.state !== "paused") {
    return;
  }
  game.state = game.state === "paused" ? "playing" : "paused";
  pauseBadge.classList.toggle("hidden", game.state !== "paused");
}

function handlePrimaryInput() {
  if (game.state === "start") {
    startGame();
    player.flap();
    return;
  }

  if (game.state === "gameover") {
    startGame();
    return;
  }

  if (game.state === "playing") {
    player.flap();
  }
}

function update(dt) {
  game.scanOffset += dt * 36;


  game.particles = game.particles.filter((particle) => particle.life > 0);
  game.particles.forEach((particle) => particle.update(dt));

  if (game.flashTimer > 0) {
    game.flashTimer -= dt;
  }
  if (game.shakeTimer > 0) {
    game.shakeTimer -= dt;
  }

  if (game.state !== "playing") {
    return;
  }


  game.speed = 170 + game.score * 4;
  game.spawnInterval = clamp(1.8 - game.score * 0.012, 1.15, 1.8);
  game.spawnTimer += dt;
  if (game.spawnTimer >= game.spawnInterval) {
    game.spawnTimer = 0;
    spawnPipe();
  }

  player.update(dt);
  const bounds = player.getBounds();

  if (bounds.top <= 0 || bounds.bottom >= game.height - game.groundHeight) {
    gameOver();
    return;
  }

  game.pipes.forEach((pipe) => {
    pipe.update(dt);

    if (!pipe.passed && pipe.x + pipe.width < player.x) {
      pipe.passed = true;
      game.score += 1;
      updateLabels();
      audio.score();
    }

    if (pipe.collides(bounds) && game.state === "playing") {
      gameOver();
    }
  });

  game.pipes = game.pipes.filter((pipe) => pipe.x + pipe.width > -40);
}

function drawBackground() {
  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(0, 0, game.width, game.height);

  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let x = -game.width; x < game.width * 2; x += 36) {
    const xx = x - (game.scanOffset % 36);
    ctx.beginPath();
    ctx.moveTo(xx, 0);
    ctx.lineTo(xx, game.height);
    ctx.stroke();
  }
  for (let y = 0; y < game.height; y += 26) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(game.width, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  for (let i = 0; i < 18; i += 1) {
    const offset = (game.scanOffset * (0.4 + i * 0.02) + i * 58) % (game.height + 60);
    ctx.beginPath();
    ctx.moveTo(0, offset);
    ctx.lineTo(game.width, offset - 50);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGround() {
  const y = game.height - game.groundHeight;
  ctx.fillStyle = "#111";
  ctx.fillRect(0, y, game.width, game.groundHeight);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(game.width, y);
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  for (let x = 0; x < game.width; x += 22) {
    ctx.fillRect(x, y + 12, 10, 2);
    ctx.fillRect(x + 8, y + 28, 14, 2);
  }
}


function drawCenterPanel(title, subtitle, footerLines) {
  const width = Math.min(game.width * 0.82, 560);
  const height = Math.min(game.height * 0.5, 340);
  const x = game.width / 2 - width / 2;
  const y = game.height / 2 - height / 2;

  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.84)";
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, width, height, 12);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#f5f5f5";
  ctx.font = `bold ${Math.max(24, game.width * 0.055)}px Courier New`;
  ctx.fillText(title, game.width / 2, y + 64);

  ctx.fillStyle = "#bdbdbd";
  ctx.font = `bold ${Math.max(13, game.width * 0.021)}px Courier New`;
  wrapText(subtitle, game.width / 2, y + 120, width - 54, 24);

  let lineY = y + 182;
  ctx.fillStyle = "#e8e8e8";
  ctx.font = `bold ${Math.max(12, game.width * 0.019)}px Courier New`;
  footerLines.forEach((line) => {
    wrapText(line, game.width / 2, lineY, width - 60, 22);
    lineY += 34;
  });
  ctx.restore();
}

function drawStartScreen() {
  drawCenterPanel(
    "FLAPPY COMMIT",
    "Push commits. Dodge toxic reviewers. Survive gravity bugs.",
    [
      "Press SPACE / Click / Tap to Start",
      "Space / Click / Tap = flap",
      "P = pause",
      "Gravity will randomly betray you every few seconds"
    ]
  );
}

function drawGameOverScreen() {
  const heading = game.score >= 10 ? "CONFLICT UNRESOLVED" : "BUILD FAILED";
  drawCenterPanel(
    heading,
    "Terlalu banyak konflik yang belum terselesaikan.",
    [
      `Final Commits Pushed: ${game.score}`,
      `High Score: ${game.highScore}`,
      "Press SPACE / Click / Tap to Try Again"
    ]
  );
}

function draw() {
  const shakeX = game.shakeTimer > 0 ? randomRange(-4, 4) : 0;
  const shakeY = game.shakeTimer > 0 ? randomRange(-3, 3) : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  drawBackground();
  game.pipes.forEach((pipe) => pipe.draw());
  drawGround();
  player.draw();

  game.particles.forEach((particle) => particle.draw());


  if (game.state === "start") {
    drawStartScreen();
  } else if (game.state === "gameover") {
    drawGameOverScreen();
  } else if (game.state === "paused") {
    drawCenterPanel("PAUSED", "Reviewer meeting in progress.", ["Press P to resume"]);
  }

  if (game.flashTimer > 0) {
    ctx.fillStyle = `rgba(255, 0, 34, ${game.flashTimer * 0.45})`;
    ctx.fillRect(-16, -16, game.width + 32, game.height + 32);
  }

  ctx.restore();
}

function loop(timestamp) {
  if (!game.lastTime) {
    game.lastTime = timestamp;
  }
  const dt = Math.min(0.033, (timestamp - game.lastTime) / 1000);
  game.lastTime = timestamp;

  update(dt);
  draw();
  requestAnimationFrame(loop);
}

function onPress(event) {
  if (event.type === "keydown") {
    if (event.code === "KeyP") {
      event.preventDefault();
      togglePause();
      return;
    }

    if (event.code !== "Space") {
      return;
    }
    event.preventDefault();
    if (game.inputLockedUntilRelease) {
      return;
    }
    game.inputLockedUntilRelease = true;
  } else {
    if (game.state === "paused") {
      return;
    }
  }

  handlePrimaryInput();
}

function onRelease(event) {
  if (event.type === "keyup" && event.code === "Space") {
    game.inputLockedUntilRelease = false;
  }
}

window.addEventListener("resize", resizeCanvas);
window.addEventListener("keydown", onPress, { passive: false });
window.addEventListener("keyup", onRelease);
canvas.addEventListener("pointerdown", onPress, { passive: false });
canvas.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false });

resizeCanvas();
updateLabels();
requestAnimationFrame(loop);
