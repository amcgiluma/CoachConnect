import { describe, expect, it } from 'vitest'
import {
  getCategoryIcon,
  getTrainingIcon,
  trainingIconGroups,
  trainingIconOptions,
} from './trainingIcons'

describe('training icon registry', () => {
  it('assigns distinct, representative icons across martial arts and dance disciplines', () => {
    const martial = ['Muay Thai', 'Boxeo', 'Karate', 'Kung fu', 'Judo', 'MMA']
    const martialIcons = martial.map((label) => getTrainingIcon(label, 'martial'))
    expect(new Set(martialIcons).size).toBe(martial.length)
    expect(getCategoryIcon('martial').displayName).toMatch(/martialbelt/i)
    expect(getTrainingIcon('Judo', 'martial').displayName).toMatch(/judogi/i)
    expect(getTrainingIcon('MMA', 'martial').displayName).toMatch(/mmaoctagon/i)
    expect(getTrainingIcon('Boxeo', 'martial').displayName).toMatch(/boxingglove/i)
    expect(getTrainingIcon('Muay Thai', 'martial').displayName).toMatch(/muaythai/i)
    expect(getTrainingIcon('Karate', 'martial').displayName).toMatch(/karate/i)
    expect(getTrainingIcon('Kung fu', 'martial').displayName).toMatch(/kungfu/i)

    const dance = ['Danza urbana', 'Ballet', 'Contemporáneo']
    const danceIcons = dance.map((label) => getTrainingIcon(label, 'dance'))
    expect(new Set(danceIcons).size).toBe(dance.length)
    expect(getCategoryIcon('dance').displayName).toMatch(/dancepose/i)
    expect(getTrainingIcon('Ballet', 'dance').displayName).toMatch(/balletpointe/i)
    expect(getTrainingIcon('Danza urbana', 'dance').displayName).toMatch(/urbandance/i)
    expect(getTrainingIcon('Contemporáneo', 'dance').displayName).toMatch(/contemporarydance/i)
  })

  it('resolves exact icons for existing Spanish and English subcategories before parent fallbacks', () => {
    expect(getTrainingIcon('Pérdida de peso', 'fitness').displayName).toMatch(/scale/i)
    expect(getTrainingIcon('Entrenamiento funcional', 'fitness').displayName).toMatch(/kettlebell/i)
    expect(getTrainingIcon('Functional training', 'fitness').displayName).toMatch(/kettlebell/i)
    expect(getTrainingIcon('Calistenia', 'fitness').displayName).toMatch(/gymnasticrings/i)
    expect(getTrainingIcon('Dominadas', 'fitness').displayName).toMatch(/pullupbar/i)
    expect(getTrainingIcon('Pull Ups', 'fitness').displayName).toMatch(/pullupbar/i)
    expect(getTrainingIcon('Running', 'running').displayName).toMatch(/run/i)
    expect(getTrainingIcon('Trail running', 'running').displayName).toMatch(/trekking/i)
    expect(getTrainingIcon('Natación', 'running').displayName).toMatch(/swimming/i)
    expect(getTrainingIcon('Yoga', 'mobility').displayName).toMatch(/yoga/i)
    expect(getTrainingIcon('Pilates', 'mobility').displayName).toMatch(/exerciseball/i)
    expect(getTrainingIcon('Flexibilidad', 'mobility').displayName).toMatch(/stretching/i)
    expect(getTrainingIcon('Movilidad', 'mobility').displayName).toMatch(/stretching2/i)
    expect(getTrainingIcon('Fútbol', 'sport').displayName).toMatch(/ballfootball/i)
    expect(getTrainingIcon('Pádel', 'sport').displayName).toMatch(/padelracket/i)
    expect(getTrainingIcon('Tenis', 'sport').displayName).toMatch(/tennisracket/i)
    expect(getTrainingIcon('Entrenamiento en parque', 'outdoor').displayName).toMatch(/trees/i)
    expect(getTrainingIcon('Nutrición deportiva', 'wellbeing').displayName).toMatch(/apple/i)
  })

  it('supports custom icon keys on both main categories and subcategories', () => {
    expect(getCategoryIcon('escalada-nueva', 'climbing').displayName).toMatch(/climbing/i)
    expect(getTrainingIcon('Disciplina futura', 'sport', 'surf').displayName).toMatch(/surfboard/i)
    expect(getTrainingIcon('Disciplina futura', 'sport', null, 'climbing')).toBe(getCategoryIcon('sport', 'climbing'))
    expect(getTrainingIcon('Tenis', 'sport', null, 'climbing')).toBe(getTrainingIcon('Tenis', 'sport'))
  })

  it('falls back to the parent category and then to a neutral symbol', () => {
    expect(getTrainingIcon('Disciplina futura', 'running')).toBe(getCategoryIcon('running'))
    expect(getTrainingIcon('Disciplina futura')).toBe(getCategoryIcon('unknown'))
    expect(getCategoryIcon('constructor')).toBe(getCategoryIcon('unknown'))
  })

  it('exposes a clean catalog of unique icon options grouped by theme', () => {
    const ids = trainingIconOptions.map((option) => option.id)
    const validGroups = new Set(trainingIconGroups.map((group) => group.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(trainingIconOptions.map((option) => option.group))).toEqual(validGroups)
    for (const option of trainingIconOptions) {
      expect(validGroups.has(option.group)).toBe(true)
      expect(option.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
  })
})
