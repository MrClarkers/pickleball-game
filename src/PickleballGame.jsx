import { useEffect, useRef } from 'react'

const W = 320
const H = 200
const VPX = W / 2
const VPY = 52
const CHW = 148 // court half-width at player baseline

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
function worldToScreen(wx, wz) {
  const t = 1 - wz
  return { x: VPX + wx * CHW * t, y: VPY + (H - VPY) * t }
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
      opponentX: 0,
      score: { player: 0, opponent: 0 },
      keys: {},
      canHit: false,
      hitFlash: 0,
      paused: false,
      message: 'PICKLEBALL',
      subMessage: 'PRESS SPACE TO SERVE',
    }

    function newBall(fromPlayer) {
      const sx = Math.max(-0.85, Math.min(0.85, fromPlayer ? g.playerX : g.opponentX))
      const tx = Math.max(-0.85, Math.min(0.85, (Math.random() - 0.5) * 1.5))
      return {
        startX: sx, targetX: tx, x: sx,
        z: fromPlayer ? 0.05 : 0.95,
        height: 0, elapsed: 0,
        duration: 1.3 + Math.random() * 0.2,
        dir: fromPlayer ? 'toOpponent' : 'toPlayer',
      }
    }

    function awardPoint(winner) {
      g.phase = 'point'
      g.canHit = false
      if (winner === 'player') {
        g.score.player++
        g.message = 'NICE SHOT!'
        g.subMessage = ''
        g.score.player >= 11 ? sfxWin() : sfxPointWin()
      } else {
        g.score.opponent++
        g.message = 'POINT!'
        g.subMessage = 'for CPU'
        g.score.opponent >= 11 ? sfxLose() : sfxPointLose()
      }
      setTimeout(() => {
        if (g.score.player >= 11 || g.score.opponent >= 11) {
          g.phase = 'gameover'
          g.message = g.score.player >= 11 ? 'YOU WIN!' : 'CPU WINS!'
          g.subMessage = 'SPACE TO PLAY AGAIN'
        } else {
          g.phase = 'playing'
          g.ball = newBall(winner === 'player')
          g.message = ''
          g.subMessage = ''
        }
      }, 1400)
    }

    // Opponent speed — limited so wide shots beat them
    const OPP_SPEED = 0.72

    function update(dt) {
      if (g.phase !== 'playing' || g.paused) return

      // Player movement
      const PSPEED = 1.55
      if (g.keys['ArrowLeft'])  g.playerX = Math.max(-0.85, g.playerX - PSPEED * dt)
      if (g.keys['ArrowRight']) g.playerX = Math.min(0.85,  g.playerX + PSPEED * dt)

      const ball = g.ball
      ball.elapsed += dt
      const t = Math.min(ball.elapsed / ball.duration, 1)

      ball.z = ball.dir === 'toPlayer' ? 0.95 - 0.9 * t : 0.05 + 0.9 * t
      ball.x = ball.startX + (ball.targetX - ball.startX) * t
      ball.height = Math.sin(t * Math.PI) * 0.55

      if (g.hitFlash > 0) g.hitFlash = Math.max(0, g.hitFlash - dt * 5)

      // Opponent AI — reacts after 15% of flight, moves at limited speed
      if (ball.dir === 'toOpponent' && t > 0.15) {
        const dx = ball.targetX - g.opponentX
        const step = Math.sign(dx) * Math.min(Math.abs(dx), OPP_SPEED * dt)
        g.opponentX = Math.max(-0.85, Math.min(0.85, g.opponentX + step))
      }

      // Ball reached player — miss → opponent scores
      if (ball.dir === 'toPlayer' && t >= 1) {
        awardPoint('opponent')
        return
      }

      // Ball reached opponent
      if (ball.dir === 'toOpponent' && t >= 1) {
        const miss = Math.abs(g.opponentX - ball.targetX)
        if (miss < 0.26) {
          sfxOppHit()
          // Opponent aims slightly away from player
          const tx = Math.max(-0.85, Math.min(0.85,
            -ball.targetX * 0.4 + (Math.random() - 0.5) * 1.1))
          g.ball = {
            startX: ball.targetX, targetX: tx, x: ball.targetX,
            z: 0.95, height: 0, elapsed: 0,
            duration: 1.25 + Math.random() * 0.25,
            dir: 'toPlayer',
          }
        } else {
          awardPoint('player')
        }
        return
      }

      // Hit window
      g.canHit = ball.dir === 'toPlayer' && ball.z < 0.22
        && Math.abs(ball.x - g.playerX) < 0.38
    }

    function draw() {
      // Sky
      ctx.fillStyle = '#0c1530'
      ctx.fillRect(0, 0, W, H)

      // Stars
      ctx.fillStyle = '#ffffff'
      STARS.forEach(([x, y]) => ctx.fillRect(x, y, 1, 1))

      // Bleacher silhouette behind horizon
      ctx.fillStyle = '#161625'
      ctx.fillRect(0, VPY - 12, W, 16)
      // Bleacher structure
      ctx.fillStyle = '#1f1f35'
      for (let bx = 10; bx < W; bx += 22) {
        ctx.fillRect(bx, VPY - 10, 14, 12)
      }

      // ---- COURT ----
      // Main surface (blue, like most competitive courts)
      ctx.fillStyle = '#1a4fa8'
      ctx.beginPath()
      ctx.moveTo(VPX, VPY)
      ctx.lineTo(0, H)
      ctx.lineTo(W, H)
      ctx.closePath()
      ctx.fill()

      // Kitchen zones (slightly darker blue — distinctive NVZ color)
      const kNL = worldToScreen(-1, Z_KIT_NEAR), kNR = worldToScreen(1, Z_KIT_NEAR)
      const kFL = worldToScreen(-1, Z_KIT_FAR),  kFR = worldToScreen(1, Z_KIT_FAR)
      const netL = worldToScreen(-1, Z_NET),      netR = worldToScreen(1, Z_NET)

      // Player kitchen (kitchen line → net)
      ctx.fillStyle = '#163d85'
      ctx.beginPath()
      ctx.moveTo(kNL.x, kNL.y); ctx.lineTo(kNR.x, kNR.y)
      ctx.lineTo(netR.x, netR.y); ctx.lineTo(netL.x, netL.y)
      ctx.closePath(); ctx.fill()

      // Opponent kitchen (net → far kitchen line)
      ctx.beginPath()
      ctx.moveTo(netL.x, netL.y); ctx.lineTo(netR.x, netR.y)
      ctx.lineTo(kFR.x, kFR.y);  ctx.lineTo(kFL.x, kFL.y)
      ctx.closePath(); ctx.fill()

      // ---- COURT LINES ----
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1

      // Sidelines (vanishing point to near corners)
      const bNL = worldToScreen(-1, 0.01), bNR = worldToScreen(1, 0.01)
      ctx.beginPath(); ctx.moveTo(VPX, VPY); ctx.lineTo(bNL.x, bNL.y); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(VPX, VPY); ctx.lineTo(bNR.x, bNR.y); ctx.stroke()

      // Near baseline
      ctx.beginPath(); ctx.moveTo(bNL.x, bNL.y); ctx.lineTo(bNR.x, bNR.y); ctx.stroke()

      // Kitchen lines
      ctx.beginPath(); ctx.moveTo(kNL.x, kNL.y); ctx.lineTo(kNR.x, kNR.y); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(kFL.x, kFL.y); ctx.lineTo(kFR.x, kFR.y); ctx.stroke()

      // Center lines (baseline→kitchen only, NOT through the kitchen)
      const cBL = worldToScreen(0, 0.01), cNK = worldToScreen(0, Z_KIT_NEAR)
      const cFK = worldToScreen(0, Z_KIT_FAR)
      ctx.beginPath(); ctx.moveTo(cBL.x, cBL.y); ctx.lineTo(cNK.x, cNK.y); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(cFK.x, cFK.y); ctx.lineTo(VPX, VPY + 2); ctx.stroke()

      // ---- NET ----
      const netH = 14
      // Posts
      ctx.fillStyle = '#dddddd'
      ctx.fillRect(netL.x - 1, netL.y - netH, 2, netH + 3)
      ctx.fillRect(netR.x - 1, netR.y - netH, 2, netH + 3)
      // White top tape
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(netL.x, netL.y - netH, netR.x - netL.x, 2)
      // Mesh vertical lines
      ctx.strokeStyle = '#7a9abb'
      ctx.lineWidth = 1
      for (let i = 0; i <= 16; i++) {
        const fx = netL.x + (netR.x - netL.x) * (i / 16)
        const fy = netL.y + (netR.y - netL.y) * (i / 16)
        ctx.beginPath(); ctx.moveTo(fx, fy - netH + 2); ctx.lineTo(fx, fy); ctx.stroke()
      }
      // Horizontal wires
      for (let row = 1; row <= 3; row++) {
        const r = row / 4
        ctx.beginPath()
        ctx.moveTo(netL.x, netL.y - netH + 2 + (netH - 2) * r)
        ctx.lineTo(netR.x, netR.y - netH + 2 + (netH - 2) * r)
        ctx.stroke()
      }
      // Bottom shadow
      ctx.strokeStyle = '#444'
      ctx.beginPath(); ctx.moveTo(netL.x, netL.y); ctx.lineTo(netR.x, netR.y); ctx.stroke()

      // ---- OPPONENT PADDLE ----
      const oppPos = worldToScreen(g.opponentX, 0.91)
      drawPaddle(ctx, oppPos.x, oppPos.y + 5, 0.42, '#dd2222', '#771111')

      // ---- BALL ----
      if (g.ball && g.phase !== 'start') {
        const { ball } = g
        const persp = 1 - ball.z
        const bSize = Math.max(1, Math.round(1 + persp * 3.5))
        // Court shadow
        const shadow = worldToScreen(ball.x, ball.z)
        ctx.fillStyle = 'rgba(0,0,0,0.45)'
        ctx.fillRect(shadow.x - bSize, shadow.y - 1, bSize * 2, 2)
        // Ball (yellow-green like a real pickleball)
        const bs = { ...worldToScreen(ball.x, ball.z) }
        bs.y -= ball.height * (H - VPY) * persp * 1.1
        ctx.fillStyle = '#d4e832'
        ctx.fillRect(bs.x - bSize, bs.y - bSize, bSize * 2, bSize * 2)
        // Hole dots when close enough
        if (bSize >= 3) {
          ctx.fillStyle = 'rgba(0,0,0,0.28)'
          ctx.fillRect(bs.x - 1, bs.y - 1, 1, 1)
          ctx.fillRect(bs.x + 1, bs.y,     1, 1)
          ctx.fillRect(bs.x,     bs.y + 1, 1, 1)
        }
      }

      // ---- PLAYER PADDLE (first person) ----
      const psx = Math.round(VPX + g.playerX * CHW * 0.78)
      const py = H - 10

      if (g.canHit) {
        ctx.fillStyle = 'rgba(255,255,0,0.1)'
        ctx.fillRect(psx - 22, py - 32, 44, 32)
        ctx.strokeStyle = '#ffff00'
        ctx.lineWidth = 1
        ctx.strokeRect(psx - 19, py - 30, 38, 29)
      }

      drawPaddle(ctx, psx, py, 1.15,
        g.hitFlash > 0 ? '#88ffaa' : '#22cc44',
        '#116622')

      // ---- HUD ----
      ctx.fillStyle = '#ffffff'
      ctx.font = '7px monospace'
      ctx.fillText(`YOU  ${g.score.player}`, 5, 11)
      ctx.fillText(`CPU  ${g.score.opponent}`, W - 56, 11)

      // First-to-11 reminder at center
      ctx.fillStyle = '#334'
      ctx.font = '5px monospace'
      const rem = 'FIRST TO 11'
      ctx.fillText(rem, VPX - ctx.measureText(rem).width / 2, 11)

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

      // Hit flash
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
          g.playerX = 0; g.opponentX = 0
          g.phase = 'playing'; g.paused = false
          g.ball = newBall(false)
          g.message = ''; g.subMessage = ''
          return
        }
        // Hit
        if (g.phase === 'playing' && !g.paused && g.canHit) {
          const tx = Math.max(-0.85, Math.min(0.85,
            g.playerX + (Math.random() - 0.5) * 0.55))
          g.ball = {
            startX: g.playerX, targetX: tx, x: g.playerX,
            z: 0.05, height: 0, elapsed: 0,
            duration: 1.25 + Math.random() * 0.2,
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
        ◄ ► MOVE &nbsp;·&nbsp; SPACE HIT &nbsp;·&nbsp; P PAUSE
      </div>
    </div>
  )
}
