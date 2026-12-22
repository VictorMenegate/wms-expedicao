/** Dígito verificador do EAN-13: pesos 1 e 3 alternados sobre os 12 primeiros. */
export function digitoEan13(doze: string): number {
  if (!/^\d{12}$/.test(doze)) throw new RangeError('São 12 dígitos')
  let soma = 0
  for (let i = 0; i < 12; i++) soma += Number(doze[i]) * (i % 2 ? 3 : 1)
  return (10 - (soma % 10)) % 10
}
export const eanValido = (codigo: string) => /^\d{13}$/.test(codigo) && digitoEan13(codigo.slice(0, 12)) === Number(codigo[12])

export const MAXIMO_POR_BIPE = 999
/**
 * Texto que chega do leitor (que é um teclado) para quantidade e código.
 * Aceita multiplicador ("12*789..."), sufixos de controle e UPC-A, que é um EAN-13 sem o zero à esquerda.
 */
export function lerBipe(texto: string): { quantidade: number; codigo: string } | null {
  const limpo = [...texto].filter((c) => c > ' ' && c !== '\u007f').join('')
  const m = /^(?:(\d{1,3})[*xX])?(\d{12,13})$/.exec(limpo)
  if (!m) return null
  const quantidade = m[1] === undefined ? 1 : Number(m[1])
  const codigo = m[2]!.padStart(13, '0')
  return quantidade >= 1 && eanValido(codigo) ? { quantidade, codigo } : null
}
