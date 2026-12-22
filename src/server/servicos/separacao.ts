import type { Endereco } from '../../core/enderecos.ts'
import { lerBipe } from '../../core/ean.ts'
import { pendente } from '../../core/fluxo.ts'
import { CAIXAS, compararRota, distribuir, montarColeta, sugerirOnda, type LinhaColeta } from '../../core/onda.ts'
import type { Db } from '../db.ts'
import { ErroDeRegra } from '../erros.ts'
import { carregar, mudar, operador, registrar, type Contexto } from './comum.ts'

interface Onda { id: number; separadorId: number; separador: string; criadaEm: string; encerradaEm: string | null; resultado: 'concluida' | 'devolvida' | null }
const SQL_ONDA = `SELECT o.id, o.separador_id AS separadorId, s.nome AS separador, o.criada_em AS criadaEm, o.encerrada_em AS encerradaEm, o.resultado
  FROM onda o JOIN operador s ON s.id = o.separador_id`

function buscarOnda(db: Db, id: number): Onda {
  const o = db.get<Onda>(`${SQL_ONDA} WHERE o.id = ?`, id)
  if (!o) throw new ErroDeRegra('Onda não encontrada', 404)
  return o
}
function ondaAberta(db: Db, id: number, operadorId: number): Onda {
  const o = buscarOnda(db, id)
  if (o.encerradaEm) throw new ErroDeRegra('Onda já encerrada', 409)
  if (o.separadorId !== operadorId) throw new ErroDeRegra(`Onda está com ${o.separador}`, 409)
  return o
}

type LinhaBanco = Omit<LinhaColeta, 'endereco'> & Endereco & { sku: string; nome: string; ean: string; saldo: number }
function linhasDaOnda(db: Db, id: number) {
  const linhas = db.all<LinhaBanco>(`
    SELECT i.id AS itemId, i.pedido_id AS pedidoId, op.caixa, p.corte_em AS corteEm, i.produto_id AS produtoId,
      i.quantidade, i.coletado, i.falta, e.rua, e.modulo, e.nivel, e.saldo, r.sku, r.nome, r.ean
    FROM onda_pedido op JOIN pedido p ON p.id = op.pedido_id AND p.onda_id = op.onda_id
      JOIN pedido_item i ON i.pedido_id = p.id JOIN produto r ON r.id = i.produto_id JOIN endereco e ON e.produto_id = r.id
    WHERE op.onda_id = ?`, id)
  return linhas.map((l) => ({ ...l, endereco: { rua: l.rua, modulo: l.modulo, nivel: l.nivel } }))
}

export const planta = (db: Db) =>
  db.get<{ ruas: number; modulos: number }>('SELECT COUNT(DISTINCT rua) AS ruas, MAX(modulo) AS modulos FROM endereco')!

export function verOnda(db: Db, id: number) {
  const onda = buscarOnda(db, id)
  const linhas = linhasDaOnda(db, id)
  const produtos = new Map(linhas.map((l) => [l.produtoId, { sku: l.sku, nome: l.nome, ean: l.ean, saldo: l.saldo }]))
  const pedidos = db.all<{ id: number; numero: number; caixa: number; cliente: string; corteEm: string; transportadora: string }>(`
    SELECT p.id, p.numero, op.caixa, p.cliente, p.corte_em AS corteEm, t.nome AS transportadora FROM onda_pedido op
      JOIN pedido p ON p.id = op.pedido_id JOIN transportadora t ON t.id = p.transportadora_id WHERE op.onda_id = ? ORDER BY op.caixa`, id)
  const galpao = planta(db)
  return {
    ...onda, pedidos, planta: galpao, rota: compararRota(linhas, galpao.modulos),
    paradas: montarColeta(linhas).map((p) => ({ ...p, ...produtos.get(p.produtoId)! })),
  }
}
export type OndaVista = ReturnType<typeof verOnda>

export function listarOndas(db: Db) {
  return db.all<Onda & { pedidos: number; unidades: number; feitas: number }>(`
    SELECT o.*, COUNT(DISTINCT op.pedido_id) AS pedidos, COALESCE(SUM(i.quantidade), 0) AS unidades, COALESCE(SUM(i.coletado + i.falta), 0) AS feitas
    FROM (${SQL_ONDA}) o JOIN onda_pedido op ON op.onda_id = o.id JOIN pedido_item i ON i.pedido_id = op.pedido_id
    GROUP BY o.id ORDER BY o.encerradaEm IS NOT NULL, o.id DESC LIMIT 60`)
}
export type OndaResumo = ReturnType<typeof listarOndas>[number]

export function sugestao(db: Db): number[] {
  const linhas = db.all<{ id: number; corteEm: string; criadoEm: string; unidades: number; ruas: string }>(`
    SELECT p.id, p.corte_em AS corteEm, p.criado_em AS criadoEm, SUM(i.quantidade - i.coletado) AS unidades, GROUP_CONCAT(DISTINCT e.rua) AS ruas
    FROM pedido p JOIN pedido_item i ON i.pedido_id = p.id JOIN endereco e ON e.produto_id = i.produto_id
    WHERE p.status = 'aguardando' GROUP BY p.id`)
  return sugerirOnda(linhas.map((l) => ({ ...l, ruas: l.ruas.split(',') })))
}

