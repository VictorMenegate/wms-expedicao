/** Pedido como chega de fora. Um canal real entraria aqui, atrás da mesma interface. */
export interface PedidoExterno {
  numero: number; canal: string; cliente: string; cidade: string; uf: string; transportadoraId: number
  itens: { sku: string; quantidade: number }[]
}
export interface Canal { buscar(aPartirDe: number, quantos: number): PedidoExterno[] }

const NOMES = ['Aline', 'Bruno', 'Célia', 'Davi', 'Elisa', 'Fausto', 'Geni', 'Heitor', 'Íris', 'Jonas', 'Lígia', 'Murilo', 'Noêmia', 'Otávio', 'Priscila', 'Rui', 'Selma', 'Tadeu', 'Vera', 'Zélia']
const SOBRENOMES = ['Amparo', 'Bastos', 'Cordeiro', 'Dutra', 'Escobar', 'Fontana', 'Guedes', 'Horta', 'Inácio', 'Lacerda', 'Matoso', 'Novais', 'Peçanha', 'Quadros', 'Rezende', 'Sampaio', 'Tolentino']
const CIDADES: [string, string][] = [['Campinas', 'SP'], ['Londrina', 'PR'], ['Joinville', 'SC'], ['Niterói', 'RJ'], ['Uberlândia', 'MG'], ['Pelotas', 'RS'], ['Santos', 'SP'], ['Vitória', 'ES'], ['Maringá', 'PR'], ['Goiânia', 'GO'], ['Blumenau', 'SC']]
const CANAIS = ['Loja própria', 'Mercadão', 'Vitrine']

/** Sorteio com semente (mulberry32): o mesmo número de pedido dá sempre o mesmo pedido. */
export function sorteador(semente: number) {
  let s = semente >>> 0
  const proximo = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { ate: (n: number) => Math.floor(proximo() * n), de: <T>(l: readonly T[]) => l[Math.floor(proximo() * l.length)]! }
}

export const canalSimulado = (skus: readonly string[], transportadoras: readonly number[]): Canal => ({
  buscar: (aPartirDe, quantos) => Array.from({ length: quantos }, (_, i) => {
    const numero = aPartirDe + i
    const s = sorteador(numero * 7919)
    const itens = new Map<string, number>()
    const linhas = 1 + s.ate(4)
    while (itens.size < linhas) itens.set(s.de(skus), 1 + (s.ate(3) ? s.ate(3) : s.ate(8)))
    const [cidade, uf] = s.de(CIDADES)
    return {
      numero, canal: s.de(CANAIS), cliente: `${s.de(NOMES)} ${s.de(SOBRENOMES)}`, cidade, uf,
      transportadoraId: s.de(transportadoras), itens: [...itens].map(([sku, quantidade]) => ({ sku, quantidade })),
    }
  }),
})
