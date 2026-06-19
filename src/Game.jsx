import { useEffect, useRef } from 'react'

const W = 800, H = 500

// Perspective constants — z=0 is player end, z=1 is opponent end
const VX = W / 2
const NEAR_Y = H - 70   // screen Y at player end
const FAR_Y = 130       // screen Y at opponent end (vanishing area)
const NEAR_HW = 310     // half-court width in pixels at near end
const FAR_HW = 30       // half-court width in pixels at far end

function proj(wx, wz) {
  const sy = NEAR_Y + (FAR_Y - NEAR_Y) * wz
  const hw = NEAR_HW + (FAR_HW - NEAR_HW) * wz
  return [VX + wx * hw, sy]
}

function bsize(wz) {
  return Math.max(4, 20 * (1 - wz))
}

export default function Game() {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false

    const keys = {}
    let prevSpace = false

    // All mutable game state lives here — no React re-renders mid-game
    let phase = 'serve'   // serve | play | point
    let playerX = 0
    let opponentX = 0
    let ballX = 0, ballZ = 0.05
    let ballT = 0
    let ballDir = 'toOpponent'
    let shotFromX = 0, shotToX = 0
    let scoreP = 0, scoreO = 0
    let msgText = '', msgTimer = 0
    let hitFlash = 0
    let pointTimer = 0
    let hitWindowOpen = false
    const ARC_H = 90

    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)) }

    function launchBall(dir, fromX, toX) {
      ballDir = dir
      ballT = 0
      shotFromX = fromX
      shotToX = toX
      hitWindowOpen = false
      phase = 'play'
    }

    function doServe() {
      const toX = clamp((Math.random() - 0.5) * 1.6, -0.88, 0.88)
      launchBall('toOpponent', playerX, toX)
    }

    function opponentReturn() {
      opponentX = shotToX
      const toX = clamp(playerX + (Math.random() - 0.5) * 1.0, -0.88, 0.88)
      launchBall('toPlayer', shotToX, toX)
    }

    function playerReturn() {
      hitFlash = 22
      msgText = 'NICE!'
      msgTimer = 40
      const toX = clamp(opponentX + (Math.random() - 0.5) * 0.7, -0.88, 0.88)
      launchBall('toOpponent', ballX, toX)
    }

    function awardPoint(who) {
      if (who === 'player') { scoreP++; msgText = 'POINT!' }
      else                  { scoreO++; msgText = 'FAULT!' }
      msgTimer = 90
      pointTimer = 110
      phase = 'point'
    }

    function update() {
      const PSPEED = 0.030
      if (keys['ArrowLeft'])  playerX = clamp(playerX - PSPEED, -0.92, 0.92)
      if (keys['ArrowRight']) playerX = clamp(playerX + PSPEED, -0.92, 0.92)

      const spaceDown = !!keys[' ']
      const spacePressed = spaceDown && !prevSpace
      prevSpace = spaceDown

      if (phase === 'serve') {
        ballX = playerX
        ballZ = 0.05
        ballT = 0
        if (spacePressed) doServe()
        return
      }

      if (phase === 'point') {
        if (--pointTimer <= 0) phase = 'serve'
        return
      }

      // phase === 'play'
      ballT = Math.min(1, ballT + 0.017)

      ballX = shotFromX + (shotToX - shotFromX) * ballT
      ballZ = ballDir === 'toOpponent'
        ? 0.05 + 0.88 * ballT
        : 0.93 - 0.88 * ballT

      if (ballDir === 'toOpponent') {
        opponentX += (shotToX - opponentX) * 0.055
        if (ballT >= 1) opponentReturn()
      }

      if (ballDir === 'toPlayer') {
        hitWindowOpen = ballT > 0.68

        if (spacePressed && hitWindowOpen) {
          if (Math.abs(playerX - ballX) < 0.40) {
            playerReturn()
          } else {
            msgText = 'TOO FAR!'
            msgTimer = 55
            awardPoint('opponent')
          }
        }

        if (ballT >= 1) awardPoint('opponent')
      }

      if (msgTimer > 0) msgTimer--
      if (hitFlash > 0) hitFlash--
    }

    // ── Draw helpers ─────────────────────────────────────────────────────

    function line(x1, z1, x2, z2) {
      const [ax, ay] = proj(x1, z1)
      const [bx, by] = proj(x2, z2)
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
    }

    function drawScene() {
      // Sky
      ctx.fillStyle = '#1a2a6e'
      ctx.fillRect(0, 0, W, H)
      ctx.fillStyle = '#3860c8'
      ctx.fillRect(0, 0, W, FAR_Y + 18)
      // Horizon shimmer line
      ctx.fillStyle = '#6080e8'
      ctx.fillRect(0, FAR_Y + 10, W, 4)

      // Court surface (perspective trapezoid)
      const [fl, flt] = proj(-1, 1), [fr] = proj(1, 1)
      const [nl, nlt] = proj(-1, 0), [nr] = proj(1, 0)
      ctx.fillStyle = '#1e7a1e'
      ctx.beginPath()
      ctx.moveTo(fl, flt); ctx.lineTo(fr, flt)
      ctx.lineTo(nr, nlt); ctx.lineTo(nl, nlt)
      ctx.closePath(); ctx.fill()

      // Court lines
      ctx.strokeStyle = 'rgba(220,240,220,0.75)'
      ctx.lineWidth = 1.5
      const courtLines = [
        [-1,0,1,0], [-1,1,1,1],          // baselines
        [-1,0,-1,1], [1,0,1,1],           // sidelines
        [0,0.34,0,0.66],                  // center (service box only)
        [-1,0.34,1,0.34], [-1,0.66,1,0.66], // kitchen/NVZ lines
      ]
      for (const [x1,z1,x2,z2] of courtLines) line(x1,z1,x2,z2)

      // Player end floor strip (dark — behind player)
      ctx.fillStyle = '#0a0a0a'
      ctx.fillRect(0, NEAR_Y, W, H - NEAR_Y)
    }

    function drawNet() {
      const [lx, ly] = proj(-1.08, 0.5)
      const [rx]     = proj(1.08, 0.5)
      const netTop = ly - 26

      // Posts
      ctx.fillStyle = '#aaaaaa'
      ctx.fillRect(lx - 4, netTop, 8, ly - netTop + 4)
      ctx.fillRect(rx - 4, netTop, 8, ly - netTop + 4)

      // Net mesh
      ctx.strokeStyle = '#bbbbbb'
      ctx.lineWidth = 1
      for (let i = 0; i <= 5; i++) {
        const y = netTop + (i / 5) * (ly - netTop)
        ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(rx, y); ctx.stroke()
      }
      for (let i = 0; i <= 18; i++) {
        const x = lx + (i / 18) * (rx - lx)
        ctx.beginPath(); ctx.moveTo(x, netTop); ctx.lineTo(x, ly + 2); ctx.stroke()
      }

      // Top white tape
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(lx, netTop - 3, rx - lx, 5)
    }

    function drawBall() {
      if (phase === 'point') return

      const arcY = phase === 'play' ? Math.sin(ballT * Math.PI) * ARC_H : 0
      const [sx, sy] = proj(ballX, ballZ)
      const r = bsize(ballZ)

      // Shadow (fades when ball is high)
      const shadowAlpha = 0.38 - Math.sin(ballT * Math.PI) * 0.22
      ctx.fillStyle = `rgba(0,0,0,${shadowAlpha})`
      ctx.beginPath()
      ctx.ellipse(sx, sy, r * 1.15, r * 0.38, 0, 0, Math.PI * 2)
      ctx.fill()

      // Ball
      ctx.fillStyle = '#f0f040'
      ctx.beginPath()
      ctx.arc(sx, sy - arcY, r, 0, Math.PI * 2)
      ctx.fill()

      // Pixel highlight
      const hs = Math.max(2, Math.floor(r * 0.3))
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(Math.round(sx - hs), Math.round(sy - arcY - r * 0.5), hs, hs)
    }

    function drawOpponent() {
      const [sx, sy] = proj(opponentX, 0.94)
      const s = 6  // fixed scale — opponent is always at far end

      // Head
      ctx.fillStyle = '#88aaff'
      ctx.fillRect(sx - s, sy - s * 5.5, s * 2, s * 2)
      // Body
      ctx.fillStyle = '#3355ee'
      ctx.fillRect(sx - s * 1.2, sy - s * 3.5, s * 2.4, s * 3)
      // Paddle (held up)
      ctx.fillStyle = '#ff9900'
      ctx.fillRect(sx - s * 2.2, sy - s * 4.2, s * 4.4, s * 0.9)
      ctx.fillStyle = '#884400'
      ctx.fillRect(sx - s * 0.3, sy - s * 3.5, s * 0.6, s * 1.2)
    }

    function drawPlayer() {
      const [sx, sy] = proj(playerX, 0.015)
      const pw = 40, ph = 11

      // Glow when hit window is open
      if (hitWindowOpen) {
        ctx.fillStyle = 'rgba(80,255,80,0.20)'
        ctx.fillRect(sx - pw/2 - 8, sy - ph/2 - 8, pw + 16, ph + 16)
      }

      // Paddle face
      ctx.fillStyle = hitFlash > 0 ? '#aaffaa' : '#dd2222'
      ctx.fillRect(sx - pw/2, sy - ph/2, pw, ph)

      // Grip tape stripes
      ctx.fillStyle = hitFlash > 0 ? '#88cc88' : '#aa1111'
      for (let i = 0; i < 3; i++) {
        ctx.fillRect(sx - pw/2 + 6 + i * 10, sy - ph/2, 4, ph)
      }

      // Handle
      ctx.fillStyle = '#553300'
      ctx.fillRect(sx - 5, sy + ph/2, 10, 14)
    }

    function drawHUD() {
      // Score box background
      ctx.fillStyle = '#000000'
      ctx.fillRect(W/2 - 68, 6, 136, 44)

      // Player side
      ctx.fillStyle = '#3a0000'
      ctx.fillRect(W/2 - 66, 8, 58, 40)
      // CPU side
      ctx.fillStyle = '#00003a'
      ctx.fillRect(W/2 + 8, 8, 58, 40)

      // Score numbers
      ctx.textAlign = 'center'
      ctx.font = 'bold 26px monospace'
      ctx.fillStyle = '#ff6666'
      ctx.fillText(scoreP, W/2 - 36, 36)
      ctx.fillStyle = '#6688ff'
      ctx.fillText(scoreO, W/2 + 36, 36)
      ctx.fillStyle = '#888888'
      ctx.fillText('—', W/2, 36)

      ctx.font = '9px monospace'
      ctx.fillStyle = '#888888'
      ctx.fillText('YOU', W/2 - 36, 52)
      ctx.fillText('CPU', W/2 + 36, 52)

      // Serve/controls hint
      if (phase === 'serve') {
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.fillRect(W/2 - 180, H/2 - 36, 360, 68)
        ctx.fillStyle = '#ffff44'
        ctx.font = 'bold 17px monospace'
        ctx.fillText('PRESS SPACE TO SERVE', W/2, H/2 - 10)
        ctx.fillStyle = '#aaaaaa'
        ctx.font = '11px monospace'
        ctx.fillText('← → MOVE   SPACE TO HIT', W/2, H/2 + 18)
      }

      // Hit prompt (flashing)
      if (hitWindowOpen && phase === 'play') {
        const flash = Math.floor(Date.now() / 120) % 2 === 0
        if (flash) {
          ctx.fillStyle = '#44ff44'
          ctx.font = 'bold 20px monospace'
          ctx.fillText('▶  HIT!  ◀', W/2, H - 38)
        }
      }

      // Point / fault message
      if (msgTimer > 0 && msgText !== 'NICE!') {
        const alpha = Math.min(1, msgTimer / 18)
        ctx.globalAlpha = alpha
        ctx.font = 'bold 44px monospace'
        ctx.fillStyle = msgText === 'POINT!' ? '#66ff44' : '#ff3333'
        ctx.fillText(msgText, W/2, H/2 + 30)
        ctx.globalAlpha = 1
      }

      ctx.textAlign = 'left'
    }

    // ── Main loop ─────────────────────────────────────────────────────────
    let animId

    function loop() {
      update()
      ctx.clearRect(0, 0, W, H)
      drawScene()
      drawNet()
      drawBall()
      drawOpponent()
      drawPlayer()
      drawHUD()
      animId = requestAnimationFrame(loop)
    }

    function onKeyDown(e) {
      if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault()
      keys[e.key] = true
    }
    function onKeyUp(e) { keys[e.key] = false }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    loop()

    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      justifyContent: 'center', alignItems: 'center',
      height: '100vh', background: '#0a0a0a',
    }}>
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        style={{ imageRendering: 'pixelated', border: '3px solid #222', display: 'block' }}
      />
      <p style={{ color: '#444', fontFamily: 'monospace', fontSize: 11, marginTop: 8 }}>
        PICKLEBALL · 8-BIT EDITION
      </p>
    </div>
  )
}
