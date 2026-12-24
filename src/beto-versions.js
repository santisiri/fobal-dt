// Keep the in-game labels and the capture and performance scripts on the
// same pair. Nueve also needs the angular reference from Perfiles.
export const betoVersions = {
  retrato: { label: 'Retrato', file: 'beto-retrato.bin' },
  entrenado: {
    base: 'retrato',
    label: 'Entrenado',
    file: 'beto-gpu.bin',
    ready: 'hasTrained',
    title: 'Ver el ajuste entrenado con fotos',
  },
  perfiles: {
    base: 'entrenado',
    label: 'Perfiles',
    file: 'beto-perfiles.bin',
    ready: 'hasProfiles',
    title: 'Ver el ajuste para ambos perfiles',
  },
  nueve: {
    base: 'perfiles',
    label: '9 fotos',
    file: 'beto-nueve.bin',
    ready: 'hasNine',
    title: 'Ver el ajuste con nueve fotos',
  },
  imagen: {
    base: 'nueve',
    label: 'ChatGPT Image',
    file: 'beto-imagen.bin',
    gestures: 'beto-gestos.bin',
    ready: 'hasImage',
    title: 'Ver las gaussianas ajustadas a las vistas de ChatGPT Image',
  },
  detalle: {
    base: 'imagen',
    label: 'Detalle',
    ready: 'hasDetail',
    title: 'Ver ojos, pelo y boca en detalle',
  },
  macro: {
    base: 'detalle',
    label: 'Macro',
    ready: 'hasMacro',
    title: 'Ver dientes, párpados y patillas de cerca',
  },
  fino: {
    base: 'macro',
    label: 'Fino',
    ready: 'hasFine',
    title: 'Ver los molares, la boca al gritar y las orejas de perfil',
  },
  boveda: {
    base: 'fino',
    label: 'Bóveda',
    ready: 'hasVault',
    title: 'Ver las gaussianas de los dientes posteriores y el paladar',
  },
  integral: {
    base: 'boveda',
    label: 'Integral',
    ready: 'hasIntegral',
    title: 'Ver el ajuste conjunto de la lengua, las encías, los dientes y el paladar',
  },
  volumen: {
    base: 'integral',
    label: 'Volumen',
    ready: 'hasVolume',
    file: 'beto-volumen.bin',
    title: 'Ver las gaussianas del rostro desde distintos ángulos',
  },
  libre: {
    base: 'volumen',
    label: 'Libre',
    ready: 'hasFree',
    file: 'beto-libre.bin',
    title: 'Ver las gaussianas entrenadas con expresiones de ambos perfiles',
  },
  video: {
    base: 'libre',
    label: 'Video',
    ready: 'hasVideo',
    file: 'beto-video.bin',
    title: 'Ver las gaussianas entrenadas con fotogramas de HappyWan',
  },
}

// Both controls must name the version the renderer can actually select.
// A missing oral cloud may also mean its predecessor is unavailable.
export function betoReference(mode, stage) {
  let base = betoVersions[mode]?.base
  while (betoVersions[base]?.ready && !stage[betoVersions[base].ready]) base = betoVersions[base].base
  return base
}

// Each comparison inherits the pose controls of its predecessor.
export function betoLayers(mode) {
  const video = mode === 'video'
  const free = video || mode === 'libre'
  const volume = free || mode === 'volumen'
  const integral = volume || mode === 'integral'
  const vault = integral || mode === 'boveda'
  const fine = vault || mode === 'fino'
  const macro = fine || mode === 'macro'
  const detail = macro || mode === 'detalle'
  const image = detail || mode === 'imagen'
  const nine = image || mode === 'nueve'
  const profiles = nine || mode === 'perfiles'
  const trained = profiles || mode === 'entrenado'
  const portrait = trained || mode === 'retrato'
  return {
    portrait,
    trained,
    profiles,
    nine,
    image,
    detail,
    macro,
    fine,
    vault,
    integral,
    volume,
    free,
    video,
  }
}
