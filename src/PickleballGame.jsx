import { useEffect, useRef } from 'react'

const W = 320
const H = 200
const VPX = W / 2

// Court screen bounds — far baseline is VISIBLE, not a vanishing point
const CRT = {
  nearY:  192,  // y of player's baseline (bottom of court)
  farY:   70,   // y of opponent's baseline (top of court, visible)
  nearHW: 148,  // court half-width at near baseline
  farHW:  40,   // court half-width at far baseline
}
const HORIZON_Y = 56  // sky/background boundary, above the far baseline

// Real pickleball court: 44ft total, 7ft kitchen from net = 15ft from baseline
const Z_KIT_NEAR = 15 / 44  // 0.341
const Z_NET = 0.5
const Z_KIT_FAR = 29 / 44   // 0.659

const STARS = [
  [22,8],[85,20],[155,5],[205,28],[272,12],[308,6],
  [48,38],[118,32],[245,42],[170,18],[62,14],[290,35],[10,25],
]

// --- Audio (Web Audio API, no files needed) ---
let audioCtx = null
function getCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)()
  return audioCtx
}
function tone(freq, endFreq, dur, vol = 0.13, type = 'square') {
  try {
    const ac = getCtx()
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.connect(gain); gain.connect(ac.destination)
    osc.type = type
    osc.frequency.setValueAtTime(freq, ac.currentTime)
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, ac.currentTime + dur)
    gain.gain.setValueAtTime(vol, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur)
    osc.start(ac.currentTime)
    osc.stop(ac.currentTime + dur + 0.01)
  } catch (_) {}
}
function sfxHit()     { tone(750, 420, 0.06, 0.12) }
function sfxOppHit()  { tone(520, 320, 0.06, 0.07) }
function sfxBounce()  { tone(180, 120, 0.04, 0.06, 'sine') }
function sfxPointWin() {
  tone(440, 440, 0.08, 0.1)
  setTimeout(() => tone(550, 550, 0.08, 0.1), 100)
  setTimeout(() => tone(660, 660, 0.11, 0.1), 200)
}
function sfxPointLose() {
  tone(320, 220, 0.14, 0.1)
  setTimeout(() => tone(220, 160, 0.18, 0.08), 150)
}
function sfxWin() {
  [440, 550, 660, 880].forEach((f, i) =>
    setTimeout(() => tone(f, f, 0.18, 0.15, 'sine'), i * 130))
}
function sfxLose() {
  [330, 260, 200].forEach((f, i) =>
    setTimeout(() => tone(f, f * 0.75, 0.22, 0.12), i * 160))
}

