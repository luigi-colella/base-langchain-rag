import type { Locator, Page } from '@playwright/test'

// Visual aids for the demo video, drawn above the app: a mouse pointer (headless Chromium records
// none), a caption bar, and full-screen title cards. They are not part of the app's UI.

declare global {
  interface Window {
    demoOverlay: {
      caption: (text: string) => void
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

  const pointer = layer(2147483647)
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

  const caption = layer(2147483646)
  caption.style.cssText +=
    'left:50%;bottom:28px;transform:translateX(-50%);max-width:80%;padding:12px 24px;border-radius:12px;' +
    `background:rgba(15,20,26,0.88);color:#fff;font:600 22px/1.35 ${font};text-align:center;` +
    'opacity:0;transition:opacity 250ms ease-in-out;'

  const card = layer(2147483645)
  card.style.cssText +=
    'inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;' +
    `background:#0f141a;color:#fff;font-family:${font};text-align:center;padding:0 10%;` +
    'opacity:0;transition:opacity 400ms ease-in-out;'

  const attach = (): void => {
    document.body.append(card, caption, pointer)
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach)
  } else {
    attach()
  }

  window.demoOverlay = {
    caption: (text) => {
      caption.textContent = text
      caption.style.opacity = text === '' ? '0' : '1'
    },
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

export class Overlay {
  private readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  static async install(page: Page): Promise<Overlay> {
    await page.addInitScript(install)
    return new Overlay(page)
  }

  async caption(text: string): Promise<void> {
    await this.page.evaluate((value) => {
      window.demoOverlay.caption(value)
    }, text)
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
