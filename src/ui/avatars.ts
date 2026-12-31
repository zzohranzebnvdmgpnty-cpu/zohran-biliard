/** Eight original character portraits drawn as SVG. */
interface Look {
  bg: [string, string];
  skin: string;
  hair: string;
  shirt: string;
  style: 'short' | 'long' | 'bun' | 'bald' | 'curly' | 'cap' | 'hijab' | 'swept';
  extra?: 'beard' | 'glasses' | 'moustache';
}

const LOOKS: Look[] = [
  { bg: ['#1f7a4c', '#0b2e1d'], skin: '#d9a078', hair: '#2a1a12', shirt: '#f3efe2', style: 'swept', extra: 'beard' },
  { bg: ['#8a5a1f', '#33200a'], skin: '#8a5636', hair: '#15100d', shirt: '#d8b06a', style: 'curly' },
  { bg: ['#28548c', '#0c1d33'], skin: '#efc3a0', hair: '#a4552a', shirt: '#dfe8f2', style: 'long' },
  { bg: ['#8c2836', '#330c13'], skin: '#c98e63', hair: '#1b1414', shirt: '#22262b', style: 'cap', extra: 'moustache' },
  { bg: ['#5a3a8c', '#1e1233'], skin: '#e6b48f', hair: '#3a2a52', shirt: '#cfc2ec', style: 'hijab' },
  { bg: ['#2b7f86', '#0b2c2f'], skin: '#6f4429', hair: '#0f0c0a', shirt: '#f0f4f4', style: 'bald', extra: 'glasses' },
  { bg: ['#a0651a', '#3a2206'], skin: '#f2cdb0', hair: '#d9b15a', shirt: '#3a2418', style: 'bun', extra: 'glasses' },
  { bg: ['#4b5563', '#161b22'], skin: '#dba97f', hair: '#b9bec5', shirt: '#0f6b41', style: 'short', extra: 'moustache' },
];
export const AVATAR_COUNT = LOOKS.length;

let uid = 0;
export function avatar(index: number): string {
  const l = LOOKS[((index % LOOKS.length) + LOOKS.length) % LOOKS.length];
  const id = `av${uid++}`;
  const back: Record<Look['style'], string> = {
    short: '', swept: '', bald: '', cap: '',
    curly: `<circle cx="32" cy="22" r="15.500" fill="${l.hair}"/><circle cx="20" cy="26" r="6" fill="${l.hair}"/><circle cx="44" cy="26" r="6" fill="${l.hair}"/>`,
    long: `<path d="M17 27c0-11 6-17 15-17s15 6 15 17c0 9 1 15 3 20H14c2-5 3-11 3-20z" fill="${l.hair}"/>`,
    bun: `<circle cx="32" cy="9.500" r="5.500" fill="${l.hair}"/><path d="M19 27c0-10 5-15 13-15s13 5 13 15z" fill="${l.hair}"/>`,
    hijab: `<path d="M14 30c0-13 7-20 18-20s18 7 18 20c0 9-3 18-6 22H20c-3-4-6-13-6-22z" fill="${l.hair}"/>`,
  };
  const front: Record<Look['style'], string> = {
    short: `<path d="M20.500 26c-1-9 4-14 11.500-14s12.500 5 11.500 14c-1.500-4-3-6-4-7-4 1.500-11 1.500-15 0-1 1-2.500 3-4 7z" fill="${l.hair}"/>`,
    swept: `<path d="M20 27c-2-11 4-17 13-17 8 0 13 6 11 16-1.500-4-3-6-5-7.500-5 2-10 1.500-14-1-2 2-4 5-5 9.500z" fill="${l.hair}"/>`,
    bald: '',
    cap: `<path d="M19 22c0-7 5-11.500 13-11.500S45 15 45 22z" fill="${l.shirt}"/><path d="M18 21.500h27c4 0 6.500 1 7.500 3H18z" fill="#d8b06a"/>`,
    curly: `<path d="M20.500 25c1-6 5-9 11.500-9s10.500 3 11.500 9c-3-3-6-4.500-11.500-4.500S23.500 22 20.500 25z" fill="${l.hair}"/>`,
    long: `<path d="M20.500 28c0-8 4-13 11.500-13s11.500 5 11.500 13c-3-1-9-4-11-8-2 4-8 7-12 8z" fill="${l.hair}"/>`,
    bun: `<path d="M20.500 26c0-7 4-11 11.500-11s11.500 4 11.500 11c-3-4-7-6-11.500-6s-8.500 2-11.500 6z" fill="${l.hair}"/>`,
    hijab: `<path d="M20 30c0-9 4-14 12-14s12 5 12 14c0-6-4-10-12-10s-12 4-12 10z" fill="#54407a"/>`,
  };
  const extra =
    l.extra === 'beard'
      ? `<path d="M20.800 29c.3 9 5 14.500 11.200 14.500S42.900 38 43.200 29c-2 4-3.500 5-6 5.200-2-1.200-8.400-1.200-10.400 0-2.500-.2-4-1.200-6-5.200z" fill="${l.hair}"/><path d="M28.800 37.200c2 1.200 4.400 1.200 6.400 0" stroke="#7a3b2e" stroke-width="1.600" fill="none" stroke-linecap="round"/>`
      : l.extra === 'moustache'
        ? `<path d="M26 35.400c2-2.200 4.600-2 6-.8 1.400-1.200 4-1.400 6 .8-2 1-4.500 1-6 .2-1.500.8-4 .8-6-.2z" fill="${l.hair}"/>`
        : '';
  const glasses =
    l.extra === 'glasses'
      ? '<g fill="none" stroke="#14181c" stroke-width="1.500"><circle cx="27" cy="28" r="4.200"/><circle cx="37" cy="28" r="4.200"/><path d="M31.200 27.600h1.600"/></g>'
      : '';
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${l.bg[0]}"/><stop offset="1" stop-color="${l.bg[1]}"/></linearGradient></defs>
  <rect width="64" height="64" fill="url(#${id})"/>${back[l.style]}
  <path d="M10 64c1-11 8-17 22-17s21 6 22 17z" fill="${l.shirt}"/>
  <path d="M27 40h10v8c-2 3.500-8 3.500-10 0z" fill="${l.skin}" style="filter:brightness(.86)"/>
  <path d="M20.500 27c0-8 4-12.500 11.500-12.500S43.500 19 43.500 27c0 9-5 15.500-11.500 15.500S20.500 36 20.500 27z" fill="${l.skin}"/>
  <g fill="#1a1412"><circle cx="27.200" cy="28" r="1.500"/><circle cx="36.800" cy="28" r="1.500"/></g>
  <path d="M24.500 24.300c1.500-1 3.500-1 5 0M34.500 24.300c1.500-1 3.500-1 5 0" stroke="#2a1d17" stroke-width="1.300" fill="none" stroke-linecap="round"/>
  ${l.extra === 'beard' || l.extra === 'moustache' ? '' : '<path d="M28.300 35.800c2.200 1.800 5.200 1.800 7.400 0" stroke="#8a4a3a" stroke-width="1.600" fill="none" stroke-linecap="round"/>'}
  ${extra}${front[l.style]}${glasses}</svg>`;
}
