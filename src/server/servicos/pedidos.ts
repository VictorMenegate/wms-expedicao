import { inicioDoDia, minutosAte, proximoCorte, resumirDocas, urgencia } from '../../core/corte.ts'
import { STATUS, type Status } from '../../core/fluxo.ts'
import { canalSimulado, type PedidoExterno } from '../canal.ts'
import type { Db } from '../db.ts'
import { ErroDeRegra } from '../erros.ts'
import { carregar, registrar, type Contexto } from './comum.ts'
import { codigoVolume } from './embarque.ts'

export interface PedidoResumo {
  id: number; numero: number; versao: number; canal: string; cliente: string; cidade: string; uf: string
  transportadoraId: number; transportadora: string; status: Status; criadoEm: string; corteEm: string; expedidoEm: string | null
  retorno: string | null; ondaId: number | null; responsavel: string | null
  linhas: number; unidades: number; feitas: number; faltaAberta: number
}
const SQL = `
  SELECT p.id, p.numero, p.versao, p.canal, p.cliente, p.cidade, p.uf, p.transportadora_id AS transportadoraId, t.nome AS transportadora,
    p.status, p.criado_em AS criadoEm, p.corte_em AS corteEm, p.expedido_em AS expedidoEm, p.retorno, p.onda_id AS ondaId,
    CASE p.status WHEN 'em_separacao' THEN s.nome WHEN 'em_conferencia' THEN c.nome END AS responsavel,
    COUNT(i.id) AS linhas, SUM(i.quantidade) AS unidades,
    CASE p.status WHEN 'em_conferencia' THEN (SELECT COALESCE(SUM(vi.quantidade), 0) FROM volume v JOIN volume_item vi ON vi.volume_id = v.id WHERE v.pedido_id = p.id)
      ELSE SUM(i.coletado + i.falta) END AS feitas,
    MAX(i.falta > 0 AND i.falta_aceita = 0) AS faltaAberta
  FROM pedido p JOIN transportadora t ON t.id = p.transportadora_id JOIN pedido_item i ON i.pedido_id = p.id
    LEFT JOIN onda o ON o.id = p.onda_id LEFT JOIN operador s ON s.id = o.separador_id LEFT JOIN operador c ON c.id = p.conferente_id`

const doDia = (db: Db, agora: Date) =>
  db.all<PedidoResumo>(`${SQL} WHERE p.status <> 'expedido' OR p.expedido_em >= ? GROUP BY p.id ORDER BY p.corte_em, p.criado_em, p.id`, inicioDoDia(agora).toISOString())

function docasDe(db: Db, pedidos: PedidoResumo[], agora: Date) {
  const ts = db.all<{ id: number; nome: string; doca: number }>('SELECT id, nome, doca FROM transportadora ORDER BY doca')
  return resumirDocas(ts.map((t) => t.id), pedidos, agora).map((d, i) => ({ ...d, nome: ts[i]!.nome, doca: ts[i]!.doca }))
}

export function quadro({ db, agora }: Contexto) {
  const pedidos = doDia(db, agora)
  return { agora: agora.toISOString(), pedidos, docas: docasDe(db, pedidos, agora) }
}
export type Quadro = ReturnType<typeof quadro>

export function painelTv({ db, agora }: Contexto) {
  const pedidos = doDia(db, agora)
  const conta = Object.fromEntries(STATUS.map((s) => [s, pedidos.filter((p) => p.status === s).length])) as Record<Status, number>
  const saiu = pedidos.filter((p) => p.expedidoEm)
  const frentes = new Map<string, { nome: string; etapa: 'Coleta' | 'Conferência'; pedidos: number; feitas: number; unidades: number }>()
  for (const p of pedidos) {
    if (!p.responsavel) continue
    const etapa = p.status === 'em_separacao' ? 'Coleta' : 'Conferência'
    const f = frentes.get(p.responsavel + etapa) ?? { nome: p.responsavel, etapa, pedidos: 0, feitas: 0, unidades: 0 }
    f.pedidos++
    f.feitas += p.feitas
    f.unidades += p.unidades
    frentes.set(p.responsavel + etapa, f)
  }
  return {
    agora: agora.toISOString(), docas: docasDe(db, pedidos, agora), conta,
    noPrazo: saiu.filter((p) => p.expedidoEm! <= p.corteEm).length,
    atrasados: pedidos.filter((p) => !p.expedidoEm && urgencia(p.corteEm, agora) === 'atrasado')
      .map((p) => ({ numero: p.numero, minutos: -minutosAte(p.corteEm, agora), status: p.status })),
    faltas: pedidos.filter((p) => p.faltaAberta).length, frentes: [...frentes.values()],
  }
}
export type PainelTv = ReturnType<typeof painelTv>

export const contagens = (db: Db) => db.get<Record<'coleta' | 'conferencia' | 'faltas' | 'embarque', number>>(`
  SELECT (SELECT COUNT(*) FROM onda WHERE encerrada_em IS NULL) AS coleta,
    (SELECT COUNT(*) FROM pedido WHERE status IN ('separado', 'em_conferencia')) AS conferencia,
    (SELECT COUNT(DISTINCT p.id) FROM pedido p JOIN pedido_item i ON i.pedido_id = p.id WHERE p.status = 'separado' AND i.falta > 0 AND i.falta_aceita = 0) AS faltas,
    (SELECT COUNT(*) FROM pedido WHERE status = 'conferido') AS embarque`)!

