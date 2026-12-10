from .schemas import Category, CoachSummary, MatchTraining, ServiceMode


CATEGORIES = [
    Category(id="fitness", name="Fitness y fuerza", name_en="Fitness & strength", subcategories=["Musculación", "Pérdida de peso", "Entrenamiento funcional", "Calistenia"], subcategories_en=["Strength training", "Weight loss", "Functional training", "Calisthenics"]),
    Category(id="martial", name="Artes marciales", name_en="Martial arts", subcategories=["Muay Thai", "Boxeo", "Karate", "Kung fu", "Judo", "MMA"], subcategories_en=["Muay Thai", "Boxing", "Karate", "Kung fu", "Judo", "MMA"]),
    Category(id="running", name="Running y resistencia", name_en="Running & endurance", subcategories=["Running", "Trail", "Ciclismo", "Natación"], subcategories_en=["Running", "Trail running", "Cycling", "Swimming"]),
    Category(id="mobility", name="Movilidad y cuerpo", name_en="Mobility & body", subcategories=["Yoga", "Pilates", "Flexibilidad", "Movilidad"], subcategories_en=["Yoga", "Pilates", "Flexibility", "Mobility"]),
    Category(id="sport", name="Preparación deportiva", name_en="Sports performance", subcategories=["Fútbol", "Pádel", "Tenis", "Rendimiento"], subcategories_en=["Football", "Padel", "Tennis", "Performance"]),
    Category(id="dance", name="Danza y movimiento", name_en="Dance & movement", subcategories=["Danza urbana", "Ballet", "Contemporáneo"], subcategories_en=["Urban dance", "Ballet", "Contemporary"]),
    Category(id="outdoor", name="Entrenamiento exterior", name_en="Outdoor training", subcategories=["Entrenamiento en parque", "Entreno en grupo"], subcategories_en=["Park training", "Group training"]),
    Category(id="wellbeing", name="Bienestar aplicado", name_en="Applied wellbeing", subcategories=["Nutrición deportiva", "Hábitos", "Recuperación"], subcategories_en=["Sports nutrition", "Habits", "Recovery"]),
]

COACHES = [
    CoachSummary(
        id="ines-martin", name="Inés Martín",
        avatar_url="/images/coaches/ines-martin.webp", specialty="Fuerza y movilidad", category="fitness",
        mode=ServiceMode.hybrid, city="Madrid", rating=4.9, reviews=42, price_from=32,
        next_slot="Hoy · 18:30", responds_now=True, verified=True,
        specialties=["Musculación"],
        training=MatchTraining(
            id="demo-ines-martin", name="Sesión 1:1", discipline="Musculación",
            duration_minutes=60, price_cents=3200,
        ),
    ),
    CoachSummary(
        id="marcos-sanz", name="Marcos Sanz",
        avatar_url="/images/coaches/marcos-sanz.webp", specialty="Muay Thai", category="martial",
        mode=ServiceMode.in_person, city="Madrid", rating=5.0, reviews=28, price_from=28,
        next_slot="Hoy · 20:00", responds_now=True, verified=True,
        specialties=["Muay Thai"],
        training=MatchTraining(
            id="demo-marcos-sanz", name="Primera sesión", discipline="Muay Thai",
            duration_minutes=60, price_cents=2800,
        ),
    ),
    CoachSummary(
        id="laura-cano", name="Laura Cano",
        avatar_url="/images/coaches/laura-cano.webp", specialty="Running y resistencia", category="running",
        mode=ServiceMode.online, city="Barcelona", rating=4.8, reviews=63, price_from=25,
        next_slot="Mañana · 07:30", responds_now=False, verified=True,
        specialties=["Running"],
        training=MatchTraining(
            id="demo-laura-cano", name="Diagnóstico + plan", discipline="Running",
            duration_minutes=45, price_cents=2500,
        ),
    ),
    CoachSummary(
        id="diego-ortiz", name="Diego Ortiz",
        avatar_url="/images/coaches/diego-ortiz.webp", specialty="Movilidad y yoga", category="mobility",
        mode=ServiceMode.hybrid, city="Valencia", rating=4.7, reviews=19, price_from=24,
        next_slot="Jueves · 09:00", responds_now=False, verified=True,
        specialties=["Yoga"],
        training=MatchTraining(
            id="demo-diego-ortiz", name="Sesión individual", discipline="Yoga",
            duration_minutes=60, price_cents=2400,
        ),
    ),
]
