import type { Locator, Page } from '@playwright/test'

// Visual aids for the demo video, drawn above the app: a mouse pointer (headless Chromium records
// none) and full-screen title cards. They are not part of the app's UI. Captions are not drawn in
// the page, where they would hide the app: their times are recorded, and render.ts draws them in
// a band below it.

declare global {
  interface Window {
    demoOverlay: {
      card: (title: string, subtitle: string, footer: string) => void
      hideCard: () => void
    }
  }
}

/** Installed in every document of the page before the app's own scripts. */
function install(): void {
  const font = '"Open Sans", "Helvetica Neue", Roboto, Arial, sans-serif'
  const layer = (z: number): HTMLDivElement => {
    const element = document.createElement('div')
    element.style.cssText = `position:fixed;pointer-events:none;z-index:${String(z)};`
    return element
  }

  const pointer = layer(2147483646)
  pointer.style.cssText +=
    'left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;' +
    'background:rgba(0,0,0,0.35);border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,0.5);' +
    'transition:transform 120ms ease-out;transform:translate(-100px,-100px);'
  let x = -100
  let y = -100
  const place = (scale: number): void => {
    pointer.style.transform = `translate(${String(x)}px,${String(y)}px) scale(${String(scale)})`
  }
  document.addEventListener('mousemove', (event) => {
    x = event.clientX
    y = event.clientY
    place(1)
  }, true)
  document.addEventListener('mousedown', () => {
    place(0.7)
  }, true)
  document.addEventListener('mouseup', () => {
    place(1)
  }, true)

  // Above the pointer, which it hides.
  const card = layer(2147483647)
  card.style.cssText +=
    'inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;' +
    `background:#0f141a;color:#fff;font-family:${font};text-align:center;padding:0 10%;` +
    'opacity:0;transition:opacity 400ms ease-in-out;'

  const attach = (): void => {
    document.body.append(pointer, card)
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach)
  } else {
    attach()
  }

  window.demoOverlay = {
    card: (title, subtitle, footer) => {
      card.replaceChildren()
      const line = (text: string, style: string): void => {
        const element = document.createElement('div')
        element.textContent = text
        element.style.cssText = style
        card.append(element)
      }
      line(title, 'font-size:48px;font-weight:700;')
      line(subtitle, 'font-size:26px;line-height:1.4;color:#c6cdd5;max-width:900px;')
      line(footer, 'font-size:20px;color:#8d99a8;margin-top:24px;')
      card.style.opacity = '1'
    },
    hideCard: () => {
      card.style.opacity = '0'
    },
  }
}

/** A caption shown from `start` to `end`, in seconds from the start of the recording. */
export interface Caption {
  text: string
  start: number
  end: number
}

export class Overlay {
  /** Every caption shown so far, the last one possibly still open (`end` is Infinity). */
  readonly captions: Caption[] = []
  private readonly page: Page
  private readonly startedAt: number

  constructor(page: Page, startedAt: number) {
    this.page = page
    this.startedAt = startedAt
  }

  /** `startedAt`: when the recording started, as `Date.now()` gives it. */
  static async install(page: Page, startedAt: number): Promise<Overlay> {
    await page.addInitScript(install)
    return new Overlay(page, startedAt)
  }

  /** Show `text` below the app until the next caption; an empty `text` shows none. */
  caption(text: string): void {
    const now = (Date.now() - this.startedAt) / 1000
    const open = this.captions.at(-1)
    if (open?.end === Infinity) {
      open.end = now
    }
    if (text !== '') {
      this.captions.push({ text, start: now, end: Infinity })
    }
  }

  async card(title: string, subtitle: string, footer: string): Promise<void> {
    await this.page.evaluate(
      ([t, s, f]) => {
        window.demoOverlay.card(t, s, f)
      },
      [title, subtitle, footer] as const,
    )
  }

  async hideCard(): Promise<void> {
    await this.page.evaluate(() => {
      window.demoOverlay.hideCard()
    })
  }

  /** Glide the pointer to the middle of `target`, as a person would. */
  async moveTo(target: Locator): Promise<void> {
    await target.scrollIntoViewIfNeeded()
    const box = await target.boundingBox()
    if (box === null) {
      throw new Error('The target of the pointer is not visible')
    }
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 })
    await this.page.waitForTimeout(250)
  }

  async click(target: Locator): Promise<void> {
    await this.moveTo(target)
    await target.click()
  }

  async type(target: Locator, text: string): Promise<void> {
    await this.click(target)
    await target.pressSequentially(text, { delay: 35 })
  }
}