/** Tudo ou nada: se um dos pedidos já foi pego por outra pessoa, a onda inteira não nasce. */
export function criarOnda(ctx: Contexto, operadorId: number, pedidos: { id: number; versao: number }[]): number {
  const op = operador(ctx.db, operadorId)
  if (new Set(pedidos.map((p) => p.id)).size !== pedidos.length) throw new ErroDeRegra('Pedido repetido na onda', 400)
  if (!pedidos.length || pedidos.length > CAIXAS) throw new ErroDeRegra(`A onda leva de 1 a ${CAIXAS} pedidos`)
  return ctx.db.tx(() => {
    const { id } = ctx.db.run('INSERT INTO onda (separador_id, criada_em) VALUES (?, ?)', op.id, ctx.agora.toISOString())
    pedidos.forEach((ref, i) => {
      mudar(ctx, carregar(ctx.db, ref.id), 'separar', op, { versao: ref.versao, campos: { onda_id: id, conferente_id: null }, texto: `Entrou na onda ${id}` })
      ctx.db.run('INSERT INTO onda_pedido (onda_id, pedido_id, caixa) VALUES (?, ?, ?)', id, ref.id, i + 1)
    })
    return id
  })
}

export interface Coleta { produtoId: number; texto?: string; quantidade: number; pendente: number; faltou: boolean }
/** `pendente` é o que a tela mostrava: toque duplo ou segunda aba não baixa a mesma parada duas vezes. */
export function coletar(ctx: Contexto, ondaId: number, operadorId: number, c: Coleta) {
  const { db } = ctx
  return db.tx(() => {
    ondaAberta(db, ondaId, operadorId)
    const parada = montarColeta(linhasDaOnda(db, ondaId)).find((p) => p.produtoId === c.produtoId)
    if (!parada) throw new ErroDeRegra('Produto não é desta onda', 404)
    if (parada.pendente !== c.pendente) throw new ErroDeRegra('Parada já atualizada', 409)
    if (c.quantidade > parada.pendente) throw new ErroDeRegra(`Só ${parada.pendente} a coletar`)
    if (c.quantidade === 0 && !c.faltou) throw new ErroDeRegra('Informe a quantidade')
    if (c.quantidade > 0) {
      const { ean } = db.get<{ ean: string }>('SELECT ean FROM produto WHERE id = ?', c.produtoId)!
      const lido = lerBipe(c.texto ?? '')
      if (!lido) throw new ErroDeRegra('Código inválido')
      if (lido.codigo !== ean) throw new ErroDeRegra('Produto errado')
    }
    for (const d of distribuir(c.quantidade, parada.linhas)) {
      const pedidoId = parada.linhas.find((l) => l.itemId === d.itemId)!.pedidoId
      const falta = c.faltou ? d.falta : 0
      db.run('UPDATE pedido_item SET coletado = coletado + ?, falta = falta + ?, falta_aceita = 0 WHERE id = ?', d.coletado, falta, d.itemId)
      if (d.coletado) db.run('INSERT OR IGNORE INTO pedido_separador VALUES (?, ?)', pedidoId, operadorId)
      if (falta) registrar(ctx, pedidoId, operadorId, `Falta de ${falta} un.`)
    }
    // Falta é contagem: se a pessoa não achou, o saldo do sistema é que estava errado.
    if (c.faltou) db.run('UPDATE endereco SET saldo = 0 WHERE produto_id = ?', c.produtoId)
    else db.run('UPDATE endereco SET saldo = MAX(0, saldo - ?) WHERE produto_id = ?', c.quantidade, c.produtoId)
  })
}

const pedidosDaOnda = (db: Db, id: number) =>
  db.all<{ id: number }>(`SELECT id FROM pedido WHERE onda_id = ? AND status = 'em_separacao' ORDER BY id`, id).map((l) => carregar(db, l.id))
const encerrar = ({ db, agora }: Contexto, id: number, resultado: 'concluida' | 'devolvida') =>
  db.run('UPDATE onda SET encerrada_em = ?, resultado = ? WHERE id = ?', agora.toISOString(), resultado, id)

export function concluirOnda(ctx: Contexto, ondaId: number, operadorId: number) {
  const op = operador(ctx.db, operadorId)
  ctx.db.tx(() => {
    ondaAberta(ctx.db, ondaId, operadorId)
    for (const p of pedidosDaOnda(ctx.db, ondaId)) mudar(ctx, p, 'concluir_separacao', op, { campos: { retorno: null }, texto: 'Separação concluída' })
    encerrar(ctx, ondaId, 'concluida')
  })
}

/** Os pedidos voltam à fila com o que já está na caixa; a próxima onda busca só o resto. */
export function devolverOnda(ctx: Contexto, ondaId: number, operadorId: number) {
  const op = operador(ctx.db, operadorId)
  ctx.db.tx(() => {
    if (buscarOnda(ctx.db, ondaId).encerradaEm) throw new ErroDeRegra('Onda já encerrada', 409)
    for (const p of pedidosDaOnda(ctx.db, ondaId)) {
      const parcial = p.itens.some((i) => i.coletado > 0) && p.itens.some((i) => pendente(i) > 0)
      mudar(ctx, p, 'devolver', op, { campos: { onda_id: null, ...(parcial ? { retorno: 'Coleta pela metade' } : {}) }, texto: 'Onda devolvida' })
    }
    encerrar(ctx, ondaId, 'devolvida')
  })
}

export function assumirOnda(ctx: Contexto, ondaId: number, operadorId: number) {
  const op = operador(ctx.db, operadorId)
  if (!op.supervisor) throw new ErroDeRegra('Só supervisor assume onda')
  ctx.db.tx(() => {
    const o = buscarOnda(ctx.db, ondaId)
    if (o.encerradaEm) throw new ErroDeRegra('Onda já encerrada', 409)
    ctx.db.run('UPDATE onda SET separador_id = ? WHERE id = ?', op.id, ondaId)
    for (const p of pedidosDaOnda(ctx.db, ondaId)) registrar(ctx, p.id, op.id, `Assumiu a coleta de ${o.separador}`)
  })
}
