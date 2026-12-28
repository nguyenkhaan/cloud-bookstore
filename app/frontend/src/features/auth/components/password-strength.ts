import { getPasswordChecks } from './PasswordRules'

export type PasswordStrengthResult = {
  score: 0 | 1 | 2 | 3 | 4
  label: string
  tone: 'neutral' | 'danger' | 'warning' | 'info' | 'success'
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return { score: 0, label: '', tone: 'neutral' }
  }

  const checks = getPasswordChecks(password)
  const metCount = Number(checks.length) + Number(checks.upper) + Number(checks.digit) + Number(checks.special)

  if (metCount === 4) {
    return {
      score: 4,
      label: password.length >= 16 ? 'Rất mạnh' : 'Mạnh',
      tone: 'success',
    }
  }

  if (metCount === 3) {
    return { score: 3, label: 'Khá', tone: 'info' }
  }

  if (metCount === 2) {
    return { score: 2, label: 'Trung bình', tone: 'warning' }
  }

  return { score: 1, label: 'Yếu', tone: 'danger' }
}
