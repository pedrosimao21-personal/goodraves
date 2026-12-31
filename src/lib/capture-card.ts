const CAPTURE_SCALE = 3

// html2canvas finds each font's baseline with a hidden <div><img></div> it adds to <body>. Our
// global `img { display: block }` puts that image on its own line, which drew all text too low
// and cut it off, so the probe image goes back to inline while the capture runs.
const PROBE_FIX = 'body > div[style*="visibility: hidden"] > img { display: inline !important; }'

/** Draws an element as a PNG data URL. `background` fills what the element leaves transparent. */
export async function captureCardAsPng(element: HTMLElement, background: string): Promise<string> {
  const html2canvas = (await import('html2canvas')).default
  const probeFix = document.createElement('style')
  probeFix.textContent = PROBE_FIX
  document.head.appendChild(probeFix)
  try {
    const canvas = await html2canvas(element, { backgroundColor: background, scale: CAPTURE_SCALE, useCORS: true, logging: false })
    return canvas.toDataURL('image/png')
  } finally {
    probeFix.remove()
  }
}
