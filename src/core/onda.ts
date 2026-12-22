import { caminhoAPe, metros, serpentina, type Endereco } from './enderecos.ts'

/** O carrinho tem 6 caixas, uma por pedido. */
export const CAIXAS = 6
export const UNIDADES_POR_ONDA = 60

export interface LinhaColeta {
  itemId: number; pedidoId: number; caixa: number; corteEm: string
  produtoId: number; endereco: Endereco
  quantidade: number; coletado: number; falta: number
}
export interface Parada {
  produtoId: number; endereco: Endereco
  quantidade: number; coletado: number; falta: number; pendente: number
  linhas: LinhaColeta[]
}

/** Junta o mesmo produto de vários pedidos numa parada só e põe as paradas em serpentina. */
export function montarColeta(linhas: readonly LinhaColeta[]): Parada[] {
  const porProduto = new Map<number, Parada>()
  for (const l of linhas) {
    let p = porProduto.get(l.produtoId)
    if (!p) porProduto.set(l.produtoId, (p = { produtoId: l.produtoId, endereco: l.endereco, quantidade: 0, coletado: 0, falta: 0, pendente: 0, linhas: [] }))
    p.quantidade += l.quantidade
    p.coletado += l.coletado
    p.falta += l.falta
    p.pendente += l.quantidade - l.coletado - l.falta
    p.linhas.push(l)
  }
  for (const p of porProduto.values()) p.linhas.sort((a, b) => a.caixa - b.caixa)
  return serpentina([...porProduto.values()], (p) => p.endereco)
}

/**
 * Reparte o que foi achado entre os pedidos. Quem corta antes recebe primeiro: com 3 unidades para
 * dois pedidos de 2, melhor um completo no prazo do que dois incompletos.
 */
export function distribuir(quantidade: number, linhas: readonly LinhaColeta[]): { itemId: number; coletado: number; falta: number }[] {
  const pede = (l: LinhaColeta) => l.quantidade - l.coletado - l.falta
  const total = linhas.reduce((s, l) => s + pede(l), 0)
  if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade > total) throw new RangeError('Quantidade fora do pedido na parada')
  let resta = quantidade
  return [...linhas]
    .filter((l) => pede(l) > 0)
    .sort((a, b) => a.corteEm.localeCompare(b.corteEm) || a.caixa - b.caixa)
    .map((l) => {
      const coletado = Math.min(resta, pede(l))
      resta -= coletado
      return { itemId: l.itemId, coletado, falta: pede(l) - coletado }
    })
}

export interface Candidato { id: number; corteEm: string; criadoEm: string; unidades: number; ruas: readonly string[] }
/**
 * Parte do pedido mais urgente e completa o carrinho com os que menos acrescentam ruas novas,
 * sem misturar cortes: um pedido folgado não pode atrasar um apertado.
 */
export function sugerirOnda(candidatos: readonly Candidato[], maxPedidos = CAIXAS, maxUnidades = UNIDADES_POR_ONDA): number[] {
  const fila = [...candidatos].sort((a, b) => a.corteEm.localeCompare(b.corteEm) || a.criadoEm.localeCompare(b.criadoEm) || a.id - b.id)
  const primeiro = fila.shift()
  if (!primeiro) return []
  const ruas = new Set(primeiro.ruas)
  const ids = [primeiro.id]
  let unidades = primeiro.unidades
  const novas = (c: Candidato) => c.ruas.filter((r) => !ruas.has(r)).length
  while (ids.length < maxPedidos) {
    const cabem = fila.filter((c) => c.corteEm === primeiro.corteEm && !ids.includes(c.id) && unidades + c.unidades <= maxUnidades)
    if (!cabem.length) break
    const melhor = cabem.reduce((a, b) => (novas(b) < novas(a) ? b : a))
    ids.push(melhor.id)
    unidades += melhor.unidades
    for (const r of melhor.ruas) ruas.add(r)
  }
  return ids
}

/** Metros a pé da onda contra buscar pedido por pedido, cada um saindo e voltando à doca. */
export function compararRota(linhas: readonly LinhaColeta[], modulos: number): { onda: number; avulso: number } {
  const rota = (ls: readonly LinhaColeta[]) => metros(caminhoAPe(montarColeta(ls).map((p) => p.endereco), modulos))
  const pedidos = [...new Set(linhas.map((l) => l.pedidoId))]
  return { onda: rota(linhas), avulso: pedidos.reduce((s, id) => s + rota(linhas.filter((l) => l.pedidoId === id)), 0) }
}
