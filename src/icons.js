const paths = {
  tune: '<path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/>',
  write: '<path d="m4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4"/>',
  idea: '<path d="M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9zm1 3h4"/>',
  send: '<path d="m3 10 18-7-7 18-3-8-8-3Zm8 3L21 3"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
  sound: '<path d="M12 4 6 9H3v6h3l6 5z"/><path d="M16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
  muted: '<path d="M12 4 6 9H3v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
  full: '<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
  shrink: '<path d="M4 10h6V4m4 0v6h6m0 4h-6v6m-4 0v-6H4"/>',
  pause: '<path d="M8.5 5.5v13m7-13v13" stroke-width="3.5" stroke-linecap="butt"/>',
  play: '<path d="M6 3 20 12 6 21z" fill="currentColor"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/>',
  arrow: '<path d="M2.8 12h18m-7-7 7 7-7 7" stroke-width="2.4"/>',
  repeat: '<path d="M3.5 4v6h6"/><path d="M4 10a8.5 8.5 0 1 1 .5 6"/>',
  swap: '<path d="M3 7h17l-4-4m5 14H4l4 4"/>',
  center: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><circle cx="12" cy="12" r="3"/>',
  splats:
    '<path stroke-width="3.4" d="M9 5h.01M16 6h.01M5 12h.01M19 12h.01M8 18h.01M15 19h.01"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>',
  players:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1.7A4.3 4.3 0 0 1 6.3 14h5.4a4.3 4.3 0 0 1 4.3 4.3V20M16 5a3.4 3.4 0 0 1 0 6.5m2 3a4.4 4.4 0 0 1 4 4.3V20"/>',
  pin: '<path d="M19.7 10c0 5.6-7.7 12-7.7 12s-7.7-6.4-7.7-12a7.7 7.7 0 1 1 15.4 0Z"/><circle cx="12" cy="10" r="2.6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l4 2.3"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  back: '<path d="m10 5-7 7 7 7M4 12h17"/>',
  pitch:
    '<rect x="2" y="5" width="20" height="14" rx="1"/><circle cx="12" cy="12" r="3"/><path d="M12 5v14M2 9h3v6H2m20-6h-3v6h3"/>',
}
export function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" width="24" height="24" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" fill="none" stroke="currentColor" aria-hidden="true">' +
    paths[name] +
    '</svg>'
  )
}

export function tool(el, name, label) {
  el.innerHTML = icon(name)
  el.title = label
  el.setAttribute('aria-label', label)
}
