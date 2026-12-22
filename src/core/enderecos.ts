/** Endereço de galpão: rua (letra), módulo (posição ao longo da rua) e nível (altura). Ex.: "B-04-2". */
export interface Endereco { rua: string; modulo: number; nivel: number }

export function lerEndereco(texto: string): Endereco | null {
  const m = /^([A-Z])-?(\d{2})-?([1-9])$/.exec(texto.trim().toUpperCase())
  if (!m || Number(m[2]) < 1) return null
  return { rua: m[1]!, modulo: Number(m[2]), nivel: Number(m[3]) }
}
export const escreverEndereco = (e: Endereco) => `${e.rua}-${String(e.modulo).padStart(2, '0')}-${e.nivel}`

/**
 * Ordem em serpentina: sobe a primeira rua visitada, desce a segunda, e assim por diante.
 * A alternância conta só as ruas com parada; pular uma rua vazia não pode inverter o sentido.
 * No mesmo módulo, do nível mais baixo para o mais alto.
 */
export function serpentina<T>(paradas: readonly T[], endereco: (p: T) => Endereco): T[] {
  const ruas = [...new Set(paradas.map((p) => endereco(p).rua))].sort()
  const sentido = new Map(ruas.map((r, i) => [r, i % 2 === 0 ? 1 : -1]))
  return [...paradas].sort((pa, pb) => {
    const a = endereco(pa)
    const b = endereco(pb)
    if (a.rua !== b.rua) return a.rua < b.rua ? -1 : 1
    return (a.modulo - b.modulo) * sentido.get(a.rua)! || a.nivel - b.nivel
  })
}

export interface Ponto { rua: number; modulo: number }
const METROS_ENTRE_RUAS = 4
const METROS_POR_MODULO = 1.5
const indice = (rua: string) => rua.charCodeAt(0) - 65

/**
 * Caminho a pé pelas paradas, saindo da doca (frente da rua A) e voltando a ela.
 * Só se troca de rua pela frente (módulo 0) ou pelo fundo (depois do último módulo).
 */
export function caminhoAPe(paradas: readonly Endereco[], modulos: number): Ponto[] {
  if (!paradas.length) return []
  const fundo = modulos + 1
  const pontos: Ponto[] = [{ rua: 0, modulo: 0 }]
  for (const alvo of [...paradas.map((e) => ({ rua: indice(e.rua), modulo: e.modulo })), { rua: 0, modulo: 0 }]) {
    const de = pontos.at(-1)!
    if (de.rua !== alvo.rua) {
      const pelaFrente = de.modulo + alvo.modulo
      const peloFundo = fundo - de.modulo + (fundo - alvo.modulo)
      const corredor = pelaFrente <= peloFundo ? 0 : fundo
      pontos.push({ rua: de.rua, modulo: corredor }, { rua: alvo.rua, modulo: corredor })
    }
    pontos.push(alvo)
  }
  return pontos.filter((p, i) => i === 0 || p.rua !== pontos[i - 1]!.rua || p.modulo !== pontos[i - 1]!.modulo)
}

export function metros(pontos: readonly Ponto[]): number {
  let total = 0
  for (let i = 1; i < pontos.length; i++) {
    total += Math.abs(pontos[i]!.rua - pontos[i - 1]!.rua) * METROS_ENTRE_RUAS
    total += Math.abs(pontos[i]!.modulo - pontos[i - 1]!.modulo) * METROS_POR_MODULO
  }
  return total
}