export function listar(db: Db, f: { busca: string; status?: Status | undefined }) {
  const termo = `%${f.busca.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  return db.all<PedidoResumo>(`${SQL} WHERE (? IS NULL OR p.status = ?) AND (p.cliente LIKE ? ESCAPE '\\' OR CAST(p.numero AS TEXT) LIKE ? ESCAPE '\\')
    GROUP BY p.id ORDER BY p.numero DESC LIMIT 200`, f.status ?? null, f.status ?? null, termo, termo)
}

export function filaConferencia(db: Db) {
  const separadores = db.all<{ pedidoId: number; id: number }>(`SELECT s.pedido_id AS pedidoId, s.operador_id AS id FROM pedido_separador s
    JOIN pedido p ON p.id = s.pedido_id WHERE p.status IN ('separado', 'em_conferencia')`)
  return db.all<PedidoResumo>(`${SQL} WHERE p.status IN ('separado', 'em_conferencia') GROUP BY p.id ORDER BY p.status, p.corte_em, p.id`)
    .map((p) => ({ ...p, separadores: separadores.filter((s) => s.pedidoId === p.id).map((s) => s.id) }))
}
export type NaFila = ReturnType<typeof filaConferencia>[number]

export function faltas(db: Db) {
  return db.all<{ pedidoId: number; numero: number; versao: number; cliente: string; corteEm: string; produtoId: number; produto: string
    falta: number; quantidade: number; rua: string; modulo: number; nivel: number; coletadoPedido: number }>(`
    SELECT p.id AS pedidoId, p.numero, p.versao, p.cliente, p.corte_em AS corteEm, r.id AS produtoId, r.nome AS produto, i.falta, i.quantidade,
      e.rua, e.modulo, e.nivel, (SELECT SUM(coletado) FROM pedido_item WHERE pedido_id = p.id) AS coletadoPedido
    FROM pedido p JOIN pedido_item i ON i.pedido_id = p.id JOIN produto r ON r.id = i.produto_id JOIN endereco e ON e.produto_id = r.id
    WHERE p.status = 'separado' AND i.falta > 0 AND i.falta_aceita = 0 ORDER BY p.corte_em, p.id, i.id`)
}
export type Falta = ReturnType<typeof faltas>[number]

export function verPedido(db: Db, id: number) {
  const base = carregar(db, id)
  const resumo = db.get<PedidoResumo>(`${SQL} WHERE p.id = ? GROUP BY p.id`, id)!
  const doca = db.get<{ doca: number }>('SELECT doca FROM transportadora WHERE id = ?', resumo.transportadoraId)!.doca
  const dentro = db.all<{ volumeId: number; itemId: number; quantidade: number; nome: string; pesoG: number }>(`
    SELECT vi.volume_id AS volumeId, vi.item_id AS itemId, vi.quantidade, r.nome, r.peso_g AS pesoG FROM volume_item vi
      JOIN volume v ON v.id = vi.volume_id JOIN pedido_item i ON i.id = vi.item_id JOIN produto r ON r.id = i.produto_id
    WHERE v.pedido_id = ? ORDER BY vi.item_id`, id)
  const volumes = db.all<{ id: number; numero: number; embalagem: string; pesoG: number | null; romaneioId: number | null }>(
    'SELECT id, numero, embalagem, peso_g AS pesoG, romaneio_id AS romaneioId FROM volume WHERE pedido_id = ? ORDER BY numero', id)
  return {
    ...resumo, doca, conferenteId: base.conferenteId, conferente: base.conferente, separadores: base.separadores, itens: base.itens,
    volumes: volumes.map((v) => ({ ...v, codigo: codigoVolume(v.id), itens: dentro.filter((d) => d.volumeId === v.id) })),
    eventos: db.all<{ id: number; texto: string; em: string; operador: string | null }>(
      'SELECT e.id, e.texto, e.em, o.nome AS operador FROM evento e LEFT JOIN operador o ON o.id = e.operador_id WHERE e.pedido_id = ? ORDER BY e.em, e.id', id),
    recusas: db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM bipe WHERE pedido_id = ? AND tipo <> 'ok'`, id)!.n,
  }
}
export type PedidoVisto = ReturnType<typeof verPedido>

export function inserirPedido(ctx: Contexto, e: PedidoExterno, corteEm: Date): number {
  const { db } = ctx
  const { id } = db.run(`INSERT INTO pedido (numero, canal, cliente, cidade, uf, transportadora_id, criado_em, corte_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    e.numero, e.canal, e.cliente, e.cidade, e.uf, e.transportadoraId, ctx.agora.toISOString(), corteEm.toISOString())
  for (const i of e.itens) {
    const p = db.get<{ id: number }>('SELECT id FROM produto WHERE sku = ?', i.sku)
    if (!p) throw new ErroDeRegra(`SKU ${i.sku} não cadastrado`)
    db.run('INSERT INTO pedido_item (pedido_id, produto_id, quantidade) VALUES (?, ?, ?)', id, p.id, i.quantidade)
  }
  registrar(ctx, id, null, `Recebido de ${e.canal}`)
  return id
}

export function receberPedidos(ctx: Contexto, quantos: number): number[] {
  const { db } = ctx
  return db.tx(() => {
    const cortes = new Map(db.all<{ id: number; corte: string }>('SELECT id, corte FROM transportadora ORDER BY id').map((t) => [t.id, t.corte]))
    const canal = canalSimulado(db.all<{ sku: string }>('SELECT sku FROM produto ORDER BY id').map((p) => p.sku), [...cortes.keys()])
    const { n } = db.get<{ n: number }>('SELECT COALESCE(MAX(numero), 20400) + 1 AS n FROM pedido')!
    return canal.buscar(n, quantos).map((e) => inserirPedido(ctx, e, proximoCorte(ctx.agora, cortes.get(e.transportadoraId)!)))
  })
}
