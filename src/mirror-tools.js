// Keep shot selection separate from the optional renderer comparison.
// Neither control should take over the avatar's expression or play a clip.
export function addMirrorTools(screen, canvas, close, changeShot, compare = false) {
  const tools = document.createElement('div')
  tools.id = 'beto-study'
  tools.className = 'mirror-tools'
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', 'Vista del espejo')
  if (compare && canvas.dataset.cloud === 'ready') {
    for (const [mode, label] of [
      ['happywan-prev', 'Anterior'],
      ['vivo', 'Puntos'],
      ['happywan', 'Nube 3D'],
    ]) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.beto = mode
      button.textContent = label
      button.setAttribute('aria-pressed', String(mode === 'happywan'))
      button.onclick = () => {
        canvas.dataset.skipCloud = String(mode === 'happywan-prev')
        canvas.dataset.cloudInspect = String(mode === 'vivo')
        for (const option of tools.querySelectorAll('[data-beto]')) {
          option.setAttribute('aria-pressed', String(option === button))
        }
      }
      tools.append(button)
    }
  }
  const shot = document.createElement('button')
  shot.id = 'beto-shot'
  shot.type = 'button'
  function update() {
    shot.setAttribute('aria-pressed', String(close))
    shot.textContent = close ? 'Alejar' : 'Acercar'
    shot.title = close ? 'Ver el plano medio' : 'Volver al primer plano'
  }
  update()
  shot.onclick = () => {
    close = !close
    update()
    changeShot(close)
  }
  tools.append(shot)
  screen.querySelector('.brand').after(tools)
}
