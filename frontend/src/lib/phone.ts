/**
 * Philippine mobile numbers. The server stores them as +639XXXXXXXXX; forms work with the 10 national
 * digits after +63 ("9171234567"), and screens show the familiar local form "0917 123 4567".
 */

/** The 10 digits after +63 from anything a person may type or paste: 0917…, +63917…, 63917…, 917…. */
export function toPhDigits(value: string | null | undefined): string {
  let d = (value ?? '').replace(/\D/g, '')
  if (d.startsWith('63') && d.length > 10) d = d.slice(2)
  else if (d.startsWith('0')) d = d.slice(1)
  return d.slice(0, 10)
}

/** "9171234567" → "917 123 4567", formatted progressively while typing. */
export function groupPhDigits(digits: string): string {
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 10)].filter(Boolean).join(' ')
}

/** The value the API expects: "" when empty, otherwise +639XXXXXXXXX. */
export function phDigitsToApi(digits: string): string {
  return digits ? `+63${digits}` : ''
}

/** An error message, or "" when the (optional) number is empty or valid. */
export function phMobileError(digits: string): string {
  if (!digits) return ''
  if (!digits.startsWith('9')) return 'Philippine mobile numbers start with 9 after +63, e.g. 917 123 4567.'
  if (digits.length < 10) return `Enter all 10 digits after +63 (${10 - digits.length} more).`
  return ''
}

/** For display: "+639171234567" → "0917 123 4567". Anything else is shown as stored. */
export function formatPhMobile(value: string | null | undefined): string {
  if (!value) return ''
  const d = toPhDigits(value)
  return /^9\d{9}$/.test(d) ? `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : value
}
