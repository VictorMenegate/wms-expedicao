import { avaliarCarga, lerPlaca, pedidosPartidos, type ResultadoCarga } from '../../core/romaneio.ts'
import type { Status } from '../../core/fluxo.ts'
import type { Db } from '../db.ts'
import { ErroDeRegra } from '../erros.ts'
import { carregar, mudar, operador, type Contexto } from './comum.ts'

/** O código sai do id do volume, que nunca se repete: etiqueta de conferência refeita deixa de valer. */
export const codigoVolume = (id: number) => `VL${String(id).padStart(8, '0')}`
const idDoCodigo = (texto: string) => {
  const m = /^VL(\d{8})$/.exec(texto.trim().toUpperCase())
  return m ? Number(m[1]) : null
}

export interface RomaneioResumo {
  id: number; transportadoraId: number; transportadora: string; doca: number; abertoEm: string; fechadoEm: string | null
  motorista: string | null; placa: string | null; volumes: number; pedidos: number; pesoG: number; fechadoPor: string | null
}
const SQL = `SELECT r.id, r.transportadora_id AS transportadoraId, t.nome AS transportadora, t.doca, r.aberto_em AS abertoEm,
    r.fechado_em AS fechadoEm, r.motorista, r.placa, f.nome AS fechadoPor, COUNT(v.id) AS volumes,
    COUNT(DISTINCT v.pedido_id) AS pedidos, COALESCE(SUM(v.peso_g), 0) AS pesoG
  FROM romaneio r JOIN transportadora t ON t.id = r.transportadora_id LEFT JOIN operador f ON f.id = r.fechado_por
    LEFT JOIN volume v ON v.romaneio_id = r.id`

export const listarRomaneios = (db: Db) => ({
  romaneios: db.all<RomaneioResumo>(`${SQL} GROUP BY r.id ORDER BY r.fechado_em IS NOT NULL, r.id DESC LIMIT 60`),
  prontos: db.all<{ transportadoraId: number; transportadora: string; doca: number; volumes: number; corteEm: string | null; aberto: number | null }>(`
    SELECT t.id AS transportadoraId, t.nome AS transportadora, t.doca, COUNT(v.id) AS volumes, MIN(p.corte_em) AS corteEm,
      (SELECT id FROM romaneio WHERE transportadora_id = t.id AND fechado_em IS NULL) AS aberto
    FROM transportadora t LEFT JOIN pedido p ON p.transportadora_id = t.id AND p.status = 'conferido'
      LEFT JOIN volume v ON v.pedido_id = p.id AND v.romaneio_id IS NULL
    GROUP BY t.id ORDER BY t.doca`),
})
export type Romaneios = ReturnType<typeof listarRomaneios>

function buscar(db: Db, id: number): RomaneioResumo {
  const r = db.get<RomaneioResumo>(`${SQL} WHERE r.id = ? GROUP BY r.id`, id)
  if (!r) throw new ErroDeRegra('Romaneio não encontrado', 404)
  return r
}
function aberto(db: Db, id: number) {
  const r = buscar(db, id)
  if (r.fechadoEm) throw new ErroDeRegra('Romaneio já fechado', 409)
  return r
}

interface VolumeRomaneio {
  id: number; numero: number; total: number; pesoG: number; embalagem: string; romaneioId: number | null
  pedidoId: number; pedido: number; cliente: string; cidade: string; uf: string; corteEm: string
}
function volumesDe(db: Db, r: RomaneioResumo) {
  const linhas = db.all<VolumeRomaneio>(`
    SELECT v.id, v.numero, (SELECT COUNT(*) FROM volume WHERE pedido_id = p.id) AS total, v.peso_g AS pesoG, v.embalagem,
      v.romaneio_id AS romaneioId, p.id AS pedidoId, p.numero AS pedido, p.cliente, p.cidade, p.uf, p.corte_em AS corteEm
    FROM volume v JOIN pedido p ON p.id = v.pedido_id
    WHERE v.romaneio_id = ? OR (? IS NULL AND v.romaneio_id IS NULL AND p.status = 'conferido' AND p.transportadora_id = ?)
    ORDER BY p.corte_em, p.numero, v.numero`, r.id, r.fechadoEm, r.transportadoraId)
  return linhas.map((v) => ({ ...v, codigo: codigoVolume(v.id), carregado: v.romaneioId === r.id }))
}

