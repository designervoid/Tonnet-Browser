export function isMessengerDomain(value: string): boolean {
  const domain = value.trim().toLowerCase()
  const telegram = domain.endsWith('.t.me')
  if (domain.length > 126 || (!domain.endsWith('.ton') && !telegram)) return false
  const labelPattern = telegram ? /^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$/ : /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/
  return domain.split('.').every((label) => labelPattern.test(label))
}

export function isMessengerReference(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value.trim()) || isMessengerDomain(value)
}

// sha256("msg_id"): the TON DNS text-record category the messenger core reads as a DM identity (tondns.IdentityCategory).
const MSG_ID_CATEGORY = 'f996fb7d6518dd53bb455cbb9d997b34ad5ffc8847494deaa691653cc9915431'

/** The identity key published in a domain's msg_id record, in the canonical form the core accepts, or null. */
export function msgIdentityKey(record: { text_records?: Record<string, string> }): string | null {
  const key = record.text_records?.[MSG_ID_CATEGORY]
  // 32 bytes in unpadded base64url: the last character carries 2 unused bits, which must be zero.
  return key !== undefined && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(key) ? key : null
}