// --- Helpers ---
// wz: 0 = player baseline (near), 1 = opponent baseline (far)
// cameraZ shifts the view based on player's depth position
function worldToScreen(wx, wz, cameraZ = 0) {
  const relZ = cameraZ > 0 ? (wz - cameraZ) / (1 - cameraZ) : wz
  const t = Math.pow(Math.max(0, relZ), 0.58)
  const hw = CRT.nearHW + (CRT.farHW - CRT.nearHW) * t
  return {
    x: VPX + wx * hw,
    y: CRT.nearY + (CRT.farY - CRT.nearY) * t,
  }
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

// Draw a pickleball paddle shape centered at (cx, bottom of handle)
function drawPaddle(ctx, cx, bottom, sc, faceColor, handleColor) {
  const fw = Math.round(14 * sc)  // face width
  const fh = Math.round(11 * sc)  // face height
  const hw = Math.round(4 * sc)   // handle width
  const hh = Math.round(8 * sc)   // handle length
  const r  = Math.max(1, Math.round(2 * sc))

  // Handle (grip)
  ctx.fillStyle = handleColor
  ctx.fillRect(cx - hw / 2, bottom - hh, hw, hh)
  // Grip texture lines
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  for (let i = 1; i <= 3; i++) {
    const gy = bottom - hh + Math.round(hh * i / 4)
    ctx.fillRect(cx - hw / 2, gy, hw, 1)
  }

  // Paddle face (rounded rect)
  ctx.fillStyle = faceColor
  rrect(ctx, cx - fw / 2, bottom - hh - fh, fw, fh, r)
  ctx.fill()

  // Edge guard
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'
  ctx.lineWidth = 1
  rrect(ctx, cx - fw / 2, bottom - hh - fh, fw, fh, r)
  ctx.stroke()

  // Face detail line (suggests textured surface)
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(cx - fw / 2 + 2, bottom - hh - fh / 2)
  ctx.lineTo(cx + fw / 2 - 2, bottom - hh - fh / 2)
  ctx.stroke()
}

// --- Main component ---
export default function PickleballGame() {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false

    const g = {
      phase: 'start',
      ball: null,
      playerX: 0,
      playerZ: 0,
      playerVX: 0,      // lateral velocity — used to steer shots
      opponentX: 0,
      score: { player: 0, opponent: 0 },
      keys: {},
      canHit: false,
      hitFlash: 0,
      paused: false,
      server: 'opponent',
      serving: true,
      serveExchange: 0,     // shots hit this rally; two-bounce rule active until >= 2
      message: 'PICKLEBALL',
      subMessage: 'PRESS SPACE TO SERVE',
    }

    // Even server score = serve from right, odd = serve from left
    function serveRight() {
      const s = g.server === 'player' ? g.score.player : g.score.opponent
      return s % 2 === 0
    }

    function newBall(fromPlayer) {
      const sx = Math.max(-0.85, Math.min(0.85, fromPlayer ? g.playerX : g.opponentX))
      let tx
      if (g.serving) {
        // Cross-court serve: right side → opponent's left half, left side → right half
        const right = fromPlayer
          ? (g.score.player % 2 === 0)
          : (g.score.opponent % 2 === 0)
        tx = right
          ? -(0.25 + Math.random() * 0.55)  // opponent's left box
          : (0.25 + Math.random() * 0.55)   // opponent's right box
      } else {
        tx = Math.max(-0.85, Math.min(0.85, (Math.random() - 0.5) * 1.5))
      }
      return {
        startX: sx, targetX: tx, x: sx,
        z: fromPlayer ? g.playerZ : 0.95,
        height: 0, elapsed: 0,
        duration: 1.3 + Math.random() * 0.2,
        bounced: false,   // has the ball hit the court yet?
        bt: 0.68,         // fraction of flight time when bounce occurs (~kitchen line depth)
        dir: fromPlayer ? 'toOpponent' : 'toPlayer',
      }
    }

    function startNextRally(server) {
      g.server = server
      g.serving = true
      g.serveExchange = 0
      g.phase = 'playing'
      g.ball = newBall(server === 'player')
      if (server === 'player') g.playerZ = 0
      g.message = ''
      g.subMessage = ''
    }

    function awardPoint(winner) {
      g.phase = 'point'
      g.canHit = false

      if (winner === g.server) {
        // Server wins rally — scores a point, keeps serve
        g.score[winner]++
        g.message = winner === 'player' ? 'POINT!' : 'POINT!'
        g.subMessage = winner === 'player' ? '' : 'for CPU'
        winner === 'player' ? sfxPointWin() : sfxPointLose()
        if (g.score[winner] >= 11) {
          setTimeout(() => {
            g.phase = 'gameover'
            g.message = winner === 'player' ? 'YOU WIN!' : 'CPU WINS!'
            g.subMessage = 'SPACE TO PLAY AGAIN'
            winner === 'player' ? sfxWin() : sfxLose()
          }, 1400)
        } else {
          setTimeout(() => startNextRally(winner), 1400)
        }
      } else {
        // Receiver wins — SIDEOUT, serve changes, no point
        tone(300, 250, 0.12, 0.08)
        g.message = 'SIDEOUT!'
        g.subMessage = winner === 'player' ? 'YOUR SERVE' : 'CPU SERVE'
        setTimeout(() => startNextRally(winner), 1600)
      }
    }

    // Opponent speed — limited so wide shots beat them
    const OPP_SPEED = 0.72

    function update(dt) {
      if (g.phase !== 'playing' || g.paused) return

      // Player movement — left/right and toward/away from net
      const PSPEED = 1.55
      const PDEPTH = 0.75
      const prevX = g.playerX
      if (g.keys['ArrowLeft'])  g.playerX = Math.max(-0.85, g.playerX - PSPEED * dt)
      if (g.keys['ArrowRight']) g.playerX = Math.min(0.85,  g.playerX + PSPEED * dt)
      g.playerVX = (g.playerX - prevX) / dt
      if (g.keys['ArrowUp'])    g.playerZ = Math.min(Z_KIT_NEAR, g.playerZ + PDEPTH * dt)
      if (g.keys['ArrowDown'])  g.playerZ = Math.max(0, g.playerZ - PDEPTH * dt)

      const ball = g.ball
      ball.elapsed += dt
      const t = Math.min(ball.elapsed / ball.duration, 1)
      const { bt } = ball

      // --- Ball position with bounce ---
      const startZ = ball.dir === 'toPlayer' ? 0.95 : g.playerZ
      const endZ   = ball.dir === 'toPlayer' ? 0.05 : 0.95
      ball.z = startZ + (endZ - startZ) * t
      ball.x = ball.startX + (ball.targetX - ball.startX) * t

      if (t < bt) {
        // First arc — descending toward bounce point
        ball.height = Math.sin(Math.PI * (t / bt)) * 0.55
      } else {
        // Post-bounce — low rising arc
        const p = (t - bt) / (1 - bt)
        ball.height = Math.sin(Math.PI * p) * 0.22
        if (!ball.bounced) {
          ball.bounced = true
          g.serveExchange++
          sfxBounce()
        }
      }

      if (g.hitFlash > 0) g.hitFlash = Math.max(0, g.hitFlash - dt * 5)

      // Opponent AI — starts tracking after 15% of flight
      if (ball.dir === 'toOpponent' && t > 0.15) {
        const dx = ball.targetX - g.opponentX
        const step = Math.sign(dx) * Math.min(Math.abs(dx), OPP_SPEED * dt)
        g.opponentX = Math.max(-0.85, Math.min(0.85, g.opponentX + step))
      }

      // Ball second-bounced on player's side — opponent scores
      if (ball.dir === 'toPlayer' && t >= 1) {
        awardPoint('opponent')
        return
      }

      // Ball second-bounced on opponent's side
      if (ball.dir === 'toOpponent' && t >= 1) {
        const miss = Math.abs(g.opponentX - ball.targetX)
        if (miss < 0.26) {
          sfxOppHit()
          g.serving = false
          const tx = Math.max(-0.85, Math.min(0.85,
            -ball.targetX * 0.4 + (Math.random() - 0.5) * 1.1))
          g.ball = {
            startX: ball.targetX, targetX: tx, x: ball.targetX,
            z: 0.95, height: 0, elapsed: 0,
            duration: 1.25 + Math.random() * 0.25,
            bounced: false, bt: 0.68,
            dir: 'toPlayer',
          }
        } else {
          awardPoint('player')
        }
        return
      }

      // Hit window — two-bounce rule: must wait for bounce during first 2 exchanges
      const mustBounce = g.serveExchange < 2
      g.canHit = ball.dir === 'toPlayer'
        && (!mustBounce || ball.bounced)
        && Math.abs(ball.z - g.playerZ) < 0.18
        && Math.abs(ball.x - g.playerX) < 0.38
    }

    function draw() {
      const ws = worldToScreen  // camera is fixed; player paddle moves in world space

      // ---- SKY ----
      ctx.fillStyle = '#0c1530'
      ctx.fillRect(0, 0, W, HORIZON_Y)
      ctx.fillStyle = '#ffffff'
      STARS.forEach(([x, y]) => ctx.fillRect(x, y, 1, 1))

      // ---- BACK WALL / BLEACHERS ----
      ctx.fillStyle = '#1a2030'
      ctx.fillRect(0, HORIZON_Y, W, CRT.farY - HORIZON_Y + 2)
      ctx.fillStyle = '#222835'
      for (let bx = 8; bx < W; bx += 20) {
        ctx.fillRect(bx, HORIZON_Y + 1, 13, CRT.farY - HORIZON_Y - 1)
      }

      // ---- GREEN SURROUND ----
      const surFL = { x: ws(-1, 1).x - 10, y: CRT.farY }
      const surFR = { x: ws( 1, 1).x + 10, y: CRT.farY }
      ctx.fillStyle = '#2d6b2d'
      ctx.beginPath()
      ctx.moveTo(surFL.x, surFL.y); ctx.lineTo(surFR.x, surFR.y)
      ctx.lineTo(W + 10, H + 4);    ctx.lineTo(-10, H + 4)
      ctx.closePath(); ctx.fill()

      // ---- BLUE COURT SURFACE ----
      const farL = ws(-1, 1), farR = ws(1, 1)
      ctx.fillStyle = '#1a4fa8'
      ctx.beginPath()
      ctx.moveTo(farL.x, farL.y); ctx.lineTo(farR.x, farR.y)
      ctx.lineTo(W + 10, H + 4);  ctx.lineTo(-10, H + 4)
      ctx.closePath(); ctx.fill()

      // Kitchen zones (darker blue NVZ)
      const kNL = ws(-1, Z_KIT_NEAR), kNR = ws(1, Z_KIT_NEAR)
      const kFL = ws(-1, Z_KIT_FAR),  kFR = ws(1, Z_KIT_FAR)
      const netL = ws(-1, Z_NET),     netR = ws(1, Z_NET)

      ctx.fillStyle = '#163d85'
      // Player kitchen — only draw if visible (above screen bottom)
      if (kNL.y < H) {
        ctx.beginPath()
        ctx.moveTo(kNL.x, Math.min(kNL.y, H + 4)); ctx.lineTo(kNR.x, Math.min(kNR.y, H + 4))
        ctx.lineTo(netR.x, netR.y); ctx.lineTo(netL.x, netL.y)
        ctx.closePath(); ctx.fill()
      }
      // Opponent kitchen
      ctx.beginPath()
      ctx.moveTo(netL.x, netL.y); ctx.lineTo(netR.x, netR.y)
      ctx.lineTo(kFR.x, kFR.y);  ctx.lineTo(kFL.x, kFL.y)
      ctx.closePath(); ctx.fill()

      // ---- COURT LINES ----
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1

      // Sidelines
      ctx.beginPath(); ctx.moveTo(farL.x, farL.y); ctx.lineTo(ws(-1, 0).x - 2, H + 2); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(farR.x, farR.y); ctx.lineTo(ws( 1, 0).x + 2, H + 2); ctx.stroke()

      // Far baseline
      ctx.beginPath(); ctx.moveTo(farL.x, farL.y); ctx.lineTo(farR.x, farR.y); ctx.stroke()

      // Kitchen lines (only draw if on screen)
      if (kNL.y < H) {
        ctx.beginPath(); ctx.moveTo(kNL.x, kNL.y); ctx.lineTo(kNR.x, kNR.y); ctx.stroke()
      }
      ctx.beginPath(); ctx.moveTo(kFL.x, kFL.y); ctx.lineTo(kFR.x, kFR.y); ctx.stroke()

      // Center lines — baseline to kitchen only
      const cNK = ws(0, Z_KIT_NEAR), cFK = ws(0, Z_KIT_FAR), cF1 = ws(0, 1)
      if (cNK.y < H) {
        ctx.beginPath(); ctx.moveTo(VPX, H + 2); ctx.lineTo(cNK.x, cNK.y); ctx.stroke()
      }
      ctx.beginPath(); ctx.moveTo(cFK.x, cFK.y); ctx.lineTo(cF1.x, cF1.y); ctx.stroke()

      // Kitchen line warning — flashes yellow when player is near the kitchen
      if (kNL.y >= 0 && kNL.y < H) {
        const nearKitchen = g.playerZ > Z_KIT_NEAR * 0.85
        if (nearKitchen) {
          ctx.strokeStyle = `rgba(255,220,0,${0.4 + 0.4 * Math.sin(Date.now() / 120)})`
          ctx.lineWidth = 2
          ctx.beginPath(); ctx.moveTo(kNL.x, kNL.y); ctx.lineTo(kNR.x, kNR.y); ctx.stroke()
          ctx.lineWidth = 1
        }
      }

      // ---- SERVE INDICATOR ----
      // Highlight target service box when player is about to serve
      if (g.server === 'player' && g.serving && g.phase === 'playing') {
        const right = serveRight()
        // Target box: opponent side, correct half, past their kitchen
        const bxL = ws(right ? -1 : 0, Z_KIT_FAR)
        const bxR = ws(right ? 0 : 1,  Z_KIT_FAR)
        const bxFL = ws(right ? -1 : 0, 1)
        const bxFR = ws(right ? 0 : 1,  1)
        ctx.fillStyle = 'rgba(255,255,100,0.18)'
        ctx.beginPath()
        ctx.moveTo(bxL.x, bxL.y); ctx.lineTo(bxR.x, bxR.y)
        ctx.lineTo(bxFR.x, bxFR.y); ctx.lineTo(bxFL.x, bxFL.y)
        ctx.closePath(); ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,100,0.6)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(bxL.x, bxL.y); ctx.lineTo(bxR.x, bxR.y)
        ctx.lineTo(bxFR.x, bxFR.y); ctx.lineTo(bxFL.x, bxFL.y)
        ctx.closePath(); ctx.stroke()
      }

      // ---- NET ----
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1
      const netH = 13
      ctx.fillStyle = '#cccccc'
      ctx.fillRect(netL.x - 1, netL.y - netH, 2, netH + 2)
      ctx.fillRect(netR.x - 1, netR.y - netH, 2, netH + 2)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(netL.x, netL.y - netH, netR.x - netL.x, 2)
      ctx.strokeStyle = '#7a9abb'
      for (let i = 0; i <= 14; i++) {
        const fx = netL.x + (netR.x - netL.x) * (i / 14)
        const fy = netL.y + (netR.y - netL.y) * (i / 14)
        ctx.beginPath(); ctx.moveTo(fx, fy - netH + 2); ctx.lineTo(fx, fy); ctx.stroke()
      }
      for (let row = 1; row <= 3; row++) {
        const r = row / 4
        ctx.beginPath()
        ctx.moveTo(netL.x, netL.y - netH + 2 + (netH - 2) * r)
        ctx.lineTo(netR.x, netR.y - netH + 2 + (netH - 2) * r)
        ctx.stroke()
      }
      ctx.strokeStyle = '#444'
      ctx.beginPath(); ctx.moveTo(netL.x, netL.y); ctx.lineTo(netR.x, netR.y); ctx.stroke()

      // ---- OPPONENT PADDLE ----
      const oppPos = ws(g.opponentX, 0.91)
      drawPaddle(ctx, oppPos.x, oppPos.y + 5, 0.42, '#dd2222', '#771111')

      // ---- BALL ----
      if (g.ball && g.phase !== 'start') {
        const { ball } = g
        const bs = ws(ball.x, ball.z)
        const persp = Math.max(0.1, 1 - ball.z)
        const bSize = Math.max(1, Math.round(1 + persp * 3.5))
        const courtH = CRT.nearY - CRT.farY
        // Shadow
        const shadow = ws(ball.x, ball.z)
        ctx.fillStyle = 'rgba(0,0,0,0.45)'
        ctx.fillRect(shadow.x - bSize, shadow.y - 1, bSize * 2, 2)
        // Ball lifted above court by height
        bs.y -= ball.height * courtH * (1 - ball.z * 0.4) * 0.85
        ctx.fillStyle = '#d4e832'
        ctx.fillRect(bs.x - bSize, bs.y - bSize, bSize * 2, bSize * 2)
        if (bSize >= 3) {
          ctx.fillStyle = 'rgba(0,0,0,0.28)'
          ctx.fillRect(bs.x - 1, bs.y - 1, 1, 1)
          ctx.fillRect(bs.x + 1, bs.y,     1, 1)
          ctx.fillRect(bs.x,     bs.y + 1, 1, 1)
        }
      }

      // ---- PLAYER PADDLE ----
      // Paddle lives at the player's world position — moves up screen as player advances
      const pPos = worldToScreen(g.playerX, g.playerZ)
      const psx = Math.round(pPos.x)
      const py  = Math.round(pPos.y) + 4
      const pSc = 1.15 - g.playerZ * 0.6  // slightly smaller near the net
      if (g.canHit) {
        ctx.fillStyle = 'rgba(255,255,0,0.1)'
        ctx.fillRect(psx - 22, py - 32, 44, 32)
        ctx.strokeStyle = '#ffff00'
        ctx.lineWidth = 1
        ctx.strokeRect(psx - 19, py - 30, 38, 29)
      }
      drawPaddle(ctx, psx, py, pSc,
        g.hitFlash > 0 ? '#88ffaa' : '#22cc44', '#116622')

      // ---- HUD ----
      ctx.fillStyle = '#ffffff'
      ctx.font = '7px monospace'
      ctx.fillText(`YOU  ${g.score.player}`, 5, 11)
      ctx.fillText(`CPU  ${g.score.opponent}`, W - 56, 11)
      ctx.fillStyle = '#334455'
      ctx.font = '5px monospace'
      const rem = 'FIRST TO 11'
      ctx.fillText(rem, VPX - ctx.measureText(rem).width / 2, 11)

      // Serve side hint
      if (g.server === 'player' && g.serving && g.phase === 'playing') {
        const side = serveRight() ? 'SERVE RIGHT →' : '← SERVE LEFT'
        ctx.fillStyle = '#ffff88'
        ctx.font = '6px monospace'
        ctx.fillText(side, VPX - ctx.measureText(side).width / 2, 22)
      }
      // Server indicator in score
      ctx.fillStyle = '#ffff00'
      ctx.font = '5px monospace'
      if (g.server === 'player')   ctx.fillText('▶', 2, 20)
      if (g.server === 'opponent') ctx.fillText('▶', W - 8, 20)

      // ---- PAUSE ----
      if (g.paused) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.fillRect(0, 0, W, H)
        ctx.fillStyle = '#ffff00'
        ctx.font = 'bold 12px monospace'
        const pm = 'PAUSED'
        ctx.fillText(pm, (W - ctx.measureText(pm).width) / 2, H / 2 - 5)
        ctx.fillStyle = '#888'
        ctx.font = '6px monospace'
        const pr = 'P OR ESC TO RESUME'
        ctx.fillText(pr, (W - ctx.measureText(pr).width) / 2, H / 2 + 9)
        return
      }

      // ---- MESSAGES ----
      if (g.message) {
        ctx.fillStyle = '#ffff00'
        ctx.font = 'bold 10px monospace'
        ctx.fillText(g.message, (W - ctx.measureText(g.message).width) / 2, H / 2 - 4)
      }
      if (g.subMessage) {
        ctx.fillStyle = '#cccccc'
        ctx.font = '7px monospace'
        ctx.fillText(g.subMessage, (W - ctx.measureText(g.subMessage).width) / 2, H / 2 + 9)
      }

      if (g.hitFlash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${g.hitFlash * 0.17})`
        ctx.fillRect(0, 0, W, H)
      }
    }

    function onKeyDown(e) {
      g.keys[e.code] = true

      // Pause — P or Escape
      if (e.code === 'KeyP' || e.code === 'Escape') {
        e.preventDefault()
        if (g.phase === 'playing') g.paused = !g.paused
        return
      }

      if (e.code === 'Space') {
        e.preventDefault()
        // Start / restart
        if (g.phase === 'start' || g.phase === 'gameover') {
          g.score = { player: 0, opponent: 0 }
          g.playerX = 0; g.playerZ = 0; g.opponentX = 0
          g.server = 'opponent'; g.serving = true; g.serveExchange = 0
          g.phase = 'playing'; g.paused = false
          g.ball = newBall(false)
          g.message = ''; g.subMessage = ''
          return
        }
        // Hit
        if (g.phase === 'playing' && !g.paused && g.canHit) {
          // Spin: lateral velocity steers the shot; clamped to ±1 units/s range
          const spin = Math.max(-1, Math.min(1, g.playerVX)) * 0.35
          let tx = g.playerX + spin + (Math.random() - 0.5) * 0.25

          if (g.serving && g.server === 'player') {
            // Serve must go cross-court — spin shifts landing within the target box
            const right = serveRight()
            const spinBias = spin * 0.5
            if (right) {
              tx = Math.max(-0.85, Math.min(-0.05, -0.45 + spinBias))
            } else {
              tx = Math.max(0.05, Math.min(0.85, 0.45 + spinBias))
            }
            g.serving = false
          }

          tx = Math.max(-0.85, Math.min(0.85, tx))
          g.ball = {
            startX: g.playerX, targetX: tx, x: g.playerX,
            z: g.playerZ, height: 0, elapsed: 0,
            duration: 1.25 + Math.random() * 0.2,
            bounced: false, bt: 0.68,
            dir: 'toOpponent',
          }
          g.canHit = false
          g.hitFlash = 1
          sfxHit()
        }
      }
    }

    function onKeyUp(e) { g.keys[e.code] = false }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)

    let animId, lastTime = 0
    function loop(ts) {
      const dt = Math.min((ts - lastTime) / 1000, 0.05)
      lastTime = ts
      update(dt)
      draw()
      animId = requestAnimationFrame(loop)
    }
    animId = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      minHeight: '100vh', background: '#000',
      gap: 14, userSelect: 'none',
    }}>
      <canvas
        ref={canvasRef}
        width={W} height={H}
        style={{
          width: W * 3, height: H * 3,
          imageRendering: 'pixelated',
          border: '2px solid #111', display: 'block',
        }}
      />
      <div style={{ color: '#444', fontFamily: 'monospace', fontSize: 11, letterSpacing: 3 }}>
        ◄ ► MOVE &nbsp;·&nbsp; ▲ ▼ DEPTH &nbsp;·&nbsp; SPACE HIT &nbsp;·&nbsp; P PAUSE
      </div>
    </div>
  )
}
