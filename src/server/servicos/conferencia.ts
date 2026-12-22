import { bipar, type Embalagem, type ResultadoBipe, type TipoBipe } from '../../core/conferencia.ts'
import { faltaAberta, nadaColetado, podeConferir } from '../../core/fluxo.ts'
import { ErroDeRegra } from '../erros.ts'
import { carregar, mudar, operador, registrar, type Contexto, type PedidoCarregado } from './comum.ts'

export interface Ref { pedidoId: number; operadorId: number; versao: number }

export function iniciarConferencia(ctx: Contexto, r: Ref) {
  ctx.db.tx(() => {
    mudar(ctx, carregar(ctx.db, r.pedidoId), 'conferir', operador(ctx.db, r.operadorId), { versao: r.versao, campos: { conferente_id: r.operadorId }, texto: 'Conferência iniciada' })
    ctx.db.run('INSERT INTO volume (pedido_id, numero) VALUES (?, 1)', r.pedidoId)
  })
}

function minhaConferencia(ctx: Contexto, pedidoId: number, operadorId: number): PedidoCarregado {
  const p = carregar(ctx.db, pedidoId)
  if (p.status !== 'em_conferencia') throw new ErroDeRegra('Pedido não está em conferência', 409)
  if (p.conferenteId !== operadorId) throw new ErroDeRegra(`Já está com ${p.conferente}`, 409)
  return p
}
function volumeDo(ctx: Contexto, pedidoId: number, volumeId: number) {
  const v = ctx.db.get<{ id: number; numero: number }>('SELECT id, numero FROM volume WHERE id = ? AND pedido_id = ?', volumeId, pedidoId)
  if (!v) throw new ErroDeRegra('Volume não encontrado', 404)
  return v
}

export interface Bipe { operadorId: number; volumeId: number; texto: string; chave: string }
/** A `chave` nasce no aparelho. Reenvio por queda de rede devolve o resultado gravado, sem contar de novo. */
export function registrarBipe(ctx: Contexto, pedidoId: number, b: Bipe): ResultadoBipe & { repetido: boolean } {
  const { db } = ctx
  return db.tx(() => {
    const antes = db.get<{ tipo: TipoBipe; mensagem: string; pedido_id: number; operador_id: number; texto: string }>('SELECT * FROM bipe WHERE chave = ?', b.chave)
    if (antes) {
      if (antes.pedido_id !== pedidoId || antes.operador_id !== b.operadorId || antes.texto !== b.texto) throw new ErroDeRegra('Chave de bipe já usada', 409)
      return { tipo: antes.tipo, mensagem: antes.mensagem, quantidade: 0, repetido: true }
    }
    const p = minhaConferencia(ctx, pedidoId, b.operadorId)
    volumeDo(ctx, pedidoId, b.volumeId)
    const r = bipar(p.itens.map((i) => ({ id: i.id, ean: i.ean, nome: i.nome, esperado: i.coletado, conferido: i.conferido })), b.texto)
    if (r.tipo === 'ok') {
      db.run(`INSERT INTO volume_item (volume_id, item_id, quantidade) VALUES (?, ?, ?)
        ON CONFLICT (volume_id, item_id) DO UPDATE SET quantidade = quantidade + excluded.quantidade`, b.volumeId, r.itemId!, r.quantidade)
    }
    db.run('INSERT INTO bipe (chave, pedido_id, operador_id, texto, tipo, mensagem, em) VALUES (?, ?, ?, ?, ?, ?, ?)',
      b.chave, pedidoId, b.operadorId, b.texto, r.tipo, r.mensagem, ctx.agora.toISOString())
    return { ...r, repetido: false }
  })
}

export function tirarDoVolume(ctx: Contexto, pedidoId: number, v: { operadorId: number; volumeId: number; itemId: number }) {
  ctx.db.tx(() => {
    minhaConferencia(ctx, pedidoId, v.operadorId)
    volumeDo(ctx, pedidoId, v.volumeId)
    const atual = ctx.db.get<{ quantidade: number }>('SELECT quantidade FROM volume_item WHERE volume_id = ? AND item_id = ?', v.volumeId, v.itemId)
    if (!atual) throw new ErroDeRegra('Item não está no volume', 404)
    if (atual.quantidade > 1) ctx.db.run('UPDATE volume_item SET quantidade = quantidade - 1 WHERE volume_id = ? AND item_id = ?', v.volumeId, v.itemId)
    else ctx.db.run('DELETE FROM volume_item WHERE volume_id = ? AND item_id = ?', v.volumeId, v.itemId)
  })
}

export function abrirVolume(ctx: Contexto, pedidoId: number, operadorId: number): number {
  return ctx.db.tx(() => {
    minhaConferencia(ctx, pedidoId, operadorId)
    const vazio = ctx.db.get('SELECT 1 FROM volume v WHERE pedido_id = ? AND NOT EXISTS (SELECT 1 FROM volume_item WHERE volume_id = v.id)', pedidoId)
    if (vazio) throw new ErroDeRegra('Já há um volume vazio')
    return ctx.db.run('INSERT INTO volume (pedido_id, numero) SELECT ?, MAX(numero) + 1 FROM volume WHERE pedido_id = ?', pedidoId, pedidoId).id
  })
}

