/**
 * A picture that came as letters (base64), as an address for an <img>: made once, however often it's drawn. As letters
 * it's hundreds of kilobytes that React, and then the page, go through again each time.
 *
 *   <img src={pictureUrl(touch.picture.jpeg)} />     → "blob:http://…"
 *
 * Used by: screens/chat (Touches.tsx, BrowserScene.tsx, film/)
 */
const urls = new Map<string, string>()

/** Kept at most: the oldest are forgotten, and made again if they're still wanted. */
const MOST = 600

export function pictureUrl(jpeg: string): string {
  const known = urls.get(jpeg)
  if (known !== undefined) return known
  const letters = atob(jpeg)
  const bytes = Uint8Array.from(letters, (letter) => letter.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }))
  urls.set(jpeg, url)
  if (urls.size > MOST) {
    const [oldest] = urls.keys()
    if (oldest !== undefined) urls.delete(oldest)
  }
  return url
}
