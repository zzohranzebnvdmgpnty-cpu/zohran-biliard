type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; html?: string; on?: Record<string, (e: never) => void> };

/** Tiny element factory: h('button', { class: 'x', on: { click } }, 'Text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'on') for (const [e, fn] of Object.entries(v as object)) el.addEventListener(e, fn as EventListener);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

const PATHS = {
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  camera: '<path d="M3 8.5 12 4l9 4.5v7L12 20l-9-4.5z"/><path d="m3 8.5 9 4.5 9-4.5M12 13v7"/>',
  top: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="3.8" cy="6.8" r="1.4" fill="currentColor"/><circle cx="20.2" cy="6.8" r="1.4" fill="currentColor"/><circle cx="3.8" cy="17.2" r="1.4" fill="currentColor"/><circle cx="20.2" cy="17.2" r="1.4" fill="currentColor"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.9-1.2 1.8M12 16.6v.1"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-4"/>',
  rack: '<circle cx="12" cy="6" r="2.6"/><circle cx="9" cy="11.6" r="2.6"/><circle cx="15" cy="11.6" r="2.6"/><circle cx="6" cy="17.2" r="2.6"/><circle cx="12" cy="17.2" r="2.6"/><circle cx="18" cy="17.2" r="2.6"/>',
  hand: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  back: '<path d="m14.5 5-7 7 7 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  home: '<path d="M4 11.5 12 5l8 6.5V20h-5v-5H9v5H4z"/>',
  restart: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 3.5v4h-4"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.4"/><path d="M12 1.8v4M12 18.2v4M1.8 12h4M18.2 12h4"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9.5 2.8V6M14.5 2.8V6M9.5 18v3.2M14.5 18v3.2M2.8 9.5H6M2.8 14.5H6M18 9.5h3.2M18 14.5h3.2"/>',
  two: '<circle cx="8" cy="8.5" r="3.2"/><circle cx="16.4" cy="9.5" r="2.6"/><path d="M2.5 19c.4-3.6 2.6-5.5 5.5-5.5s5.100 1.900 5.500 5.500M15.500 14.200c3.300-.4 5.600 1.300 6 4.800"/>',
} as const;
export type IconName = keyof typeof PATHS;

export const icon = (name: IconName) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
