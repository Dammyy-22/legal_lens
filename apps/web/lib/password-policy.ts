export const MIN_PASSWORD_LENGTH = 10

export const PASSWORD_RULE_HINT =
  'At least 10 characters, including letters and numbers or symbols.'

export function validatePassword(pw: string): string | null {
  if (!pw || pw.trim().length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  }
  const hasLetter = /[a-zA-Z]/.test(pw)
  const hasDigitOrSymbol = /[\d\W_]/.test(pw.replace(/\s+/g, ''))
  if (!hasLetter || !hasDigitOrSymbol) {
    return 'Password must contain at least one letter and one number or symbol.'
  }
  if (/^(.)\1+$/.test(pw)) {
    return 'Choose a stronger password rather than repeating a single character.'
  }
  return null
}
