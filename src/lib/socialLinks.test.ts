import { describe, expect, it } from 'vitest'
import { normalizeSocialLink, sanitizePublicSocialLinks } from './socialLinks'

describe('socialLinks normalization and validation', () => {
  it('normalizes @handles and canonical URLs for all supported platforms', () => {
    expect(normalizeSocialLink('instagram', '@Ines.Coach')).toBe('https://www.instagram.com/Ines.Coach')
    expect(normalizeSocialLink('tiktok', 'https://tiktok.com/@ines_fit/')).toBe('https://www.tiktok.com/@ines_fit')
    expect(normalizeSocialLink('youtube', '@InesMobility')).toBe('https://www.youtube.com/@InesMobility')
    expect(normalizeSocialLink('linkedin', '@ines-martin')).toBe('https://www.linkedin.com/in/ines-martin')
    expect(normalizeSocialLink('website', 'https://InesMartin.es/')).toBe('https://inesmartin.es')
  })

  it('rejects dangerous schemes, shorteners and external messaging links', () => {
    expect(() => normalizeSocialLink('instagram', 'javascript:alert(1)')).toThrow()
    expect(() => normalizeSocialLink('website', 'http://inesmartin.es')).toThrow()
    expect(() => normalizeSocialLink('website', 'data:text/html,hi')).toThrow()
    expect(() => normalizeSocialLink('website', 'https://bit.ly/abc')).toThrow()
    expect(() => normalizeSocialLink('website', 'https://tinyurl.com/abc')).toThrow()
    expect(() => normalizeSocialLink('website', 'https://wa.me/34600111222')).toThrow()
    expect(() => normalizeSocialLink('website', 'https://t.me/inescoach')).toThrow()
    expect(() => normalizeSocialLink('website', 'https://api.whatsapp.com/send?phone=123')).toThrow()
  })

  it('sanitizes stored public links safely', () => {
    expect(sanitizePublicSocialLinks({
      instagram: 'https://www.instagram.com/inesfit',
      website: 'javascript:alert(1)',
    })).toEqual({
      instagram: 'https://www.instagram.com/inesfit',
    })
  })
})
