/** Registration accepts Gmail addresses only. These checks mirror backend/accounts/validators.py. */

const LOCAL_RE = /^[a-z0-9]+(?:\.[a-z0-9]+)*$/

export function normalizeGmail(value: string): string {
  return value.trim().toLowerCase()
}

/** An error message, or "" when the address is a valid Gmail address. */
export function gmailError(value: string): string {
  const email = normalizeGmail(value)
  if (!email) return 'Enter your Gmail address.'
  const at = email.lastIndexOf('@')
  if (at < 1) return 'Enter your full Gmail address, e.g. juan.delacruz@gmail.com.'
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  if (domain !== 'gmail.com' && domain !== 'googlemail.com') return 'Use your Gmail address (ending in @gmail.com).'
  if (local.includes('+')) return 'Use your Gmail address without the + part.'
  if (!LOCAL_RE.test(local) || local.length > 64) return 'Gmail addresses use only letters, numbers and periods.'
  return ''
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length]
}

/** "juan@gmial.com" → "juan@gmail.com"; null when there is nothing to suggest. */
export function gmailSuggestion(value: string): string | null {
  const email = normalizeGmail(value)
  const at = email.lastIndexOf('@')
  if (at < 1) return null
  const domain = email.slice(at + 1)
  if (!domain || domain === 'gmail.com' || domain === 'googlemail.com') return null
  const looksLikeGmail = distance(domain, 'gmail.com') <= 2 || /^g?m?a?i?l\.?c?o?m?$/.test(domain) || domain.startsWith('gmail')
  return looksLikeGmail ? `${email.slice(0, at)}@gmail.com` : null
}
