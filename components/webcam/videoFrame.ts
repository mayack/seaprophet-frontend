/**
 * Draw the video's current frame onto the canvas (the frozen preview behind
 * the tap-to-play overlay). Needs a DECODED frame (readyState >=
 * HAVE_CURRENT_DATA); returns false when none exists yet.
 */
function captureFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement | null
): boolean {
  if (!canvas || video.videoWidth === 0 || video.readyState < 2) return false
  try {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    return true
  } catch {
    // Cross-origin taint only blocks readback, not drawing — but be safe:
    // a blank canvas just means a dark backdrop.
    return false
  }
}

/**
 * Freeze the video's frame onto the canvas. When autoplay was blocked before a
 * frame was decoded, ask the element to decode one without playing and capture
 * it as soon as it lands.
 */
export function freezeFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement | null,
  isStale: () => boolean
): void {
  if (captureFrame(video, canvas)) return

  video.preload = 'auto'
  const onFrame = (): void => {
    if (!isStale()) captureFrame(video, canvas)
  }
  video.addEventListener('loadeddata', onFrame, { once: true })
  if ('requestVideoFrameCallback' in video) {
    video.requestVideoFrameCallback(onFrame)
  }
}
