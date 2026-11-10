import { createSignal } from 'solid-js'
import DaucusModal from '../daucus/DaucusModal'
import { t } from '../i18n'

const STAGE = 280
const OUT = 256
const MIN_ZOOM = 1
const MAX_ZOOM = 4

export interface AvatarCropperProps {
  src: string
  onCancel: () => void
  onConfirm: (dataUrl: string) => void
}

export default function AvatarCropper(props: AvatarCropperProps) {
  let imgRef: HTMLImageElement | undefined

  const [natW, setNatW] = createSignal(0)
  const [natH, setNatH] = createSignal(0)
  const [dx, setDx] = createSignal(0)
  const [dy, setDy] = createSignal(0)
  const [zoom, setZoom] = createSignal(1)

  const baseK = (): number => (natW() && natH() ? STAGE / Math.min(natW(), natH()) : 0)
  const dispW = (): number => natW() * baseK()
  const dispH = (): number => natH() * baseK()

  function clamp(nx: number, ny: number, scale: number): { x: number; y: number } {
    const maxX = Math.max(0, (dispW() * scale) / 2 - STAGE / 2)
    const maxY = Math.max(0, (dispH() * scale) / 2 - STAGE / 2)
    return {
      x: Math.min(maxX, Math.max(-maxX, nx)),
      y: Math.min(maxY, Math.max(-maxY, ny))
    }
  }

  function onLoad(): void {
    if (!imgRef) return
    setNatW(imgRef.naturalWidth)
    setNatH(imgRef.naturalHeight)
    const c = clamp(0, 0, zoom())
    setDx(c.x)
    setDy(c.y)
  }

  let dragging = false
  let startX = 0
  let startY = 0
  let baseDx = 0
  let baseDy = 0

  function onDown(e: PointerEvent): void {
    dragging = true
    startX = e.clientX
    startY = e.clientY
    baseDx = dx()
    baseDy = dy()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function onMove(e: PointerEvent): void {
    if (!dragging) return
    const c = clamp(baseDx + (e.clientX - startX), baseDy + (e.clientY - startY), zoom())
    setDx(c.x)
    setDy(c.y)
  }
  function onUp(e: PointerEvent): void {
    dragging = false
    ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
  }

  function applyZoom(next: number): void {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    setZoom(z)
    const c = clamp(dx(), dy(), z)
    setDx(c.x)
    setDy(c.y)
  }
  function onWheel(e: WheelEvent): void {
    e.preventDefault()
    applyZoom(zoom() + (e.deltaY < 0 ? 0.15 : -0.15))
  }

  function reset(): void {
    setZoom(1)
    const c = clamp(0, 0, 1)
    setDx(c.x)
    setDy(c.y)
  }

  function confirm(): void {
    if (!imgRef || !natW()) return
    const ratio = OUT / STAGE
    const canvas = document.createElement('canvas')
    canvas.width = OUT
    canvas.height = OUT
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const scale = zoom()
    const dw = dispW() * scale
    const dh = dispH() * scale
    const vx = (STAGE / 2 + dx() - dw / 2) * ratio
    const vy = (STAGE / 2 + dy() - dh / 2) * ratio
    ctx.drawImage(imgRef, vx, vy, dw * ratio, dh * ratio)
    props.onConfirm(canvas.toDataURL('image/png'))
  }

  const imgStyle = (): Record<string, string> => ({
    width: `${dispW()}px`,
    height: `${dispH()}px`,
    transform: `translate(-50%, -50%) translate(${dx()}px, ${dy()}px) scale(${zoom()})`
  })

  return (
    <DaucusModal
      title={t('personal.cropTitle')}
      width={STAGE + 64}
      onClose={props.onCancel}
      footer={
        <>
          <button class="btn" onClick={props.onCancel}>
            {t('daucus.cancel')}
          </button>
          <button class="btn primary" disabled={!natW()} onClick={confirm}>
            {t('daucus.ok')}
          </button>
        </>
      }
    >
      <div class="crop-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel}>
        <img ref={imgRef} src={props.src} alt="" draggable={false} onLoad={onLoad} style={imgStyle()} />
        <div class="crop-ring" />
      </div>
      <div class="crop-bar">
        <button class="btn sm" onClick={reset} disabled={!natW()}>
          {t('personal.cropReset')}
        </button>
        <input
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom()}
          disabled={!natW()}
          onInput={(e) => applyZoom(Number(e.currentTarget.value))}
        />
      </div>
      <div class="crop-hint">{t('personal.cropHint')}</div>
    </DaucusModal>
  )
}
