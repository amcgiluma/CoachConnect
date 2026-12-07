import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

const resources = {
  es: {
    translation: {
      nav: {
        coach: '¿Eres entrenador?',
        messages: 'Mensajes',
        account: 'Mi cuenta',
        login: 'Entrar',
        notifications: 'Notificaciones',
        appearance: 'Apariencia',
        themeSystem: 'Sistema',
        themeLight: 'Claro',
        themeDark: 'Oscuro',
      },
      help: {
        label: 'Ayuda',
        title: 'Ayuda con CoachConnect',
        kind: '¿En qué podemos ayudarte?',
        problem: 'Tengo un problema',
        suggestion: 'Quiero sugerir una mejora',
        message: 'Mensaje',
        messageRequired: 'Escribe un mensaje.',
        email: 'Correo electrónico (opcional)',
        emailHint: 'Déjanos un correo si quieres que podamos responderte.',
        send: 'Enviar mensaje',
        sending: 'Enviando…',
        sendError: 'No se pudo enviar el mensaje. Puedes volver a intentarlo.',
        retry: 'Reintentar envío',
        received: 'Hemos recibido tu mensaje. Gracias por escribirnos.',
        close: 'Cerrar',
      },
      home: {
        question: '¿Qué quieres entrenar?',
        search: 'Buscar entrenadores',
        wheelHint: 'Usa la rueda sobre la foto para cambiar de disciplina',
        pauseRotation: 'Pausar avance automático',
        resumeRotation: 'Reanudar avance automático',
        featured: 'Entrenadores destacados',
        featuredPreview: 'Espacio reservado. Criterios de selección por definir.',
        categories: {
          fitness: { label: 'Fitness & fuerza', kicker: 'Construye capacidad', examples: ['Musculación', 'Pérdida de peso', 'Funcional', 'Calistenia'] },
          martial: { label: 'Artes marciales', kicker: 'Aprende a moverte', examples: ['Muay Thai', 'Boxeo', 'Karate', 'Kung fu'] },
          running: { label: 'Running & resistencia', kicker: 'Ve más lejos', examples: ['Running', 'Trail', 'Ciclismo', 'Natación'] },
          mobility: { label: 'Movilidad & cuerpo', kicker: 'Muévete mejor', examples: ['Yoga', 'Pilates', 'Flexibilidad', 'Movilidad'] },
          sport: { label: 'Preparación deportiva', kicker: 'Compite preparado', examples: ['Fútbol', 'Pádel', 'Tenis', 'Rendimiento'] },
          dance: { label: 'Danza & movimiento', kicker: 'Encuentra tu ritmo', examples: ['Danza urbana', 'Ballet', 'Contemporáneo'] },
          outdoor: { label: 'Entrenamiento exterior', kicker: 'Sal fuera', examples: ['Parque', 'Outdoor', 'Entreno en grupo'] },
          wellbeing: { label: 'Bienestar aplicado', kicker: 'Sostén el hábito', examples: ['Nutrición', 'Hábitos', 'Recuperación'] },
        },
      },
      auth: {
        space: 'Tu espacio CoachConnect',
        createTitle: 'Crea tu cuenta.',
        loginTitle: 'Vuelve a entrenar.',
        google: 'Continuar con Google',
        apple: 'Continuar con Apple',
        orEmail: 'o con email',
        name: 'Nombre',
        password: 'Contraseña',
        create: 'Crear cuenta',
        login: 'Entrar',
      },
    },
  },
  en: {
    translation: {
      nav: {
        coach: 'Are you a coach?',
        messages: 'Messages',
        account: 'My account',
        login: 'Log in',
        notifications: 'Notifications',
        appearance: 'Appearance',
        themeSystem: 'System',
        themeLight: 'Light',
        themeDark: 'Dark',
      },
      help: {
        label: 'Help',
        title: 'CoachConnect help',
        kind: 'How can we help?',
        problem: 'I have a problem',
        suggestion: 'I have a suggestion',
        message: 'Message',
        messageRequired: 'Write a message.',
        email: 'Email address (optional)',
        emailHint: 'Leave an email address if you’d like us to be able to reply.',
        send: 'Send message',
        sending: 'Sending…',
        sendError: 'We couldn’t send your message. You can try again.',
        retry: 'Retry sending',
        received: 'We received your message. Thanks for getting in touch.',
        close: 'Close',
      },
      home: {
        question: 'What do you want to train?',
        search: 'Find coaches',
        wheelHint: 'Scroll over the photo to change training category',
        pauseRotation: 'Pause automatic rotation',
        resumeRotation: 'Resume automatic rotation',
        featured: 'Featured coaches',
        featuredPreview: 'Preview space for featured coaches.',
        categories: {
          fitness: { label: 'Fitness & strength', kicker: 'Build capacity', examples: ['Strength', 'Weight loss', 'Functional', 'Calisthenics'] },
          martial: { label: 'Martial arts', kicker: 'Learn to move', examples: ['Muay Thai', 'Boxing', 'Karate', 'Kung fu'] },
          running: { label: 'Running & endurance', kicker: 'Go further', examples: ['Running', 'Trail', 'Cycling', 'Swimming'] },
          mobility: { label: 'Mobility & body', kicker: 'Move better', examples: ['Yoga', 'Pilates', 'Flexibility', 'Mobility'] },
          sport: { label: 'Sports performance', kicker: 'Compete prepared', examples: ['Football', 'Padel', 'Tennis', 'Performance'] },
          dance: { label: 'Dance & movement', kicker: 'Find your rhythm', examples: ['Urban dance', 'Ballet', 'Contemporary'] },
          outdoor: { label: 'Outdoor training', kicker: 'Get outside', examples: ['Park', 'Outdoor', 'Group training'] },
          wellbeing: { label: 'Applied wellbeing', kicker: 'Make it sustainable', examples: ['Nutrition', 'Habits', 'Recovery'] },
        },
      },
      auth: {
        space: 'Your CoachConnect space',
        createTitle: 'Create your account.',
        loginTitle: 'Welcome back.',
        google: 'Continue with Google',
        apple: 'Continue with Apple',
        orEmail: 'or use email',
        name: 'Name',
        password: 'Password',
        create: 'Create account',
        login: 'Log in',
      },
    },
  },
} as const

void i18n.use(initReactI18next).init({
  resources,
  lng: typeof window !== 'undefined' ? window.localStorage?.getItem('coachconnect-language') || 'es' : 'es',
  fallbackLng: 'es',
  interpolation: { escapeValue: false },
})

i18n.on('languageChanged', (language) => {
  window.localStorage?.setItem('coachconnect-language', language)
  document.documentElement.lang = language
})

document.documentElement.lang = i18n.language

export default i18n
