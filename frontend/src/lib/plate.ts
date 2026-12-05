/** A plate with only its letters and digits, the way the server compares plates ("abc-1234" → "ABC1234"). */
export const plateKey = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')
