import { lerBipe } from './ean.ts'

export interface ItemConferencia { id: number; ean: string; nome: string; esperado: number; conferido: number }
export type TipoBipe = 'ok' | 'a_mais' | 'errado' | 'invalido'
export interface ResultadoBipe { tipo: TipoBipe; mensagem: string; itemId?: number; quantidade: number }

/** Decide o que um bipe significa para o pedido. Bipe recusado não conta nada, nem parte. */
export function bipar(itens: readonly ItemConferencia[], texto: string): ResultadoBipe {
  const lido = lerBipe(texto)
  if (!lido) return { tipo: 'invalido', mensagem: 'Código inválido', quantidade: 0 }
  const item = itens.find((i) => i.ean === lido.codigo)
  if (!item) return { tipo: 'errado', mensagem: 'Não é deste pedido', quantidade: 0 }
  const falta = item.esperado - item.conferido
  if (lido.quantidade > falta) {
    const mensagem = falta === 0 ? `A mais: ${item.nome} já fechou` : `A mais: ${item.nome} só precisa de ${falta}`
    return { tipo: 'a_mais', mensagem, itemId: item.id, quantidade: 0 }
  }
  return { tipo: 'ok', mensagem: `${item.nome} · ${item.conferido + lido.quantidade} de ${item.esperado}`, itemId: item.id, quantidade: lido.quantidade }
}

export const EMBALAGENS = { Envelope: 20, 'Caixa P': 120, 'Caixa M': 240, 'Caixa G': 420 } as const
export type Embalagem = keyof typeof EMBALAGENS
export const NOMES_EMBALAGEM = Object.keys(EMBALAGENS) as [Embalagem, ...Embalagem[]]

export const pesoEstimado = (itens: readonly { quantidade: number; pesoG: number }[], embalagem: Embalagem) =>
  itens.reduce<number>((s, i) => s + i.quantidade * i.pesoG, EMBALAGENS[embalagem])
/** Balança fora do esperado costuma ser item trocado. Tolerância: 10% ou 50 g, o que for maior. */
export const pesoSuspeito = (informadoG: number, estimadoG: number) =>
  Math.abs(informadoG - estimadoG) > Math.max(50, estimadoG * 0.1)
