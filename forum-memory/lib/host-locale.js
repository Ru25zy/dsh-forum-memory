/**
 * Host-side locale lookup for plain-text command feedback.
 *
 * The browser panel follows the Client locale service directly. A slash
 * command's result is rendered by the Client as verbatim text, so it needs the
 * persisted DSH language preference read on the Host. Only an explicit `zh`
 * preference yields Chinese feedback; every other/unknown preference uses
 * English. The Client handles browser-language fallback for its own UI.
 */

function normalizeLocaleId(value) {
  if (typeof value !== 'string') return null
  const id = value.trim().toLowerCase()
  if (id === 'zh' || id.startsWith('zh-') || id.startsWith('zh_')) return 'zh'
  if (id === 'en' || id.startsWith('en-') || id.startsWith('en_')) return 'en'
  return null
}

/**
 * Find the locale settings descriptor without depending on the profile's
 * internal row id. The locale plugin persists `{ preference?: string }`.
 * @param {any} settings Settings service (optional at runtime).
 * @returns {'zh' | 'en' | null}
 */
export function localeFromSettings(settings) {
  if (!settings || typeof settings.describe !== 'function') return null
  try {
    const descriptors = settings.describe({ redactSecrets: true })
    if (!Array.isArray(descriptors)) return null
    const named = descriptors.find(descriptor =>
      descriptor && typeof descriptor.ns === 'string'
      && /(^|:)locale$/i.test(descriptor.ns)
      && descriptor.value && typeof descriptor.value === 'object')
    const anyPreference = descriptors.find(descriptor =>
      descriptor && descriptor.value && typeof descriptor.value === 'object'
      && typeof descriptor.value.preference === 'string')
    return normalizeLocaleId(named?.value?.preference) ?? normalizeLocaleId(anyPreference?.value?.preference)
  } catch {
    return null
  }
}

/**
 * Read the current Host-side DSH locale for command feedback.
 * @param {any} ctx Host context; `settings` may not be composed.
 * @returns {'zh' | 'en'}
 */
export function hostLocale(ctx) {
  try {
    const settings = typeof ctx?.get === 'function' ? ctx.get('settings') : undefined
    return localeFromSettings(settings) ?? 'en'
  } catch {
    return 'en'
  }
}
