import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Award,
  Check,
  Copy,
  CreditCard,
  Download,
  Dumbbell,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Lock,
  Palette,
  RectangleVertical,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  buildExportFilename,
  exportPromoPdf,
  exportPromoPng,
  loadImageCorsSafe,
  renderPromoPiece,
} from '../lib/promoRenderer'
import {
  buildPromoTargetUrl,
  DEFAULT_PROMO_STUDIO_CONFIG,
  deletePromoStudioPhoto,
  fetchPromoStudioState,
  getPromoFormatSpec,
  preparePromoPhotoBase64,
  PROMO_ACCENT_PRESETS,
  PROMO_FONT_PAIRS,
  PROMO_FORMATS,
  PROMO_PALETTES,
  resolvePromoCopy,
  resolvePromoPhotoUrl,
  savePromoStudioConfig,
  uploadPromoStudioPhoto,
  type PromoCoachContext,
  type PromoContentMode,
  type PromoFormat,
  type PromoLayoutVariant,
  type PromoPhotoSource,
  type PromoQrAlignment,
  type PromoServiceSummary,
  type PromoStudioConfig,
  type PromoStudioState,
} from '../lib/promoStudio'
import { sanitizePublicSocialLinks, SOCIAL_PLATFORMS, type SocialPlatform } from '../lib/socialLinks'
import './CoachPromoStudio.css'

type ControlTab = 'content' | 'style'

const FORMAT_ICONS: Record<PromoFormat, typeof Smartphone> = {
  story: Smartphone,
  post: RectangleVertical,
  poster: FileText,
  card: CreditCard,
}

const CONTENT_MODE_OPTIONS: ReadonlyArray<{
  id: PromoContentMode
  label: string
  icon: typeof UserRound
}> = [
  { id: 'profile', label: 'Perfil', icon: UserRound },
  { id: 'training', label: 'Entrenamiento', icon: Dumbbell },
  { id: 'recognition', label: 'Reconocimiento', icon: Award },
]

const LAYOUT_OPTIONS: ReadonlyArray<{
  id: PromoLayoutVariant
  label: string
}> = [
  { id: 'hero-top', label: 'Titular arriba' },
  { id: 'qr-top', label: 'QR arriba' },
  { id: 'split', label: 'Dividida' },
]

const QR_ALIGN_OPTIONS: ReadonlyArray<{
  id: PromoQrAlignment
  label: string
  icon: typeof AlignLeft
}> = [
  { id: 'left', label: 'Izquierda', icon: AlignLeft },
  { id: 'center', label: 'Centro', icon: AlignCenter },
  { id: 'right', label: 'Derecha', icon: AlignRight },
]

