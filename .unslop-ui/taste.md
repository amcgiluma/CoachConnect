# CoachConnect UI Taste Guide

Criterios confirmados con Juanma tras la primera pasada de `unslop-ui` para futuras revisiones de interfaz.

## Conservar siempre (identidad y escaneo visual)

- **Iconos funcionales y deportivos**:
  - Categorías y especialidades deportivas (`getCategoryIcon`, `getTrainingIcon`) en portada (`CategorySelector`), cuestionario (`OptionButton`), selector de especialidad (`ServiceSpecialtyPicker`) y tarjetas de servicio (`ServicesForm`).
  - Iconos de contexto en tarjetas de decisión (`Online`, `Presencial`, `Híbrido`, `Sesión suelta`, `Bono`, `Plan`, `Reserva directa`, `Con aprobación`), agenda, credenciales, pagos/videollamada, usuarios bloqueados, notificaciones, detalle de reserva, MFA y moderación.
  - Icono de usuario en `Mi cuenta` / `Entrar` en la barra superior.
  - Icono de cámara en `Entrar a la videollamada`, tarjeta en `Tienes sesiones de bono sin fecha` y medalla en la tarjeta de nivel de cliente.
- **Flechas direccionales en flujos y listas**:
  - `ArrowLeft` en `Atrás`, `Volver`, `Cambiar búsqueda`, `Paso anterior` y `Volver a la web`.
  - `ArrowRight` en CTAs principales (`Buscar entrenadores`, `Continuar`, `Reservar sesión`), opciones del cuestionario, sugerencias de ubicación y tarjetas clicables (`CoachCard`, avisos de atención, checklist).
- **Portada (`CategorySelector`)**:
  - `ArrowDown` + línea y brillo inferior de proximidad (`.home-downward-horizon`, `.home-featured-cue.is-lit`) en el aviso `Entrenador destacado`.

## Evitar siempre (ruido / slop confirmado)

- **Iconos decorativos sin valor**:
  - Sin rayo (`Zap`) junto a `¿Eres entrenador?` en escritorio (en móvil `<= 850px` actúa como icono compacto del botón).
  - Sin rayo (`Zap`) en la etiqueta `Responde ahora` de tarjetas y perfiles de entrenador.
  - Sin estrellitas (`Sparkles`) en estados vacíos (`Empty`, p. ej. `Sin solicitudes`).
  - Sin icono de reloj (`Clock3`) en el resumen de disponibilidad del paso 3 del asistente de servicios.
  - Sin barra lateral verde (`inset 3px 0 0`) en el elemento activo del menú del panel profesional.
- **Tipografía y numeración**:
  - Usar pesos `600` y `700` (nunca `800`/`900`).
  - Numeración natural (`1, 2, 3`) en pasos y códigos; evitar `01, 02, 03` y números en filas del checklist de resumen profesional.
- **Copy y microcopy**:
  - Sin eslóganes de relleno, sin botsplaining ni eyebrows apilados redundantes (`ÁREA PERSONAL`, `CUENTA Y SEGURIDAD`, `TU PERFIL`, `App autenticadora (TOTP · 6 dígitos)` repetido).
  - Español natural de España (p. ej. `activar` en lugar de `enrolar`, sin fugas de enums en inglés).
- **Movimiento y fondo**:
  - Sin lienzos de partículas (`ParticleField`) ni saltos `translateY` en hover de tarjetas.
