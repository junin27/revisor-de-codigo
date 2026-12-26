// Ícones de traço, 24x24. O Desktop desenha o SVG como imagem, então a cor vai no arquivo.
export const TRACOS = {
  anterior: '<path d="M15 5l-7 7 7 7"/>',
  proxima: '<path d="M9 5l7 7-7 7"/>',
  aceitar: '<path d="M4.5 12.5l5 5 10-11"/>',
  recusar: '<path d="M6 6l12 12M18 6L6 18"/>',
  desfazer: '<path d="M8 5L3.5 9.5 8 14"/><path d="M4 9.5h10a5.5 5.5 0 010 11H9"/>',
  ampliar: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  comentar: '<path d="M4 5h16v11H11l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  perguntar: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.500 1.200-1.500 2.300"/><path d="M12 17v.01"/>',
  analisar: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.500 15.500L21 21M7.500 10.500l2.200 2.200 3.800-4"/>',
  ver: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  aovivo: '<circle cx="12" cy="12" r="2.500"/><path d="M7.500 7.500a6.400 6.400 0 000 9M16.500 7.500a6.400 6.400 0 010 9M4.700 4.700a10.300 10.300 0 000 14.600M19.300 4.700a10.300 10.300 0 010 14.600"/>',
  inicio: '<path d="M3.500 11.500L12 4l8.500 7.500M6 9.500V20h12V9.500M10 20v-6h4v6"/>',
  ligar: '<path d="M12 3v9M7 6.500a7.500 7.500 0 1010 0"/>',
  atualizar: '<path d="M20 11a8 8 0 00-14.500-4L3 9.500M3 4v5.500h5.500M4 13a8 8 0 0014.500 4l2.500-2.500M21 20v-5.500h-5.500"/>',
  quebrar: '<path d="M4 6h16M4 12h13a3 3 0 010 6h-4M15 15.500L12.500 18l2.500 2.500M4 18h4"/>',
  ide: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 4l-3 16"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  fechar: '<path d="M7 7l10 10M17 7L7 17"/>',
  enviar: '<path d="M12 19V5M6 11l6-6 6 6"/>',
} as const

export type Icone = keyof typeof TRACOS

export function svg(nome: Icone, cor: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${cor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${TRACOS[nome]}</svg>`
}
