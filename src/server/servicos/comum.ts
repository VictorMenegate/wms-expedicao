import { avaliar, type Acao, type ItemSituacao, type Situacao, type Status } from '../../core/fluxo.ts'
import type { Db, Valor } from '../db.ts'
import { ErroDeRegra } from '../erros.ts'

export interface Contexto { db: Db; agora: Date }
export interface OperadorBanco { id: number; nome: string; supervisor: boolean }

export function operador(db: Db, id: number): OperadorBanco {
  const o = db.get<{ id: number; nome: string; supervisor: number }>('SELECT * FROM operador WHERE id = ?', id)
  if (!o) throw new ErroDeRegra('Operador não encontrado', 404)
  return { ...o, supervisor: o.supervisor === 1 }
}

export function registrar({ db, agora }: Contexto, pedidoId: number, operadorId: number | null, texto: string) {
  db.run('INSERT INTO evento (pedido_id, operador_id, texto, em) VALUES (?, ?, ?, ?)', pedidoId, operadorId, texto, agora.toISOString())
}

export interface ItemCarregado extends ItemSituacao { id: number; produtoId: number; sku: string; nome: string; ean: string; pesoG: number }
export interface PedidoCarregado extends Situacao {
  id: number; numero: number; versao: number; transportadoraId: number; ondaId: number | null
  status: Status; separador: string | null; conferente: string | null; itens: ItemCarregado[]
}

export function carregar(db: Db, id: number): PedidoCarregado {
  const p = db.get<Omit<PedidoCarregado, 'itens' | 'separadores'>>(`
    SELECT p.id, p.numero, p.versao, p.status, p.transportadora_id AS transportadoraId, p.onda_id AS ondaId,
      p.conferente_id AS conferenteId, c.nome AS conferente,
      CASE WHEN o.encerrada_em IS NULL THEN o.separador_id END AS separadorId, s.nome AS separador
    FROM pedido p LEFT JOIN onda o ON o.id = p.onda_id LEFT JOIN operador s ON s.id = o.separador_id
      LEFT JOIN operador c ON c.id = p.conferente_id
    WHERE p.id = ?`, id)
  if (!p) throw new ErroDeRegra('Pedido não encontrado', 404)
  const itens = db.all<Omit<ItemCarregado, 'faltaAceita'> & { faltaAceita: number }>(`
    SELECT i.id, i.produto_id AS produtoId, r.sku, r.nome, r.ean, r.peso_g AS pesoG, i.quantidade, i.coletado, i.falta,
      i.falta_aceita AS faltaAceita, COALESCE((SELECT SUM(v.quantidade) FROM volume_item v WHERE v.item_id = i.id), 0) AS conferido
    FROM pedido_item i JOIN produto r ON r.id = i.produto_id WHERE i.pedido_id = ? ORDER BY i.id`, id)
  const separadores = db.all<{ id: number }>('SELECT operador_id AS id FROM pedido_separador WHERE pedido_id = ?', id).map((l) => l.id)
  return { ...p, separadores, itens: itens.map((i) => ({ ...i, faltaAceita: i.faltaAceita === 1 })) }
}

function donoAtual(p: PedidoCarregado) {
  if (p.status === 'em_separacao') return p.separador
  return p.status === 'em_conferencia' ? p.conferente : null
}

/**
 * Muda o status passando pela regra e pela versão. `versao` é a que a pessoa viu na tela: se o pedido
 * andou desde então, ninguém é sobrescrito, a segunda ação recebe 409.
 */
export function mudar(ctx: Contexto, p: PedidoCarregado, acao: Acao, op: OperadorBanco, m: { texto: string; versao?: number; campos?: Record<string, Valor> }) {
  const r = avaliar(p, acao, op)
  if (!r.ok) {
    const dono = donoAtual(p)
    const motivo = r.conflito && dono && dono !== op.nome ? `Já está com ${dono}` : r.motivo
    throw new ErroDeRegra(`Pedido ${p.numero}: ${motivo}`, r.conflito ? 409 : 422)
  }
  const campos = { ...m.campos, status: r.para }
  const nomes = Object.keys(campos)
  const { mudou } = ctx.db.run(
    `UPDATE pedido SET ${nomes.map((n) => `${n} = ?`).join(', ')}, versao = versao + 1 WHERE id = ? AND versao = ?`,
    ...Object.values(campos), p.id, m.versao ?? p.versao)
  if (mudou !== 1) throw new ErroDeRegra(`Pedido ${p.numero} mudou enquanto a tela estava aberta`, 409)
  registrar(ctx, p.id, op.id, m.texto)
}
