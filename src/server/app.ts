import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { NOMES_EMBALAGEM } from '../core/conferencia.ts'
import { STATUS } from '../core/fluxo.ts'
import { CAIXAS } from '../core/onda.ts'
import type { Db } from './db.ts'
import { tratarErros } from './erros.ts'
import type { Contexto } from './servicos/comum.ts'
import * as conferencia from './servicos/conferencia.ts'
import * as embarque from './servicos/embarque.ts'
import * as galpao from './servicos/galpao.ts'
import * as pedidos from './servicos/pedidos.ts'
import * as separacao from './servicos/separacao.ts'

const id = z.number().int().positive()
const comOperador = z.object({ operadorId: id })
const comVersao = comOperador.extend({ versao: z.number().int().positive() })
const saldo = z.number().int().min(0).max(99_999)
const texto = z.string().trim().min(1).max(60)

export function createApp(db: Db, relogio: () => Date = () => new Date()) {
  const app = new Hono()
  tratarErros(app)
  const ctx = (): Contexto => ({ db, agora: relogio() })
  const param = (c: Context) => z.coerce.number().int().positive().parse(c.req.param('id'))
  const corpo = async <T>(c: Context, esquema: z.ZodType<T>) => esquema.parse(await c.req.json())

  app.get('/api/operadores', (c) => c.json(db.all<{ id: number; nome: string; supervisor: number }>('SELECT * FROM operador ORDER BY id').map((o) => ({ ...o, supervisor: o.supervisor === 1 }))))
  app.get('/api/contagens', (c) => c.json(pedidos.contagens(db)))
  app.get('/api/quadro', (c) => c.json(pedidos.quadro(ctx())))
  app.get('/api/tv', (c) => c.json(pedidos.painelTv(ctx())))

  app.get('/api/pedidos', (c) => {
    const f = z.object({ busca: z.string().trim().max(60).default(''), status: z.enum(STATUS).optional() }).parse(c.req.query())
    return c.json(pedidos.listar(db, { busca: f.busca, status: f.status }))
  })
  app.post('/api/pedidos/receber', async (c) => {
    const { quantidade } = await corpo(c, z.object({ quantidade: z.number().int().min(1).max(20) }))
    return c.json({ ids: pedidos.receberPedidos(ctx(), quantidade) }, 201)
  })
  app.get('/api/pedidos/:id', (c) => c.json(pedidos.verPedido(db, param(c))))

  app.get('/api/ondas', (c) => c.json(separacao.listarOndas(db)))
  app.get('/api/ondas/sugestao', (c) => c.json({ ids: separacao.sugestao(db) }))
  app.post('/api/ondas', async (c) => {
    const e = await corpo(c, comOperador.extend({ pedidos: z.array(z.object({ id, versao: id })).min(1).max(CAIXAS) }))
    return c.json({ id: separacao.criarOnda(ctx(), e.operadorId, e.pedidos) }, 201)
  })
  app.get('/api/ondas/:id', (c) => c.json(separacao.verOnda(db, param(c))))
  app.post('/api/ondas/:id/coletas', async (c) => {
    const { operadorId, texto: t, ...e } = await corpo(c, comOperador.extend({
      produtoId: id, texto: z.string().max(60).optional(), quantidade: saldo, pendente: id, faltou: z.boolean().default(false),
    }))
    separacao.coletar(ctx(), param(c), operadorId, { ...e, ...(t === undefined ? {} : { texto: t }) })
    return c.json(separacao.verOnda(db, param(c)))
  })
  for (const [rota, acao] of [['concluir', separacao.concluirOnda], ['devolver', separacao.devolverOnda], ['assumir', separacao.assumirOnda]] as const) {
    app.post(`/api/ondas/:id/${rota}`, async (c) => {
      const { operadorId } = await corpo(c, comOperador)
      acao(ctx(), param(c), operadorId)
      return c.json({ ok: true })
    })
  }

  app.get('/api/conferencia', (c) => c.json(pedidos.filaConferencia(db)))
  for (const [rota, acao] of [
    ['conferir', conferencia.iniciarConferencia], ['largar', conferencia.largarConferencia],
    ['reabrir', conferencia.reabrirConferencia], ['assumir', conferencia.assumirConferencia],
  ] as const) {
    app.post(`/api/pedidos/:id/${rota}`, async (c) => {
      acao(ctx(), { pedidoId: param(c), ...(await corpo(c, comVersao)) })
      return c.json({ ok: true })
    })
  }
  app.post('/api/pedidos/:id/bipes', async (c) => {
    const e = await corpo(c, comOperador.extend({ volumeId: id, texto: z.string().max(60), chave: z.string().min(8).max(64) }))
    return c.json(conferencia.registrarBipe(ctx(), param(c), e))
  })
  app.post('/api/pedidos/:id/tirar', async (c) => {
    conferencia.tirarDoVolume(ctx(), param(c), await corpo(c, comOperador.extend({ volumeId: id, itemId: id })))
    return c.json({ ok: true })
  })
  app.post('/api/pedidos/:id/volumes', async (c) => {
    const { operadorId } = await corpo(c, comOperador)
    return c.json({ id: conferencia.abrirVolume(ctx(), param(c), operadorId) }, 201)
  })
  app.post('/api/pedidos/:id/concluir', async (c) => {
    const { volumes, ...r } = await corpo(c, comVersao.extend({
      volumes: z.array(z.object({ id, pesoG: z.number().int().min(1).max(200_000), embalagem: z.enum(NOMES_EMBALAGEM) })).max(99),
    }))
    conferencia.concluirConferencia(ctx(), { pedidoId: param(c), ...r }, volumes)
    return c.json({ ok: true })
  })
  app.post('/api/pedidos/:id/recusar', async (c) => {
    const { motivo, ...r } = await corpo(c, comVersao.extend({ motivo: texto }))
    conferencia.recusarConferencia(ctx(), { pedidoId: param(c), ...r }, motivo)
    return c.json({ ok: true })
  })

  app.get('/api/faltas', (c) => c.json(pedidos.faltas(db)))
  app.post('/api/pedidos/:id/falta', async (c) => {
    const e = await corpo(c, z.discriminatedUnion('decisao', [
      comVersao.extend({ decisao: z.literal('parcial') }),
      comVersao.extend({ decisao: z.literal('repor'), saldos: z.array(z.object({ produtoId: id, saldo })) }),
    ]))
    conferencia.decidirFalta(ctx(), { pedidoId: param(c), operadorId: e.operadorId, versao: e.versao }, e)
    return c.json({ ok: true })
  })

  app.get('/api/romaneios', (c) => c.json(embarque.listarRomaneios(db)))
  app.post('/api/romaneios', async (c) => {
    const { transportadoraId } = await corpo(c, z.object({ transportadoraId: id }))
    return c.json({ id: embarque.abrirRomaneio(ctx(), transportadoraId) }, 201)
  })
  app.get('/api/romaneios/:id', (c) => c.json(embarque.verRomaneio(db, param(c))))
  app.post('/api/romaneios/:id/volumes', async (c) => {
    const e = await corpo(c, z.object({ texto: z.string().max(60) }))
    return c.json(embarque.embarcarVolume(ctx(), param(c), e.texto))
  })
  app.post('/api/romaneios/:id/retirar', async (c) => {
    const { volumeId } = await corpo(c, z.object({ volumeId: id }))
    embarque.retirarVolume(ctx(), param(c), volumeId)
    return c.json({ ok: true })
  })
  app.post('/api/romaneios/:id/fechar', async (c) => {
    embarque.fecharRomaneio(ctx(), param(c), await corpo(c, comOperador.extend({ motorista: texto, placa: texto })))
    return c.json({ ok: true })
  })

  app.get('/api/galpao', (c) => c.json(galpao.verGalpao(db)))
  app.post('/api/enderecos/:id/contagem', async (c) => {
    galpao.contar(db, param(c), (await corpo(c, z.object({ saldo }))).saldo)
    return c.json({ ok: true })
  })
  app.post('/api/enderecos/:id/mover', async (c) => {
    galpao.moverProduto(db, param(c), (await corpo(c, z.object({ destinoId: id }))).destinoId)
    return c.json({ ok: true })
  })
  return app
}
