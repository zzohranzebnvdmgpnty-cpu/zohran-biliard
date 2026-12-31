import { ballColor, isStripe } from '../render/ballMaterial';

/** Small shaded ball for the interface, matching the 3D balls. */
export function miniBall(n: number, className = ''): string {
  const c = ballColor(n);
  const id = `mb${n}`;
  const body = isStripe(n)
    ? `<circle cx="20" cy="20" r="19" fill="#f7f3e8"/><path d="M3.800 10h32.400a19 19 0 0 1 0 20H3.800a19 19 0 0 1 0-20z" fill="${c}"/>`
    : `<circle cx="20" cy="20" r="19" fill="${c}"/>`;
  const label = n
    ? `<circle cx="20" cy="20" r="9.200" fill="#f7f3e8"/><text x="20" y="24.600" text-anchor="middle" font-family="Archivo, Arial, sans-serif" font-weight="700" font-size="${n > 9 ? 11.5 : 13}" fill="#0b0b0d">${n}</text>`
    : '';
  return `<svg class="mini-ball ${className}" viewBox="0 0 40 40" role="img" aria-label="${n ? `${n} ball` : 'Cue ball'}"><defs><radialGradient id="${id}" cx=".36" cy=".28" r=".8"><stop stop-color="#fff" stop-opacity=".55"/><stop offset=".22" stop-color="#fff" stop-opacity=".08"/><stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient></defs>${body}${label}<circle cx="20" cy="20" r="19" fill="url(#${id})"/></svg>`;
}
