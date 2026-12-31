/** System furniture shared by the phone and tablet screens. Coloured through `color` on the element. */

const signal = `<svg width="19" height="12" viewBox="0 0 19 12" fill="currentColor">
  <rect x="0" y="7.6" width="3.2" height="4.4" rx="1"/><rect x="5.1" y="5.2" width="3.2" height="6.8" rx="1"/>
  <rect x="10.2" y="2.7" width="3.2" height="9.3" rx="1"/><rect x="15.3" y="0" width="3.2" height="12" rx="1"/></svg>`

const wifi = `<svg width="17" height="12" viewBox="0 0 17 12" fill="none" stroke="currentColor" stroke-width="2.15">
  <path d="M1 4.35a10.9 10.9 0 0 1 15 0"/><path d="M3.75 7.2a6.95 6.95 0 0 1 9.5 0"/>
  <path d="M8.5 11.9 6.1 9.5a3.4 3.4 0 0 1 4.8 0Z" fill="currentColor" stroke="none"/></svg>`

const battery = (level) => `<svg width="27" height="13" viewBox="0 0 27 13" fill="currentColor">
  <rect x=".5" y=".5" width="23.5" height="12" rx="3.8" fill="none" stroke="currentColor" opacity=".38"/>
  <path d="M25.4 4.4v4.2a2.3 2.3 0 0 0 0-4.2Z" opacity=".45"/>
  <rect x="2" y="2" width="${(20.5 * level).toFixed(2)}" height="9" rx="2.4"/></svg>`

const font = "font: 600 17px/1 'Inter Variable', sans-serif; font-variant-numeric: tabular-nums; letter-spacing: -0.025em"

/** `--line` is the height of its middle, `--clear` the room it leaves on the right for a camera in the corner. */
customElements.define(
  'status-bar',
  class extends HTMLElement {
    connectedCallback() {
      const time = this.getAttribute('time') ?? '9:41'
      const level = Number(this.getAttribute('battery') ?? 0.82)
      const date = this.getAttribute('date')
      const icons = `<span style="display:flex;align-items:center;gap:6.5px">${signal}${wifi}${battery(level)}</span>`
      this.style.cssText += date
        ? `;position:absolute;inset:0 0 auto;height:24px;padding:0 20px;display:flex;align-items:center;justify-content:space-between;z-index:50;${font.replace('17px', '13px')}`
        : `;position:absolute;inset:0 0 auto;height:59px;z-index:50;${font}`
      this.innerHTML = date
        ? `<span>${time}<span style="margin-left:8px">${date}</span></span><span style="transform:scale(.86);transform-origin:right">${icons}</span>`
        : `<span style="position:absolute;left:69px;top:var(--line,33px);transform:translate(-50%,-50%)">${time}</span>
           <span style="position:absolute;right:var(--clear,32px);top:var(--line,33px);transform:translateY(-50%)">${icons}</span>`
    }
  },
)

customElements.define(
  'home-bar',
  class extends HTMLElement {
    connectedCallback() {
      const width = this.getAttribute('width') ?? 144
      this.style.cssText += `;position:absolute;left:50%;bottom:8px;width:${width}px;height:5px;margin-left:${-width / 2}px;border-radius:3px;background:currentColor;z-index:50`
    }
  },
)
