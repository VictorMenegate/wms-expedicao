/** Larguras de barra e espaço de cada símbolo, de 0 a 106. Todo símbolo ocupa 11 módulos; o final (106) ocupa 13. */
const SIMBOLOS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
  '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
  '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
  '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ')
const PARA_C = 99
const PARA_B = 100
const INICIO_B = 104
const INICIO_C = 105
const FIM = 106
export const SILENCIO = 10

const digitosEm = (t: string, i: number) => /^\d*/.exec(t.slice(i))![0].length

/**
 * Texto ASCII para os valores do Code 128, com início, verificador e fim.
 * O conjunto C põe dois dígitos num símbolo, mas trocar de conjunto custa um: só compensa a partir
 * de 4 dígitos nas pontas e de 6 no meio.
 */
export function valoresCode128(texto: string): number[] {
  if (!/^[\x20-\x7e]+$/.test(texto)) throw new RangeError('Code 128 B aceita só ASCII visível')
  const inicioC = digitosEm(texto, 0) >= 4 || /^\d\d$/.test(texto)
  let emC = inicioC
  const v = [inicioC ? INICIO_C : INICIO_B]
  for (let i = 0; i < texto.length; ) {
    const n = digitosEm(texto, i)
    if (emC) {
      if (n >= 2) { v.push(Number(texto.slice(i, i + 2))); i += 2 } else { v.push(PARA_B); emC = false }
      continue
    }
    const compensa = n >= 6 || (n >= 4 && i + n === texto.length)
    if (compensa && n % 2 === 0) { v.push(PARA_C); emC = true; continue }
    v.push(texto.charCodeAt(i) - 32)
    i++
  }
  const soma = v.reduce((s, x, i) => s + x * Math.max(1, i), 0)
  return [...v, soma % 103, FIM]
}

export interface Barra { x: number; largura: number }
/** Só as barras pretas, em módulos, já com a zona de silêncio dos dois lados. */
export function barrasCode128(texto: string): { barras: Barra[]; largura: number } {
  const barras: Barra[] = []
  let x = SILENCIO
  for (const valor of valoresCode128(texto)) {
    ;[...SIMBOLOS[valor]!].forEach((c, i) => {
      const largura = Number(c)
      if (i % 2 === 0) barras.push({ x, largura })
      x += largura
    })
  }
  return { barras, largura: x + SILENCIO }
}