export function concluirConferencia(ctx: Contexto, r: Ref, volumes: { id: number; pesoG: number; embalagem: Embalagem }[]) {
  const { db } = ctx
  db.tx(() => {
    const p = carregar(db, r.pedidoId)
    mudar(ctx, p, 'concluir_conferencia', operador(db, r.operadorId), { versao: r.versao, texto: 'Conferência concluída' })
    db.run('DELETE FROM volume WHERE pedido_id = ? AND NOT EXISTS (SELECT 1 FROM volume_item WHERE volume_id = volume.id)', p.id)
    const cheios = db.all<{ id: number }>('SELECT id FROM volume WHERE pedido_id = ? ORDER BY numero', p.id)
    cheios.forEach((v, i) => {
      const dados = volumes.find((x) => x.id === v.id)
      if (!dados) throw new ErroDeRegra('Informe o peso de todos os volumes')
      db.run('UPDATE volume SET numero = ?, peso_g = ?, embalagem = ? WHERE id = ?', i + 1, dados.pesoG, dados.embalagem, v.id)
    })
  })
}

const descartarVolumes = ({ db }: Contexto, pedidoId: number) => db.run('DELETE FROM volume WHERE pedido_id = ?', pedidoId)

export function largarConferencia(ctx: Contexto, r: Ref) {
  ctx.db.tx(() => {
    mudar(ctx, carregar(ctx.db, r.pedidoId), 'largar', operador(ctx.db, r.operadorId), { versao: r.versao, campos: { conferente_id: null }, texto: 'Conferência largada' })
    descartarVolumes(ctx, r.pedidoId)
  })
}

/** Volta à separação valendo só o que foi bipado: o que a caixa não tinha será coletado de novo. */
export function recusarConferencia(ctx: Contexto, r: Ref, motivo: string) {
  ctx.db.tx(() => {
    const p = carregar(ctx.db, r.pedidoId)
    mudar(ctx, p, 'recusar', operador(ctx.db, r.operadorId), { versao: r.versao, campos: { conferente_id: null, onda_id: null, retorno: motivo }, texto: `Recusado: ${motivo}` })
    for (const i of p.itens) ctx.db.run('UPDATE pedido_item SET coletado = ?, falta = 0, falta_aceita = 0 WHERE id = ?', i.conferido, i.id)
    descartarVolumes(ctx, p.id)
  })
}

export function reabrirConferencia(ctx: Contexto, r: Ref) {
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM volume WHERE pedido_id = ? AND romaneio_id IS NOT NULL', r.pedidoId)) throw new ErroDeRegra('Tire os volumes do romaneio antes', 409)
    mudar(ctx, carregar(ctx.db, r.pedidoId), 'reabrir', operador(ctx.db, r.operadorId), { versao: r.versao, campos: { conferente_id: null }, texto: 'Conferência reaberta' })
    descartarVolumes(ctx, r.pedidoId)
  })
}

/** Supervisor assume conferência parada, mas não a do pedido que ele mesmo separou. */
export function assumirConferencia(ctx: Contexto, r: Ref) {
  const op = operador(ctx.db, r.operadorId)
  if (!op.supervisor) throw new ErroDeRegra('Só supervisor assume conferência')
  ctx.db.tx(() => {
    const p = carregar(ctx.db, r.pedidoId)
    if (p.status !== 'em_conferencia') throw new ErroDeRegra('Pedido não está em conferência', 409)
    const impede = podeConferir(p, op)
    if (impede && !impede.ok) throw new ErroDeRegra(impede.motivo)
    const { mudou } = ctx.db.run('UPDATE pedido SET conferente_id = ?, versao = versao + 1 WHERE id = ? AND versao = ?', op.id, p.id, r.versao)
    if (mudou !== 1) throw new ErroDeRegra('Pedido mudou enquanto a tela estava aberta', 409)
    registrar(ctx, p.id, op.id, `Assumiu a conferência de ${p.conferente}`)
  })
}

export type Decisao = { decisao: 'parcial' } | { decisao: 'repor'; saldos: { produtoId: number; saldo: number }[] }
export function decidirFalta(ctx: Contexto, r: Ref, d: Decisao) {
  const { db } = ctx
  const op = operador(db, r.operadorId)
  if (!op.supervisor) throw new ErroDeRegra('Só supervisor decide falta')
  db.tx(() => {
    const p = carregar(db, r.pedidoId)
    if (d.decisao === 'repor') {
      const faltando = p.itens.filter((i) => i.falta > 0 && !i.faltaAceita)
      mudar(ctx, p, 'repor', op, { versao: r.versao, campos: { onda_id: null, retorno: 'Item reposto' }, texto: 'Estoque reposto, voltou à fila' })
      for (const i of faltando) {
        const novo = d.saldos.find((s) => s.produtoId === i.produtoId)?.saldo ?? 0
        if (novo < i.falta) throw new ErroDeRegra(`${i.nome}: reponha ao menos ${i.falta}`)
        db.run('UPDATE endereco SET saldo = ? WHERE produto_id = ?', novo, i.produtoId)
        db.run('UPDATE pedido_item SET falta = 0 WHERE id = ?', i.id)
      }
      return
    }
    if (p.status !== 'separado' || !faltaAberta(p.itens)) throw new ErroDeRegra('Pedido sem falta em aberto', 409)
    if (nadaColetado(p.itens)) throw new ErroDeRegra('Nada foi coletado: não há o que enviar')
    const { mudou } = db.run('UPDATE pedido SET versao = versao + 1 WHERE id = ? AND versao = ?', p.id, r.versao)
    if (mudou !== 1) throw new ErroDeRegra('Pedido mudou enquanto a tela estava aberta', 409)
    db.run('UPDATE pedido_item SET falta_aceita = 1 WHERE pedido_id = ? AND falta > 0', p.id)
    registrar(ctx, p.id, op.id, 'Envio parcial liberado')
  })
}
