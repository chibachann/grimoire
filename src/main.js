/* ============================================================
   GEHENNA CODEX — main.js
   - Fog canvas (霧パーティクル)
   - Typewriter (震える手書き)
   ============================================================ */

// ── Fog canvas ────────────────────────────────────────────────
const fogCanvas = document.getElementById('fog-canvas')
const fogCtx    = fogCanvas.getContext('2d')

let fogW, fogH
const FOG_PARTICLES = []
const FOG_COUNT = 18

function resizeFog() {
  fogW = fogCanvas.width  = window.innerWidth
  fogH = fogCanvas.height = window.innerHeight
}

function createFogParticle() {
  return {
    x:     Math.random() * (fogW || window.innerWidth),
    y:     Math.random() * (fogH || window.innerHeight),
    r:     80 + Math.random() * 160,
    vx:    (Math.random() - 0.5) * 0.18,
    vy:    (Math.random() - 0.5) * 0.08,
    alpha: 0.03 + Math.random() * 0.07,
  }
}

resizeFog()
window.addEventListener('resize', resizeFog)
for (let i = 0; i < FOG_COUNT; i++) FOG_PARTICLES.push(createFogParticle())

function drawFog() {
  fogCtx.clearRect(0, 0, fogW, fogH)

  FOG_PARTICLES.forEach(p => {
    p.x += p.vx
    p.y += p.vy

    // wrap around
    if (p.x < -p.r)   p.x = fogW + p.r
    if (p.x > fogW + p.r) p.x = -p.r
    if (p.y < -p.r)   p.y = fogH + p.r
    if (p.y > fogH + p.r) p.y = -p.r

    const grad = fogCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r)
    grad.addColorStop(0,   `rgba(212, 200, 185, ${p.alpha})`)
    grad.addColorStop(0.5, `rgba(180, 160, 140, ${p.alpha * 0.5})`)
    grad.addColorStop(1,   'rgba(0,0,0,0)')

    fogCtx.beginPath()
    fogCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
    fogCtx.fillStyle = grad
    fogCtx.fill()
  })

  requestAnimationFrame(drawFog)
}
drawFog()


// ── Typewriter (震える手書き) ──────────────────────────────────
const typeEl = document.querySelector('.typewriter')
if (typeEl) {
  const text  = typeEl.dataset.text
  let   index = 0

  function type() {
    if (index <= text.length) {
      typeEl.textContent = text.slice(0, index++)
      // 不均一な速度で「震える手」を再現
      const delay = 90 + Math.random() * 120 + (Math.random() > 0.9 ? 400 : 0)
      setTimeout(type, delay)
    }
  }
  setTimeout(type, 1200)
}