export function verRomaneio(db: Db, id: number) {
  const r = buscar(db, id)
  const lista = volumesDe(db, r)
  return { ...r, lista, partidos: r.fechadoEm ? [] : pedidosPartidos(lista) }
}
export type RomaneioVisto = ReturnType<typeof verRomaneio>

export function abrirRomaneio(ctx: Contexto, transportadoraId: number): number {
  const { db } = ctx
  return db.tx(() => {
    if (!db.get('SELECT 1 FROM transportadora WHERE id = ?', transportadoraId)) throw new ErroDeRegra('Transportadora não encontrada', 404)
    if (db.get('SELECT 1 FROM romaneio WHERE transportadora_id = ? AND fechado_em IS NULL', transportadoraId)) throw new ErroDeRegra('Já há romaneio aberto para esta transportadora', 409)
    return db.run('INSERT INTO romaneio (transportadora_id, aberto_em) VALUES (?, ?)', transportadoraId, ctx.agora.toISOString()).id
  })
}

export function embarcarVolume(ctx: Contexto, romaneioId: number, texto: string): ResultadoCarga & { volumeId: number | null } {
  const { db } = ctx
  return db.tx(() => {
    const r = aberto(db, romaneioId)
    const id = idDoCodigo(texto)
    const v = id === null ? undefined : db.get<{ transportadoraId: number; transportadora: string; statusPedido: Status; romaneioId: number | null }>(`
      SELECT p.transportadora_id AS transportadoraId, t.nome AS transportadora, p.status AS statusPedido, v.romaneio_id AS romaneioId
      FROM volume v JOIN pedido p ON p.id = v.pedido_id JOIN transportadora t ON t.id = p.transportadora_id WHERE v.id = ?`, id)
    const res = avaliarCarga(r, v)
    if (res.tipo === 'ok') db.run('UPDATE volume SET romaneio_id = ? WHERE id = ? AND romaneio_id IS NULL', romaneioId, id)
    return { ...res, volumeId: v ? id : null }
  })
}

export function retirarVolume(ctx: Contexto, romaneioId: number, volumeId: number) {
  ctx.db.tx(() => {
    aberto(ctx.db, romaneioId)
    if (ctx.db.run('UPDATE volume SET romaneio_id = NULL WHERE id = ? AND romaneio_id = ?', volumeId, romaneioId).mudou !== 1) throw new ErroDeRegra('Volume não está neste romaneio', 404)
  })
}

export function fecharRomaneio(ctx: Contexto, romaneioId: number, f: { operadorId: number; motorista: string; placa: string }) {
  const { db, agora } = ctx
  const op = operador(db, f.operadorId)
  const placa = lerPlaca(f.placa)
  if (!placa) throw new ErroDeRegra('Placa inválida')
  db.tx(() => {
    const r = aberto(db, romaneioId)
    const volumes = volumesDe(db, r)
    const dentro = volumes.filter((v) => v.carregado)
    if (!dentro.length) throw new ErroDeRegra('Romaneio vazio')
    const [partido] = pedidosPartidos(volumes)
    if (partido) throw new ErroDeRegra(`Pedido ${partido.pedido}: ${partido.carregados} de ${partido.total} volumes no caminhão`)
    for (const pedidoId of new Set(dentro.map((v) => v.pedidoId))) {
      mudar(ctx, carregar(db, pedidoId), 'expedir', op, { campos: { expedido_em: agora.toISOString() }, texto: `Expedido no romaneio ${romaneioId}` })
    }
    db.run('UPDATE romaneio SET fechado_em = ?, fechado_por = ?, motorista = ?, placa = ? WHERE id = ?', agora.toISOString(), op.id, f.motorista, placa, romaneioId)
  })
}
