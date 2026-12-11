import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import {
  AlertCircle,
  Check,
  Crop,
  ImagePlus,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { getTrainingCoverVisual } from '../lib/media'
import {
  clamp,
  computeCoverPreviewLayout,
  DEFAULT_COVER_CROP,
  validateCoverSourceFile,
  type CoverCropState,
} from '../lib/serviceCover'
import './ServiceCoverField.css'

export type CoverEditorSelection = {
  sourceUrl: string
  naturalWidth: number
  naturalHeight: number
  crop: CoverCropState
}

type ServiceCoverFieldProps = {
  existingCoverUrl?: string | null
  categorySlug?: string | null
  discipline?: string | null
  removedByAdminAt?: string | null
  removalReason?: string | null
  selection: CoverEditorSelection | null
  removed: boolean
  disabled?: boolean
  onSelectionChange: (next: CoverEditorSelection | null) => void
  onRemovedChange: (removed: boolean) => void
}

export function ServiceCoverField({
  existingCoverUrl,
  categorySlug,
  discipline,
  removedByAdminAt,
  removalReason,
  selection,
  removed,
  disabled = false,
  onSelectionChange,
  onRemovedChange,
}: ServiceCoverFieldProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startOffsetX: number
    startOffsetY: number
  } | null>(null)

  const [framing, setFraming] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!selection) setFraming(false)
  }, [selection])

  const fallbackVisual = getTrainingCoverVisual({
    variant: 'cover',
    categorySlug,
    discipline,
  })

  const hasSavedCover = Boolean(existingCoverUrl && !removed)
  const hasCustomCover = Boolean(selection || hasSavedCover)

  const openPicker = () => {
    if (disabled) return
    inputRef.current?.click()
  }

  const acceptFile = (file: File | null | undefined) => {
    if (!file || disabled) return
    const validationError = validateCoverSourceFile(file)
    if (validationError) {
      setError(validationError)
      return
    }
    const objectUrl = URL.createObjectURL(file)
    const probe = new Image()
    probe.onload = () => {
      if (selection?.sourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(selection.sourceUrl)
      }
      setError('')
      onRemovedChange(false)
      onSelectionChange({
        sourceUrl: objectUrl,
        naturalWidth: probe.naturalWidth || 1600,
        naturalHeight: probe.naturalHeight || 900,
        crop: DEFAULT_COVER_CROP,
      })
      setFraming(true)
    }
    probe.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setError('No pudimos abrir esta imagen.')
    }
    probe.src = objectUrl
  }

  const handleRemove = () => {
    if (disabled) return
    if (selection?.sourceUrl.startsWith('blob:')) {
      URL.revokeObjectURL(selection.sourceUrl)
    }
    setError('')
    setFraming(false)
    onSelectionChange(null)
    if (existingCoverUrl) onRemovedChange(true)
  }

  const updateCrop = (updater: (current: CoverCropState) => CoverCropState) => {
    if (!selection) return
    onSelectionChange({
      ...selection,
      crop: updater(selection.crop),
    })
  }

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!framing || !selection || disabled) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: selection.crop.offsetX,
      startOffsetY: selection.crop.offsetY,
    }
    setDragging(true)
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current
    if (!active || active.pointerId !== event.pointerId || !selection || !stageRef.current) return
    const rect = stageRef.current.getBoundingClientRect()
    if (!rect.width || !rect.height) return

    const dx = event.clientX - active.startX
    const dy = event.clientY - active.startY
    const sensitivityX = 2 / Math.max(1, rect.width * 0.55)
    const sensitivityY = 2 / Math.max(1, rect.height * 0.55)

    updateCrop((current) => ({
      ...current,
      offsetX: clamp(active.startOffsetX + dx * sensitivityX, -1, 1),
      offsetY: clamp(active.startOffsetY + dy * sensitivityY, -1, 1),
    }))
  }

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
  }

  const handleCropKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!framing || !selection || disabled) return
    const step = 0.08
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      updateCrop((c) => ({ ...c, offsetX: clamp(c.offsetX - step, -1, 1) }))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      updateCrop((c) => ({ ...c, offsetX: clamp(c.offsetX + step, -1, 1) }))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      updateCrop((c) => ({ ...c, offsetY: clamp(c.offsetY - step, -1, 1) }))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      updateCrop((c) => ({ ...c, offsetY: clamp(c.offsetY + step, -1, 1) }))
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      updateCrop((c) => ({ ...c, zoom: clamp(Number((c.zoom + 0.1).toFixed(2)), 1, 2.5) }))
    } else if (event.key === '-') {
      event.preventDefault()
      updateCrop((c) => ({ ...c, zoom: clamp(Number((c.zoom - 0.1).toFixed(2)), 1, 2.5) }))
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDropActive(false)
    acceptFile(event.dataTransfer.files?.[0])
  }

  const previewLayout = selection
    ? computeCoverPreviewLayout(selection.naturalWidth, selection.naturalHeight, selection.crop)
    : null

  return (
    <div className="service-cover-field">
      <div className="service-cover-head">
        <label htmlFor={inputId}>Portada</label>
        <span className="service-cover-spec">16:9, hasta 5 MB</span>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        className="sr-only"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled}
        onChange={(event) => {
          acceptFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />

      <div
        ref={stageRef}
        className={[
          'service-cover-stage',
          framing ? 'is-framing' : '',
          dragging ? 'is-dragging' : '',
          dropActive ? 'is-drop-active' : '',
          !hasCustomCover ? 'is-default' : '',
        ].filter(Boolean).join(' ')}
        tabIndex={framing ? 0 : undefined}
        role={framing ? 'application' : undefined}
        aria-label={framing ? 'Encuadre de portada 16:9. Arrastra o usa las flechas para ajustar.' : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleCropKeyDown}
        onDragOver={(event) => {
          event.preventDefault()
          if (!disabled) setDropActive(true)
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={handleDrop}
      >
        {selection && previewLayout ? (
          <img
            src={selection.sourceUrl}
            alt="Vista previa de la portada"
            draggable={false}
            className="service-cover-crop-img"
            style={{
              width: `${previewLayout.widthPercent}%`,
              height: `${previewLayout.heightPercent}%`,
              transform: `translate3d(${previewLayout.translateXPercent}%, ${previewLayout.translateYPercent}%, 0)`,
            }}
          />
        ) : hasSavedCover && existingCoverUrl ? (
          <img
            src={existingCoverUrl}
            alt="Portada actual del entrenamiento"
            className="service-cover-static-img"
            decoding="async"
          />
        ) : (
          <picture className="service-cover-fallback">
            {fallbackVisual.avif && <source srcSet={fallbackVisual.avif} type="image/avif" />}
            <img
              src={fallbackVisual.src}
              alt=""
              className="service-cover-static-img"
              style={fallbackVisual.objectPosition ? { objectPosition: fallbackVisual.objectPosition } : undefined}
              decoding="async"
            />
          </picture>
        )}

        {framing && (
          <div className="service-cover-grid" aria-hidden="true">
            <span className="grid-v grid-v1" />
            <span className="grid-v grid-v2" />
            <span className="grid-h grid-h1" />
            <span className="grid-h grid-h2" />
          </div>
        )}

        {!hasCustomCover && (
          <div className="service-cover-empty-overlay">
            <button
              type="button"
              className="service-cover-upload-cta"
              onClick={openPicker}
              disabled={disabled}
            >
              <ImagePlus aria-hidden="true" />
              Subir portada
            </button>
          </div>
        )}
      </div>

      {framing && selection ? (
        <div className="service-cover-crop-bar">
          <div className="service-cover-zoom">
            <ZoomOut aria-hidden="true" />
            <input
              type="range"
              aria-label="Zoom de portada"
              min={1}
              max={2.5}
              step={0.02}
              value={selection.crop.zoom}
              disabled={disabled}
              onChange={(event) => {
                const nextZoom = Number(event.target.value)
                updateCrop((c) => ({ ...c, zoom: nextZoom }))
              }}
            />
            <ZoomIn aria-hidden="true" />
          </div>
          <div className="service-cover-actions">
            <button
              type="button"
              className="service-cover-btn"
              aria-label="Centrar encuadre"
              disabled={disabled}
              onClick={() => updateCrop(() => DEFAULT_COVER_CROP)}
            >
              <RotateCcw aria-hidden="true" />
              Centrar
            </button>
            <button
              type="button"
              className="service-cover-btn is-primary"
              disabled={disabled}
              onClick={() => setFraming(false)}
            >
              <Check aria-hidden="true" />
              Listo
            </button>
          </div>
        </div>
      ) : hasCustomCover ? (
        <div className="service-cover-bar">
          <div className="service-cover-actions">
            {selection && (
              <button
                type="button"
                className="service-cover-btn"
                onClick={() => setFraming(true)}
                disabled={disabled}
              >
                <Crop aria-hidden="true" />
                Encuadrar
              </button>
            )}
            <button
              type="button"
              className="service-cover-btn"
              onClick={openPicker}
              disabled={disabled}
            >
              <ImagePlus aria-hidden="true" />
              Cambiar
            </button>
          </div>
          <button
            type="button"
            className="service-cover-btn is-danger"
            onClick={handleRemove}
            disabled={disabled}
          >
            <Trash2 aria-hidden="true" />
            Quitar
          </button>
        </div>
      ) : null}

      {removedByAdminAt && !hasCustomCover && (
        <p className="service-cover-moderation-note" role="status">
          <AlertCircle aria-hidden="true" />
          <span>
            Portada retirada por moderación
            {removalReason ? `: ${removalReason}` : '.'}
          </span>
        </p>
      )}

      {error && (
        <p className="field-error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
