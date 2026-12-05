export function canShareSelection(data: ShareData, browser: Pick<Navigator, 'share' | 'canShare'> = navigator) {
  if (!browser.share || !Object.keys(data).length) return false
  if (!browser.canShare) return !data.files && !!data.text
  return Object.entries(data).every(([key, value]) => browser.canShare({ [key]: value })) && browser.canShare(data)
}
