import type { Db } from '../db.ts'
import { ErroDeRegra } from '../erros.ts'

export interface Posicao {
  id: number; rua: string; modulo: number; nivel: number; saldo: number
  produtoId: number | null; sku: string | null; nome: string | null; ean: string | null; reservado: number
}
/** Reservado: o que os pedidos em aberto ainda vão tirar da prateleira. */
export const verGalpao = (db: Db) => db.all<Posicao>(`
  SELECT e.id, e.rua, e.modulo, e.nivel, e.saldo, e.produto_id AS produtoId, r.sku, r.nome, r.ean,
    COALESCE((SELECT SUM(i.quantidade - i.coletado - i.falta) FROM pedido_item i JOIN pedido p ON p.id = i.pedido_id
      WHERE i.produto_id = e.produto_id AND p.status IN ('aguardando', 'em_separacao')), 0) AS reservado
  FROM endereco e LEFT JOIN produto r ON r.id = e.produto_id ORDER BY e.rua, e.modulo, e.nivel`)

function posicao(db: Db, id: number) {
  const e = db.get<{ id: number; produto_id: number | null; saldo: number }>('SELECT * FROM endereco WHERE id = ?', id)
  if (!e) throw new ErroDeRegra('Endereço não encontrado', 404)
  return e
}

export function contar(db: Db, id: number, saldo: number) {
  if (posicao(db, id).produto_id === null) throw new ErroDeRegra('Endereço vazio')
  db.run('UPDATE endereco SET saldo = ? WHERE id = ?', saldo, id)
}

export function moverProduto(db: Db, origemId: number, destinoId: number) {
  db.tx(() => {
    const de = posicao(db, origemId)
    const para = posicao(db, destinoId)
    if (de.produto_id === null) throw new ErroDeRegra('Endereço vazio')
    if (para.produto_id !== null) throw new ErroDeRegra('Destino ocupado', 409)
    db.run('UPDATE endereco SET produto_id = NULL, saldo = 0 WHERE id = ?', de.id)
    db.run('UPDATE endereco SET produto_id = ?, saldo = ? WHERE id = ?', de.produto_id, de.saldo, para.id)
  })
}