function LayoutMiniIcon({ variant }: { variant: PromoLayoutVariant }) {
  if (variant === 'qr-top') {
    return (
      <svg className="promo-layout-glyph" viewBox="0 0 36 44" aria-hidden="true">
        <rect x="4" y="4" width="28" height="11" rx="2.5" fill="currentColor" opacity="0.22" />
        <rect x="21" y="6.5" width="8" height="6" rx="1.2" fill="currentColor" />
        <rect x="4" y="19" width="20" height="3" rx="1.5" fill="currentColor" opacity="0.7" />
        <rect x="4" y="25" width="28" height="15" rx="3" fill="currentColor" opacity="0.16" />
      </svg>
    )
  }
  if (variant === 'split') {
    return (
      <svg className="promo-layout-glyph" viewBox="0 0 36 44" aria-hidden="true">
        <rect x="4" y="4" width="22" height="3.5" rx="1.5" fill="currentColor" opacity="0.7" />
        <rect x="4" y="11" width="14" height="17" rx="2.5" fill="currentColor" opacity="0.22" />
        <rect x="20" y="11" width="12" height="17" rx="2.5" fill="currentColor" opacity="0.14" />
        <rect x="4" y="31" width="28" height="9" rx="2.5" fill="currentColor" opacity="0.2" />
        <rect x="23" y="33" width="6.5" height="5" rx="1" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg className="promo-layout-glyph" viewBox="0 0 36 44" aria-hidden="true">
      <rect x="4" y="4" width="28" height="16" rx="3" fill="currentColor" opacity="0.22" />
      <rect x="4" y="23" width="22" height="3.5" rx="1.5" fill="currentColor" opacity="0.7" />
      <rect x="4" y="29" width="28" height="11" rx="2.5" fill="currentColor" opacity="0.16" />
      <rect x="22" y="31.5" width="7.5" height="6" rx="1.2" fill="currentColor" />
    </svg>
  )
}

export type CoachPromoStudioProps = {
  coach: PromoCoachContext
  services: PromoServiceSummary[]
  isVerified: boolean
  onOpenTab?: (tab: string) => void
}

export function CoachPromoStudio({
  coach,
  services,
  isVerified,
  onOpenTab,
}: CoachPromoStudioProps) {
  const [studio, setStudio] = useState<PromoStudioState | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)

  const [config, setConfig] = useState<PromoStudioConfig>(DEFAULT_PROMO_STUDIO_CONFIG)
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => JSON.stringify(DEFAULT_PROMO_STUDIO_CONFIG))
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string | null>(null)

  const [controlTab, setControlTab] = useState<ControlTab>('content')
  const [saving, setSaving] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [photoImage, setPhotoImage] = useState<HTMLImageElement | null>(null)
  const [fontsReadyTick, setFontsReadyTick] = useState(0)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const activeServices = useMemo(
    () => services.filter((item) => item && item.id),
    [services],
  )

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    void fetchPromoStudioState()
      .then((data) => {
        if (!active) return
        setStudio(data)
        const nextConfig = { ...DEFAULT_PROMO_STUDIO_CONFIG, ...data.config }
        if (nextConfig.content_mode === 'training' && !nextConfig.service_id && activeServices[0]) {
          nextConfig.service_id = activeServices[0].id
        }
        setConfig(nextConfig)
        setSavedSnapshot(JSON.stringify(nextConfig))
        setCustomPhotoUrl(data.custom_photo_url || null)
        setLoading(false)
      })
      .catch((error) => {
        if (!active) return
        setLoadError(error instanceof Error ? error.message : 'No pudimos cargar el Estudio de promoción.')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [attempt, coach.userId])

  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return
    let active = true
    void document.fonts.ready.then(() => {
      if (active) setFontsReadyTick((n) => n + 1)
    })
    return () => {
      active = false
    }
  }, [])

  const selectedService = useMemo(() => {
    if (config.content_mode !== 'training') return null
    if (config.service_id) {
      const match = activeServices.find((item) => item.id === config.service_id)
      if (match) return match
    }
    return activeServices[0] || null
  }, [activeServices, config.content_mode, config.service_id])

  const effectiveVerified = studio ? studio.verified : isVerified
  const advancedUnlocked = Boolean(studio?.advanced_unlocked)
  const formatSpec = getPromoFormatSpec(config.format)

  const activeRecognitions = useMemo(() => {
    if (!studio) return []
    const byId = new Map(studio.recognitions.map((item) => [item.id, item]))
    return config.selected_recognitions
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
  }, [studio, config.selected_recognitions])

  const targetUrl = useMemo(
    () =>
      buildPromoTargetUrl(
        coach.userId,
        config.content_mode,
        selectedService,
        studio?.referral_code,
      ),
    [coach.userId, config.content_mode, selectedService, studio?.referral_code],
  )

  const resolvedPhotoUrl = useMemo(
    () => resolvePromoPhotoUrl(config, coach, selectedService, customPhotoUrl),
    [config, coach, selectedService, customPhotoUrl],
  )

  useEffect(() => {
    let active = true
    if (!resolvedPhotoUrl) {
      setPhotoImage(null)
      return
    }
    void loadImageCorsSafe(resolvedPhotoUrl).then((img) => {
      if (active) setPhotoImage(img)
    })
    return () => {
      active = false
    }
  }, [resolvedPhotoUrl])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !studio || !effectiveVerified) return
    renderPromoPiece(canvas, {
      coach,
      config,
      selectedService,
      recognitions: activeRecognitions,
      internalRank: studio.internal_rank,
      targetUrl,
      referralCode: studio.referral_code,
      photoImage,
    })
  }, [
    studio,
    effectiveVerified,
    coach,
    config,
    selectedService,
    activeRecognitions,
    targetUrl,
    photoImage,
    fontsReadyTick,
  ])

  const sanitizedSocials = useMemo(
    () => sanitizePublicSocialLinks(coach.socialLinks),
    [coach.socialLinks],
  )
  const configuredSocialPlatforms = useMemo(
    () => SOCIAL_PLATFORMS.filter((item) => Boolean(sanitizedSocials[item.key])),
    [sanitizedSocials],
  )

  const resolvedDefaults = useMemo(
    () =>
      resolvePromoCopy(
        coach,
        { ...config, custom_headline: null, custom_subtitle: null, custom_cta: null },
        selectedService,
        activeRecognitions,
        studio?.internal_rank || null,
      ),
    [coach, config, selectedService, activeRecognitions, studio?.internal_rank],
  )

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(config) !== savedSnapshot,
    [config, savedSnapshot],
  )

  const patchConfig = (patch: Partial<PromoStudioConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }))
  }

  const handleSelectContentMode = (mode: PromoContentMode) => {
    if (mode === 'training') {
      const nextService =
        activeServices.find((item) => item.id === config.service_id) || activeServices[0] || null
      const nextPhoto: PromoPhotoSource =
        config.photo_source === 'custom' && customPhotoUrl
          ? 'custom'
          : nextService?.cover_url
            ? 'service_cover'
            : config.photo_source === 'none'
              ? 'none'
              : 'avatar'
      patchConfig({
        content_mode: mode,
        service_id: nextService?.id || null,
        photo_source: nextPhoto,
      })
      return
    }
    patchConfig({
      content_mode: mode,
      photo_source: config.photo_source === 'service_cover' ? 'avatar' : config.photo_source,
    })
  }

  const handleSelectService = (serviceId: string) => {
    const nextService = activeServices.find((item) => item.id === serviceId) || null
    const nextPhoto: PromoPhotoSource =
      config.photo_source === 'custom' && customPhotoUrl
        ? 'custom'
        : nextService?.cover_url
          ? 'service_cover'
          : config.photo_source === 'none'
            ? 'none'
            : 'avatar'
    patchConfig({ service_id: serviceId || null, photo_source: nextPhoto })
  }

  const toggleRecognition = (recId: string) => {
    setConfig((prev) => {
      const exists = prev.selected_recognitions.includes(recId)
      if (exists) {
        return {
          ...prev,
          selected_recognitions: prev.selected_recognitions.filter((id) => id !== recId),
        }
      }
      if (prev.selected_recognitions.length >= 4) {
        toast.info('Puedes mostrar hasta 4 reconocimientos en una misma pieza.')
        return prev
      }
      return {
        ...prev,
        selected_recognitions: [...prev.selected_recognitions, recId],
      }
    })
  }

  const toggleSocialPlatform = (platform: SocialPlatform) => {
    setConfig((prev) => {
      const exists = prev.selected_social_platforms.includes(platform)
      const next = exists
        ? prev.selected_social_platforms.filter((item) => item !== platform)
        : [...prev.selected_social_platforms, platform]
      return { ...prev, selected_social_platforms: next }
    })
  }

  const handleSaveConfig = async () => {
    if (saving) return
    setSaving(true)
    try {
      const res = await savePromoStudioConfig(config)
      const persisted = { ...DEFAULT_PROMO_STUDIO_CONFIG, ...res.config }
      setConfig(persisted)
      setSavedSnapshot(JSON.stringify(persisted))
      toast.success('Configuración guardada')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la configuración.')
    } finally {
      setSaving(false)
    }
  }

  const handleUploadPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploadingPhoto(true)
    try {
      const prepared = await preparePromoPhotoBase64(file)
      const uploaded = await uploadPromoStudioPhoto(prepared.base64)
      setCustomPhotoUrl(uploaded.custom_photo_url || prepared.previewUrl)
      patchConfig({ photo_source: 'custom' })
      toast.success('Foto propia cargada')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No pudimos subir esta imagen.')
    } finally {
      setUploadingPhoto(false)
    }
  }

  const handleRemoveCustomPhoto = async () => {
    setUploadingPhoto(true)
    try {
      await deletePromoStudioPhoto()
      setCustomPhotoUrl(null)
      if (config.photo_source === 'custom') {
        patchConfig({ photo_source: 'avatar' })
      }
      toast.success('Foto propia eliminada')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo quitar la foto.')
    } finally {
      setUploadingPhoto(false)
    }
  }

  const handleDownload = async (kind: 'png' | 'pdf') => {
    const canvas = canvasRef.current
    if (!canvas || exporting) return
    setExporting(kind)
    try {
      if (typeof document !== 'undefined' && 'fonts' in document) {
        await document.fonts.ready
      }
      renderPromoPiece(canvas, {
        coach,
        config,
        selectedService,
        recognitions: activeRecognitions,
        internalRank: studio?.internal_rank || null,
        targetUrl,
        referralCode: studio?.referral_code,
        photoImage,
      })
      const filename = buildExportFilename(coach.displayName, config.format, kind)
      if (kind === 'png') {
        await exportPromoPng(canvas, filename)
        toast.success('Imagen PNG descargada')
      } else {
        await exportPromoPdf(canvas, config.format, filename)
        toast.success('Archivo PDF descargado')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No pudimos exportar esta pieza.')
    } finally {
      setExporting(null)
    }
  }

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl)
      setCopiedUrl(true)
      toast.success('Enlace con referido copiado')
      window.setTimeout(() => setCopiedUrl(false), 1800)
    } catch {
      toast.error('No se pudo copiar el enlace.')
    }
  }

  const openSection = (tabKey: string) => {
    if (onOpenTab) {
      onOpenTab(tabKey)
    }
  }

  if (loading) {
    return (
      <div className="promo-studio-loading" role="status">
        <LoaderCircle className="spin" aria-hidden="true" /> Preparando el Estudio de promoción…
      </div>
    )
  }

  if (loadError || !studio) {
    return (
      <section className="promo-studio-gate">
        <h2 className="form-title">Estudio de promoción</h2>
        <p className="form-error" role="alert">
          {loadError || 'No pudimos cargar el Estudio de promoción.'}
        </p>
        <button
          type="button"
          className="button button-outline button-md"
          onClick={() => setAttempt((n) => n + 1)}
        >
          <RefreshCw size={16} aria-hidden="true" /> Reintentar
        </button>
      </section>
    )
  }

  if (!effectiveVerified) {
    return (
      <section className="promo-studio-gate" aria-labelledby="promo-gate-title">
        <span className="promo-gate-icon" aria-hidden="true">
          <ShieldCheck size={22} />
        </span>
        <h2 id="promo-gate-title" className="form-title">Estudio de promoción</h2>
        <p className="promo-gate-copy">
          Se activa en cuanto verifiquemos tu perfil profesional. Desde aquí podrás descargar historias, publicaciones, carteles A4 y tarjetas con tu código QR.
        </p>
        {onOpenTab ? (
          <button
            type="button"
            className="button button-primary button-md"
            onClick={() => openSection('validation')}
          >
            Revisar validación
          </button>
        ) : (
          <Link className="button button-primary button-md" to="/profesional?tab=validation">
            Revisar validación
          </Link>
        )}
      </section>
    )
  }

  const hasCustomText = Boolean(
    config.custom_headline || config.custom_subtitle || config.custom_cta,
  )
  const shortDisplayUrl = targetUrl.replace(/^https?:\/\//, '')

  return (
    <section className="promo-studio" aria-labelledby="promo-studio-title">
      <header className="promo-studio-head">
        <div className="promo-studio-head-title">
          <h2 id="promo-studio-title" className="form-title">Estudio de promoción</h2>
        </div>

        <div className="promo-studio-head-actions">
          <button
            type="button"
            className={`button button-md ${hasUnsavedChanges ? 'button-outline is-dirty' : 'button-outline'}`}
            onClick={handleSaveConfig}
            disabled={saving || !hasUnsavedChanges}
          >
            {saving ? (
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
            ) : hasUnsavedChanges ? (
              <Save size={16} aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            <span>{saving ? 'Guardando…' : hasUnsavedChanges ? 'Guardar ajustes' : 'Guardado'}</span>
          </button>

          {formatSpec.exports.includes('png') && (
            <button
              type="button"
              className="button button-primary button-md"
              onClick={() => void handleDownload('png')}
              disabled={exporting !== null}
            >
              {exporting === 'png' ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              <span>Descargar PNG</span>
            </button>
          )}

          {formatSpec.exports.includes('pdf') && (
            <button
              type="button"
              className={`button button-md ${formatSpec.exports.includes('png') ? 'button-outline' : 'button-primary'}`}
              onClick={() => void handleDownload('pdf')}
              disabled={exporting !== null}
            >
              {exporting === 'pdf' ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              <span>Descargar PDF</span>
            </button>
          )}
        </div>
      </header>

      <div className="promo-studio-grid">
        {/* Dominant Stage: Format selector + Live preview + QR link */}
        <div className="promo-stage-column">
          <div className="promo-format-strip" role="radiogroup" aria-label="Formato de la pieza">
            {PROMO_FORMATS.map((fmt) => {
              const Icon = FORMAT_ICONS[fmt.id]
              const active = config.format === fmt.id
              return (
                <button
                  key={fmt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`promo-format-btn${active ? ' is-active' : ''}`}
                  onClick={() => patchConfig({ format: fmt.id })}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span className="promo-format-text">
                    <strong>{fmt.label}</strong>
                    <small>{fmt.ratioLabel}</small>
                  </span>
                </button>
              )
            })}
          </div>

          <div className={`promo-canvas-stage is-format-${config.format}`}>
            <canvas
              ref={canvasRef}
              className={`promo-preview-canvas is-format-${config.format}`}
              aria-label={`Previsualización de ${formatSpec.label} para ${coach.displayName}`}
            />
          </div>

          <div className="promo-qr-footer">
            <div className="promo-qr-link-info">
              <span className="promo-qr-link-label">Destino del QR</span>
              <code className="promo-qr-link-url" title={targetUrl}>{shortDisplayUrl}</code>
            </div>
            <div className="promo-qr-link-actions">
              <button
                type="button"
                className="promo-icon-btn"
                onClick={handleCopyUrl}
                aria-label="Copiar enlace con referido"
                title="Copiar enlace con referido"
              >
                {copiedUrl ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              </button>
              <a
                className="promo-icon-btn"
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Abrir enlace de destino"
                title="Abrir enlace de destino"
              >
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>

        {/* Focused Controls Column */}
        <aside className="promo-controls-column" aria-label="Ajustes de la pieza">
          <div className="promo-control-tabs" role="tablist" aria-label="Secciones de edición">
            <button
              type="button"
              role="tab"
              id="promo-tab-content"
              aria-selected={controlTab === 'content'}
              aria-controls="promo-panel-content"
              className={`promo-control-tab${controlTab === 'content' ? ' is-active' : ''}`}
              onClick={() => setControlTab('content')}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>Contenido</span>
            </button>
            <button
              type="button"
              role="tab"
              id="promo-tab-style"
              aria-selected={controlTab === 'style'}
              aria-controls="promo-panel-style"
              className={`promo-control-tab${controlTab === 'style' ? ' is-active' : ''}`}
              onClick={() => setControlTab('style')}
            >
              {advancedUnlocked ? (
                <Palette size={15} aria-hidden="true" />
              ) : (
                <Lock size={15} aria-hidden="true" />
              )}
              <span>Personalizar</span>
            </button>
          </div>

          {controlTab === 'content' && (
            <div
              id="promo-panel-content"
              role="tabpanel"
              aria-labelledby="promo-tab-content"
              className="promo-control-panel"
            >
              <div className="promo-control-group">
                <span className="promo-group-label">Qué promocionas</span>
                <div className="promo-mode-row" role="radiogroup" aria-label="Tipo de contenido">
                  {CONTENT_MODE_OPTIONS.map((item) => {
                    const Icon = item.icon
                    const active = config.content_mode === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`promo-mode-btn${active ? ' is-active' : ''}`}
                        onClick={() => handleSelectContentMode(item.id)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {config.content_mode === 'training' && (
                <div className="promo-control-group">
                  <label className="promo-group-label" htmlFor="promo-service-select">
                    Entrenamiento
                  </label>
                  {activeServices.length > 0 ? (
                    <select
                      id="promo-service-select"
                      className="promo-select"
                      value={selectedService?.id || ''}
                      onChange={(event) => handleSelectService(event.target.value)}
                    >
                      {activeServices.map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {svc.name}
                          {svc.service_format === 'group' ? ' (Grupal)' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="promo-inline-hint">
                      Aún no tienes entrenamientos activos.{' '}
                      {onOpenTab ? (
                        <button
                          type="button"
                          className="promo-text-link"
                          onClick={() => openSection('services')}
                        >
                          Crear en Servicios
                        </button>
                      ) : (
                        <Link className="promo-text-link" to="/profesional?tab=services">
                          Crear en Servicios
                        </Link>
                      )}
                    </p>
                  )}
                </div>
              )}

              <div className="promo-control-group">
                <div className="promo-group-head">
                  <span className="promo-group-label">Reconocimientos</span>
                  <span className="promo-group-count">
                    {config.selected_recognitions.length}/4
                  </span>
                </div>
                {studio.recognitions.length > 0 ? (
                  <div className="promo-chip-list" role="group" aria-label="Reconocimientos conseguidos">
                    {studio.recognitions.map((rec) => {
                      const active = config.selected_recognitions.includes(rec.id)
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          aria-pressed={active}
                          className={`promo-chip${active ? ' is-active' : ''}`}
                          onClick={() => toggleRecognition(rec.id)}
                        >
                          {active && <Check size={13} aria-hidden="true" />}
                          <span>{rec.label}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="promo-inline-hint">
                    Tus logros aparecerán aquí cuando los consigas.
                  </p>
                )}

                {studio.internal_rank && (
                  <div className="promo-switch-row">
                    <div className="promo-switch-copy">
                      <span id="promo-rank-toggle-label">
                        Incluir mi rango ({studio.internal_rank.label})
                      </span>
                      <small>Solo en tus piezas descargadas; tu ficha pública sigue igual.</small>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.include_internal_rank}
                      aria-labelledby="promo-rank-toggle-label"
                      className={`promo-switch${config.include_internal_rank ? ' is-on' : ''}`}
                      onClick={() =>
                        patchConfig({ include_internal_rank: !config.include_internal_rank })
                      }
                    >
                      <span className="promo-switch-thumb" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>

              {config.format === 'card' && (
                <div className="promo-control-group">
                  <div className="promo-switch-row">
                    <div className="promo-switch-copy">
                      <span id="promo-socials-toggle-label">Redes sociales en la tarjeta</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.include_social_links}
                      aria-labelledby="promo-socials-toggle-label"
                      className={`promo-switch${config.include_social_links ? ' is-on' : ''}`}
                      disabled={configuredSocialPlatforms.length === 0}
                      onClick={() =>
                        patchConfig({ include_social_links: !config.include_social_links })
                      }
                    >
                      <span className="promo-switch-thumb" aria-hidden="true" />
                    </button>
                  </div>

                  {configuredSocialPlatforms.length > 0 ? (
                    config.include_social_links && (
                      <div className="promo-chip-list" role="group" aria-label="Redes a incluir">
                        {configuredSocialPlatforms.map((item) => {
                          const active = config.selected_social_platforms.includes(item.key)
                          return (
                            <button
                              key={item.key}
                              type="button"
                              aria-pressed={active}
                              className={`promo-chip${active ? ' is-active' : ''}`}
                              onClick={() => toggleSocialPlatform(item.key)}
                            >
                              {active && <Check size={13} aria-hidden="true" />}
                              <span>{item.label}</span>
                            </button>
                          )
                        })}
                      </div>
                    )
                  ) : (
                    <p className="promo-inline-hint">
                      Añade tus enlaces en{' '}
                      {onOpenTab ? (
                        <button
                          type="button"
                          className="promo-text-link"
                          onClick={() => openSection('profile')}
                        >
                          Perfil
                        </button>
                      ) : (
                        <Link className="promo-text-link" to="/profesional?tab=profile">
                          Perfil
                        </Link>
                      )}{' '}
                      para mostrarlos en la tarjeta.
                    </p>
                  )}
                </div>
              )}

              {!advancedUnlocked && (
                <div className="promo-unlock-teaser">
                  <div className="promo-unlock-teaser-copy">
                    <strong>Kit avanzado</strong>
                    <span>
                      {studio.qualified_invitations} de {studio.required_invitations} invitaciones para Promotor profesional
                    </span>
                  </div>
                  <button
                    type="button"
                    className="button button-outline button-sm"
                    onClick={() => setControlTab('style')}
                  >
                    Ver qué incluye
                  </button>
                </div>
              )}
            </div>
          )}

          {controlTab === 'style' && (
            <div
              id="promo-panel-style"
              role="tabpanel"
              aria-labelledby="promo-tab-style"
              className="promo-control-panel"
            >
              {!advancedUnlocked ? (
                <div className="promo-lock-card">
                  <div className="promo-lock-head">
                    <span className="promo-lock-badge" aria-hidden="true">
                      <Lock size={17} />
                    </span>
                    <div>
                      <h3>Kit avanzado</h3>
                      <p>
                        Alcanza <strong>Promotor profesional</strong> con{' '}
                        {studio.required_invitations} invitaciones exitosas.
                      </p>
                    </div>
                  </div>

                  <div className="promo-lock-progress">
                    <div
                      className="promo-lock-bar"
                      role="progressbar"
                      aria-valuenow={Math.min(studio.qualified_invitations, studio.required_invitations)}
                      aria-valuemin={0}
                      aria-valuemax={studio.required_invitations}
                      aria-label="Progreso hacia Promotor profesional"
                    >
                      <span
                        style={{
                          width: `${Math.min(100, (studio.qualified_invitations / studio.required_invitations) * 100)}%`,
                        }}
                      />
                    </div>
                    <small>
                      {studio.qualified_invitations}/{studio.required_invitations} invitaciones
                    </small>
                  </div>

                  <ul className="promo-lock-features">
                    <li>Paletas curadas y color de acento personalizado</li>
                    <li>Combinaciones tipográficas (Técnica, Editorial y Atlética)</li>
                    <li>Textos editables y fotografía propia con ajuste de encuadre</li>
                    <li>Composiciones alternativas y posición del bloque QR</li>
                  </ul>

                  {onOpenTab ? (
                    <button
                      type="button"
                      className="button button-primary button-md"
                      onClick={() => openSection('referrals')}
                    >
                      Ir a Invitaciones
                    </button>
                  ) : (
                    <Link className="button button-primary button-md" to="/profesional?tab=referrals">
                      Ir a Invitaciones
                    </Link>
                  )}
                </div>
              ) : (
                <>
                  {/* Composición */}
                  <div className="promo-control-group">
                    <span className="promo-group-label">Composición</span>
                    <div className="promo-layout-grid" role="radiogroup" aria-label="Disposición de la plantilla">
                      {LAYOUT_OPTIONS.map((item) => {
                        const active = config.layout_variant === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`promo-layout-btn${active ? ' is-active' : ''}`}
                            onClick={() => patchConfig({ layout_variant: item.id })}
                          >
                            <LayoutMiniIcon variant={item.id} />
                            <span>{item.label}</span>
                          </button>
                        )
                      })}
                    </div>

                    <div className="promo-align-row">
                      <span className="promo-sub-label">Posición del QR</span>
                      <div className="promo-align-group" role="radiogroup" aria-label="Posición del QR">
                        {QR_ALIGN_OPTIONS.map((opt) => {
                          const Icon = opt.icon
                          const active = config.qr_alignment === opt.id
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              aria-label={`QR a la ${opt.label.toLowerCase()}`}
                              title={opt.label}
                              className={`promo-icon-btn${active ? ' is-active' : ''}`}
                              onClick={() => patchConfig({ qr_alignment: opt.id })}
                            >
                              <Icon size={15} aria-hidden="true" />
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Color */}
                  <div className="promo-control-group">
                    <span className="promo-group-label">Paleta y acento</span>
                    <div className="promo-palette-grid" role="radiogroup" aria-label="Paleta de color">
                      {PROMO_PALETTES.map((pal) => {
                        const active = config.palette_id === pal.id
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`promo-palette-btn${active ? ' is-active' : ''}`}
                            onClick={() => patchConfig({ palette_id: pal.id, accent_color: null })}
                          >
                            <span
                              className="promo-palette-swatch"
                              style={{ background: pal.bg, borderColor: pal.border }}
                              aria-hidden="true"
                            >
                              <span style={{ background: pal.accent }} />
                            </span>
                            <span>{pal.label}</span>
                          </button>
                        )
                      })}
                    </div>

                    <div className="promo-accent-row">
                      <label className="promo-accent-picker" htmlFor="promo-accent-color">
                        <span>Acento</span>
                        <input
                          id="promo-accent-color"
                          type="color"
                          value={
                            config.accent_color ||
                            PROMO_PALETTES.find((p) => p.id === config.palette_id)?.accent ||
                            '#c8ff20'
                          }
                          onChange={(event) => patchConfig({ accent_color: event.target.value })}
                        />
                      </label>
                      <div className="promo-accent-dots" aria-label="Colores de acento sugeridos">
                        {PROMO_ACCENT_PRESETS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`promo-accent-dot${config.accent_color === hex ? ' is-active' : ''}`}
                            style={{ background: hex }}
                            aria-label={`Usar acento ${hex}`}
                            onClick={() => patchConfig({ accent_color: hex })}
                          />
                        ))}
                      </div>
                      {config.accent_color && (
                        <button
                          type="button"
                          className="promo-icon-btn"
                          aria-label="Restablecer color de acento"
                          title="Restablecer color"
                          onClick={() => patchConfig({ accent_color: null })}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Tipografía */}
                  <div className="promo-control-group">
                    <span className="promo-group-label">Tipografía</span>
                    <div className="promo-font-grid" role="radiogroup" aria-label="Combinación tipográfica">
                      {PROMO_FONT_PAIRS.map((font) => {
                        const active = config.font_pair === font.id
                        return (
                          <button
                            key={font.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`promo-font-btn${active ? ' is-active' : ''}`}
                            onClick={() => patchConfig({ font_pair: font.id })}
                          >
                            <strong
                              style={{
                                fontFamily: font.display,
                                textTransform: font.uppercaseDisplay ? 'uppercase' : 'none',
                              }}
                            >
                              Aa
                            </strong>
                            <span>{font.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Fotografía */}
                  <div className="promo-control-group">
                    <span className="promo-group-label">Fotografía</span>
                    <div className="promo-photo-actions">
                      <button
                        type="button"
                        aria-pressed={config.photo_source === 'avatar'}
                        className={`promo-chip${config.photo_source === 'avatar' ? ' is-active' : ''}`}
                        onClick={() => patchConfig({ photo_source: 'avatar' })}
                      >
                        <UserRound size={13} aria-hidden="true" />
                        <span>Avatar</span>
                      </button>

                      {selectedService?.cover_url && (
                        <button
                          type="button"
                          aria-pressed={config.photo_source === 'service_cover'}
                          className={`promo-chip${config.photo_source === 'service_cover' ? ' is-active' : ''}`}
                          onClick={() => patchConfig({ photo_source: 'service_cover' })}
                        >
                          <ImageIcon size={13} aria-hidden="true" />
                          <span>Portada</span>
                        </button>
                      )}

                      <button
                        type="button"
                        aria-pressed={config.photo_source === 'custom' && Boolean(customPhotoUrl)}
                        className={`promo-chip${config.photo_source === 'custom' && customPhotoUrl ? ' is-active' : ''}`}
                        disabled={uploadingPhoto}
                        onClick={() => {
                          if (customPhotoUrl && config.photo_source !== 'custom') {
                            patchConfig({ photo_source: 'custom' })
                          } else {
                            fileInputRef.current?.click()
                          }
                        }}
                      >
                        {uploadingPhoto ? (
                          <LoaderCircle size={13} className="spin" aria-hidden="true" />
                        ) : (
                          <Upload size={13} aria-hidden="true" />
                        )}
                        <span>{customPhotoUrl ? 'Foto propia' : 'Subir foto'}</span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={config.photo_source === 'none'}
                        className={`promo-chip${config.photo_source === 'none' ? ' is-active' : ''}`}
                        onClick={() => patchConfig({ photo_source: 'none' })}
                      >
                        <span>Sin foto</span>
                      </button>

                      {customPhotoUrl && (
                        <>
                          <button
                            type="button"
                            className="promo-icon-btn"
                            aria-label="Cambiar foto propia"
                            title="Cambiar foto propia"
                            disabled={uploadingPhoto}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="promo-icon-btn"
                            aria-label="Quitar foto propia"
                            title="Quitar foto propia"
                            disabled={uploadingPhoto}
                            onClick={() => void handleRemoveCustomPhoto()}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </>
                      )}

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        aria-label="Subir foto para la pieza"
                        onChange={(event) => void handleUploadPhoto(event)}
                      />
                    </div>

                    {resolvedPhotoUrl && (
                      <label className="promo-slider-field" htmlFor="promo-photo-focus">
                        <span>Encuadre vertical</span>
                        <input
                          id="promo-photo-focus"
                          type="range"
                          min={0}
                          max={100}
                          value={config.photo_focus_y}
                          onChange={(event) =>
                            patchConfig({ photo_focus_y: Number(event.target.value) })
                          }
                        />
                      </label>
                    )}
                  </div>

                  {/* Textos editables */}
                  <details className="promo-text-details" open={hasCustomText}>
                    <summary className="promo-text-summary">
                      <span>Editar textos</span>
                      {hasCustomText && (
                        <button
                          type="button"
                          className="promo-text-link"
                          onClick={(event) => {
                            event.preventDefault()
                            patchConfig({
                              custom_headline: null,
                              custom_subtitle: null,
                              custom_cta: null,
                            })
                          }}
                        >
                          Restaurar
                        </button>
                      )}
                    </summary>

                    <div className="promo-text-fields">
                      <label className="promo-field" htmlFor="promo-headline-input">
                        <span>Titular</span>
                        <input
                          id="promo-headline-input"
                          type="text"
                          maxLength={90}
                          value={config.custom_headline ?? ''}
                          placeholder={resolvedDefaults.headline}
                          onChange={(event) =>
                            patchConfig({ custom_headline: event.target.value || null })
                          }
                        />
                      </label>

                      <label className="promo-field" htmlFor="promo-subtitle-input">
                        <span>Subtítulo</span>
                        <input
                          id="promo-subtitle-input"
                          type="text"
                          maxLength={150}
                          value={config.custom_subtitle ?? ''}
                          placeholder={resolvedDefaults.subtitle}
                          onChange={(event) =>
                            patchConfig({ custom_subtitle: event.target.value || null })
                          }
                        />
                      </label>

                      <label className="promo-field" htmlFor="promo-cta-input">
                        <span>Llamada a la acción</span>
                        <input
                          id="promo-cta-input"
                          type="text"
                          maxLength={56}
                          value={config.custom_cta ?? ''}
                          placeholder={resolvedDefaults.cta}
                          onChange={(event) =>
                            patchConfig({ custom_cta: event.target.value || null })
                          }
                        />
                      </label>
                    </div>
                  </details>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}
