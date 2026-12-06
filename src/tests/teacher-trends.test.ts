import { describe, expect, it } from 'vitest'
import {
  activationErrorMessage,
  activationLink,
  responsesNeededText,
  teacherSentimentCounts,
  trendText,
  validateInvite,
} from '@/lib/teacherTrends'
import { sentimentPercents } from '@/lib/analytics'

describe('teacherSentimentCounts', () => {
  it('hides sentiment below the response threshold', () => {
    expect(teacherSentimentCounts({
      enough_responses: false, positive_count: null, neutral_count: null, negative_count: null,
    })).toBeNull()
  })

  it('returns counts with a total once there are enough responses', () => {
    const counts = teacherSentimentCounts({
      enough_responses: true, positive_count: 9, neutral_count: 2, negative_count: 9,
    })
    expect(counts).toEqual({ positive: 9, neutral: 2, negative: 9, total: 20 })
    expect(sentimentPercents(counts!)).toEqual({ positive: 45, neutral: 10, negative: 45 })
  })

  it('returns null when nothing was analysed', () => {
    expect(teacherSentimentCounts({
      enough_responses: true, positive_count: 0, neutral_count: 0, negative_count: 0,
    })).toBeNull()
  })
})

describe('trend and threshold text', () => {
  it('uses supportive wording rather than a ranking', () => {
    expect(trendText('declining')).toBe('Needs support')
    expect(trendText('improving')).toBe('Improving')
    expect(trendText(null)).toMatch(/not enough recent feedback/i)
  })

  it('says how many responses are still needed', () => {
    expect(responsesNeededText({ analysed_count: 3, min_responses: 5 })).toMatch(/^2 more/)
    expect(responsesNeededText({ analysed_count: 4, min_responses: 5 })).toMatch(/^1 more analysed response needed/)
    expect(responsesNeededText({ analysed_count: 9, min_responses: 5 })).toMatch(/^0 more/)
  })
})

describe('validateInvite', () => {
  const ok = { email: 'ayesha@uni.edu.pk', fullName: 'Ayesha Siddiqui', departmentId: 'd1' }
  it('accepts a complete invitation', () => {
    expect(validateInvite(ok)).toBeNull()
  })
  it('rejects a missing name, a bad email or no department', () => {
    expect(validateInvite({ ...ok, fullName: ' A ' })).toMatch(/full name/)
    expect(validateInvite({ ...ok, email: 'not-an-email' })).toMatch(/email/)
    expect(validateInvite({ ...ok, departmentId: '' })).toMatch(/department/)
  })
})

describe('activationLink', () => {
  it('points to the activation page with the lower-cased email', () => {
    expect(activationLink('https://app.example.com/', ' Ali.Raza@Uni.edu ')).toBe(
      'https://app.example.com/activate-teacher?email=ali.raza%40uni.edu',
    )
  })
})

describe('activationErrorMessage', () => {
  it('explains a missing invitation without exposing database detail', () => {
    expect(activationErrorMessage('Database error saving new user')).toMatch(/no open teacher invitation/)
  })
  it('points existing accounts to sign in', () => {
    expect(activationErrorMessage('User already registered')).toMatch(/Sign in instead/)
  })
})
