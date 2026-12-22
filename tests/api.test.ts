import { beforeEach, describe, expect, test } from 'vitest'
import type { Falta, PainelTv, PedidoVisto, Quadro } from '../src/server/servicos/pedidos.ts'
import type { RomaneioVisto } from '../src/server/servicos/embarque.ts'
import type { OndaVista } from '../src/server/servicos/separacao.ts'
import { createApp } from '../src/server/app.ts'
import type { Db } from '../src/server/db.ts'
import { abrirNode } from '../src/server/db-node.ts'
import { criarTabelas, semear } from '../src/server/schema.ts'

const AGORA = new Date('2026-05-04T17:00:00.000Z')
const [BIA, CAIO, , , FABIO, GILDA] = [1, 2, 3, 4, 5, 6]
let db: Db
let app: ReturnType<typeof createApp>
let agora: Date
beforeEach(() => {
  db = abrirNode()
  criarTabelas(db)
  semear(db, AGORA)
  agora = AGORA
  app = createApp(db, () => agora)
})

async function req<T = { erro: string }>(rota: string, corpo?: unknown) {
  const r = await app.request(rota, corpo === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  return { status: r.status, corpo: (await r.json()) as T }
}
const ver = async (id: number) => (await req<PedidoVisto>(`/api/pedidos/${id}`)).corpo
const quadro = async () => (await req<Quadro>('/api/quadro')).corpo
const aguardando = async () => (await quadro()).pedidos.filter((p) => p.status === 'aguardando')
const refs = (ps: { id: number; versao: number }[]) => ps.map(({ id, versao }) => ({ id, versao }))
const novaOnda = async (n: number, operadorId = CAIO) => {
  const ps = (await aguardando()).slice(0, n)
  return { ps, id: (await req<{ id: number }>('/api/ondas', { operadorId, pedidos: refs(ps) })).corpo.id }
}
const onda = async (id: number) => (await req<OndaVista>(`/api/ondas/${id}`)).corpo
async function colherTudo(id: number, operadorId = CAIO, semEstoque?: number) {
  for (const p of (await onda(id)).paradas) {
    if (!p.pendente) continue
    const quantidade = p.produtoId === semEstoque ? 0 : p.pendente
    const r = await req(`/api/ondas/${id}/coletas`, { operadorId, produtoId: p.produtoId, texto: p.ean, quantidade, pendente: p.pendente, faltou: quantidade === 0 })
    expect(r.status).toBe(200)
  }
}
async function separado(semEstoquePrimeiro = false) {
  const { id, ps } = await novaOnda(1)
  await colherTudo(id, CAIO, semEstoquePrimeiro ? (await onda(id)).paradas[0]!.produtoId : undefined)
  expect((await req(`/api/ondas/${id}/concluir`, { operadorId: CAIO })).status).toBe(200)
  return ver(ps[0]!.id)
}
let seq = 0
const bipe = (p: PedidoVisto, texto: string, m: object = {}) =>
  req<{ tipo: string; repetido: boolean; mensagem: string; erro?: string }>(`/api/pedidos/${p.id}/bipes`, { operadorId: BIA, volumeId: p.volumes[0]!.id, texto, chave: `teste-api-${++seq}`, ...m })
async function emConferencia() {
  const p = await separado()
  expect((await req(`/api/pedidos/${p.id}/conferir`, { operadorId: BIA, versao: p.versao })).status).toBe(200)
  return ver(p.id)
}
async function conferido() {
  const p = await emConferencia()
  for (const i of p.itens) await bipe(p, `${i.coletado}*${i.ean}`)
  const r = await req(`/api/pedidos/${p.id}/concluir`, { operadorId: BIA, versao: p.versao, volumes: [{ id: p.volumes[0]!.id, pesoG: 500, embalagem: 'Caixa P' }] })
  expect(r.status).toBe(200)
  return ver(p.id)
}

describe('semente', () => {
  test('mostra todas as etapas e é a mesma a cada vez', async () => {
    const a = await quadro()
    expect(new Set(a.pedidos.map((p) => p.status)).size).toBe(6)
    const outro = abrirNode()
    criarTabelas(outro)
    semear(outro, AGORA)
    expect(await (await createApp(outro, () => AGORA).request('/api/quadro')).json()).toEqual(a)
  })
  test('não duplica ao reabrir', () => {
    const n = db.get('SELECT COUNT(*) AS n FROM pedido')
    semear(db, AGORA)
    expect(db.get('SELECT COUNT(*) AS n FROM pedido')).toEqual(n)
  })
  test('cabe em qualquer hora do dia', () => {
    for (let h = 0; h < 24; h += 3) {
      const outro = abrirNode()
      criarTabelas(outro)
      expect(() => semear(outro, new Date(AGORA.getTime() + h * 3_600_000))).not.toThrow()
    }
  })
})

test('do pedido recebido ao caminhão', async () => {
  const p = await conferido()
  expect(p.status).toBe('conferido')
  const { corpo: lista } = await req<{ prontos: { transportadoraId: number; aberto: number | null }[] }>('/api/romaneios')
  const id = lista.prontos.find((t) => t.transportadoraId === p.transportadoraId)!.aberto
    ?? (await req<{ id: number }>('/api/romaneios', { transportadoraId: p.transportadoraId })).corpo.id
  expect((await req<{ tipo: string }>(`/api/romaneios/${id}/volumes`, { texto: p.volumes[0]!.codigo.toLowerCase() })).corpo.tipo).toBe('ok')
  expect((await req<{ tipo: string }>(`/api/romaneios/${id}/volumes`, { texto: p.volumes[0]!.codigo })).corpo.tipo).toBe('repetido')
  expect((await req(`/api/romaneios/${id}/fechar`, { operadorId: BIA, motorista: 'Olavo Teste', placa: 'xx' })).status).toBe(422)
  expect((await req(`/api/romaneios/${id}/fechar`, { operadorId: BIA, motorista: 'Olavo Teste', placa: 'abc-1d23' })).status).toBe(200)
  const fim = await ver(p.id)
  expect(fim).toMatchObject({ status: 'expedido', expedidoEm: AGORA.toISOString() })
  expect(fim.eventos.map((e) => e.texto)).toContain(`Expedido no romaneio ${id}`)
  expect((await req(`/api/romaneios/${id}/fechar`, { operadorId: BIA, motorista: 'Olavo Teste', placa: 'ABC1D23' })).status).toBe(409)
  expect((await req(`/api/romaneios/${id}/retirar`, { volumeId: p.volumes[0]!.id })).status).toBe(409)
})

describe('dois operadores no mesmo pedido', () => {
  test('a segunda onda não nasce, nem com os pedidos que estavam livres', async () => {
    const [a, b, c] = await aguardando()
    expect((await req('/api/ondas', { operadorId: CAIO, pedidos: refs([a!, b!]) })).status).toBe(201)
    const r = await req('/api/ondas', { operadorId: BIA, pedidos: refs([c!, b!]) })
    expect(r).toEqual({ status: 409, corpo: { erro: `Pedido ${b!.numero}: Já está com Caio Prates` } })
    expect(await ver(c!.id)).toMatchObject({ status: 'aguardando', versao: c!.versao, ondaId: null })
  })
  test('disputa simultânea tem um vencedor só', async () => {
    const [a] = await aguardando()
    const rs = await Promise.all([CAIO, BIA, FABIO].map((operadorId) => req('/api/ondas', { operadorId, pedidos: refs([a!]) })))
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409])
  })
  test('pedido que saiu e voltou à fila não aceita a versão antiga', async () => {
    const { id, ps } = await novaOnda(1)
    await req(`/api/ondas/${id}/devolver`, { operadorId: CAIO })
    const r = await req('/api/ondas', { operadorId: BIA, pedidos: refs(ps) })
    expect(r.status).toBe(409)
    expect(r.corpo.erro).toContain('mudou enquanto a tela estava aberta')
  })
  test('conferência: o segundo leva 409 e não consegue bipar', async () => {
    const p = await separado()
    const rs = await Promise.all([BIA, FABIO].map((operadorId) => req(`/api/pedidos/${p.id}/conferir`, { operadorId, versao: p.versao })))
    expect(rs.map((r) => r.status)).toEqual([200, 409])
    const v = await ver(p.id)
    expect((await bipe(v, v.itens[0]!.ean, { operadorId: FABIO })).status).toBe(409)
    expect(v.volumes).toHaveLength(1)
  })
  test('toque duplo na mesma parada baixa uma vez', async () => {
    const { id } = await novaOnda(2)
    const [p] = (await onda(id)).paradas
    const corpo = { operadorId: CAIO, produtoId: p!.produtoId, texto: p!.ean, quantidade: p!.pendente, pendente: p!.pendente, faltou: false }
    const rs = await Promise.all([req(`/api/ondas/${id}/coletas`, corpo), req(`/api/ondas/${id}/coletas`, corpo)])
    expect(rs.map((r) => r.status)).toEqual([200, 409])
    expect((await onda(id)).paradas[0]).toMatchObject({ coletado: p!.pendente, saldo: p!.saldo - p!.pendente })
  })
})

describe('coleta', () => {
  test('recusa produto errado, código ruim, quantidade além e onda alheia', async () => {
    const { id } = await novaOnda(3)
    const [a, b] = (await onda(id)).paradas
    const base = { operadorId: CAIO, produtoId: a!.produtoId, texto: a!.ean, quantidade: a!.pendente, pendente: a!.pendente }
    const erro = async (m: object) => (await req(`/api/ondas/${id}/coletas`, { ...base, ...m })).corpo.erro
    expect(await erro({ texto: b!.ean })).toBe('Produto errado')
    expect(await erro({ texto: '123' })).toBe('Código inválido')
    expect(await erro({ quantidade: a!.pendente + 1 })).toMatch(/^Só/)
    expect(await erro({ quantidade: 0 })).toBe('Informe a quantidade')
    expect(await erro({ operadorId: BIA })).toBe('Onda está com Caio Prates')
    expect((await onda(id)).paradas[0]!.coletado).toBe(0)
  })
  test('não conclui com parada pendente e desfaz tudo', async () => {
    const { id, ps } = await novaOnda(2)
    expect((await req(`/api/ondas/${id}/concluir`, { operadorId: CAIO })).status).toBe(422)
    expect((await ver(ps[0]!.id)).status).toBe('em_separacao')
    expect((await onda(id)).encerradaEm).toBeNull()
  })
  test('devolvida pela metade: quem começou segue impedido de conferir', async () => {
    const { id, ps } = await novaOnda(1)
    const [p] = (await onda(id)).paradas
    await req(`/api/ondas/${id}/coletas`, { operadorId: CAIO, produtoId: p!.produtoId, texto: p!.ean, quantidade: p!.pendente, pendente: p!.pendente })
    await req(`/api/ondas/${id}/devolver`, { operadorId: GILDA })
    const livre = await ver(ps[0]!.id)
    const outra = (await req<{ id: number }>('/api/ondas', { operadorId: FABIO, pedidos: refs([livre]) })).corpo.id
    expect((await onda(outra)).paradas.find((x) => x.produtoId === p!.produtoId)!.pendente).toBe(0)
    await colherTudo(outra, FABIO)
    await req(`/api/ondas/${outra}/concluir`, { operadorId: FABIO })
    const v = await ver(livre.id)
    expect((await req(`/api/pedidos/${v.id}/conferir`, { operadorId: CAIO, versao: v.versao })).corpo.erro).toContain('Quem separou não confere')
  })
  test('só supervisor assume, e o antigo dono perde a onda', async () => {
    const { id } = await novaOnda(1)
    expect((await req(`/api/ondas/${id}/assumir`, { operadorId: BIA })).status).toBe(422)
    expect((await req(`/api/ondas/${id}/assumir`, { operadorId: GILDA })).status).toBe(200)
    expect((await req(`/api/ondas/${id}/concluir`, { operadorId: CAIO })).status).toBe(409)
  })
  test('sugestão só traz pedido livre e do mesmo corte', async () => {
    const { ids } = (await req<{ ids: number[] }>('/api/ondas/sugestao')).corpo
    const fila = await aguardando()
    const escolhidos = fila.filter((p) => ids.includes(p.id))
    expect(escolhidos).toHaveLength(ids.length)
    expect(new Set(escolhidos.map((p) => p.corteEm))).toEqual(new Set([fila[0]!.corteEm]))
  })
})

describe('faltas', () => {
  test('trava a conferência; parcial libera só o coletado', async () => {
    const { corpo: lista } = await req<Falta[]>('/api/faltas')
    const f = lista[0]!
    const ref = { versao: f.versao }
    expect((await req(`/api/pedidos/${f.pedidoId}/conferir`, { ...ref, operadorId: BIA })).corpo.erro).toContain('Falta em aberto')
    expect((await req(`/api/pedidos/${f.pedidoId}/falta`, { ...ref, operadorId: BIA, decisao: 'parcial' })).status).toBe(422)
    expect((await req(`/api/pedidos/${f.pedidoId}/falta`, { ...ref, operadorId: GILDA, decisao: 'parcial' })).status).toBe(200)
    expect((await req(`/api/pedidos/${f.pedidoId}/conferir`, { operadorId: BIA, versao: f.versao + 1 })).status).toBe(200)
  })
  test('registrar falta zera o saldo; repor exige quantidade e devolve à fila', async () => {
    const p = await separado(true)
    const item = p.itens.find((i) => i.falta > 0)!
    const saldo = () => db.get<{ saldo: number }>('SELECT saldo FROM endereco WHERE produto_id = ?', item.produtoId)!.saldo
    expect(saldo()).toBe(0)
    const corpo = { operadorId: GILDA, versao: p.versao, decisao: 'repor' }
    expect((await req(`/api/pedidos/${p.id}/falta`, { ...corpo, saldos: [] })).status).toBe(422)
    expect(await ver(p.id)).toMatchObject({ status: 'separado', versao: p.versao })
    expect((await req(`/api/pedidos/${p.id}/falta`, { ...corpo, saldos: [{ produtoId: item.produtoId, saldo: 40 }] })).status).toBe(200)
    expect(saldo()).toBe(40)
    expect(await ver(p.id)).toMatchObject({ status: 'aguardando', retorno: 'Item reposto' })
  })
})

describe('conferência', () => {
  test('a mais, errado e inválido não contam e ficam registrados', async () => {
    const p = await emConferencia()
    const i = p.itens[0]!
    const alheio = db.get<{ ean: string }>('SELECT ean FROM produto WHERE id NOT IN (SELECT produto_id FROM pedido_item WHERE pedido_id = ?)', p.id)!.ean
    expect((await bipe(p, `${i.coletado + 1}*${i.ean}`)).corpo.tipo).toBe('a_mais')
    expect((await bipe(p, alheio)).corpo.tipo).toBe('errado')
    expect((await bipe(p, 'lixo')).corpo.tipo).toBe('invalido')
    const v = await ver(p.id)
    expect(v.recusas).toBe(3)
    expect(v.itens[0]!.conferido).toBe(0)
  })
  test('reenvio com a mesma chave não conta em dobro; chave de outro bipe é recusada', async () => {
    const p = await emConferencia()
    const [i] = p.itens
    expect((await bipe(p, i!.ean, { chave: 'mesma-chave' })).corpo).toMatchObject({ tipo: 'ok', repetido: false })
    expect((await bipe(p, i!.ean, { chave: 'mesma-chave' })).corpo).toMatchObject({ tipo: 'ok', repetido: true })
    expect((await ver(p.id)).itens[0]!.conferido).toBe(1)
    expect((await bipe(p, 'outro', { chave: 'mesma-chave' })).status).toBe(409)
  })
  test('não conclui com item por bipar', async () => {
    const p = await emConferencia()
    const r = await req(`/api/pedidos/${p.id}/concluir`, { operadorId: BIA, versao: p.versao, volumes: [] })
    expect(r.corpo.erro).toContain('Ainda há item por bipar')
  })
  test('volume vazio some e os outros são renumerados', async () => {
    const p = await emConferencia()
    const novo = (await req<{ id: number }>(`/api/pedidos/${p.id}/volumes`, { operadorId: BIA }))
    expect(novo.status).toBe(422)
    const [i] = p.itens
    await bipe(p, i!.ean)
    const v2 = (await req<{ id: number }>(`/api/pedidos/${p.id}/volumes`, { operadorId: BIA })).corpo.id
    expect((await req(`/api/pedidos/${p.id}/tirar`, { operadorId: BIA, volumeId: p.volumes[0]!.id, itemId: i!.id })).status).toBe(200)
    for (const x of p.itens) expect((await bipe(p, `${x.coletado}*${x.ean}`, { volumeId: v2 })).corpo.tipo).toBe('ok')
    const semPeso = await req(`/api/pedidos/${p.id}/concluir`, { operadorId: BIA, versao: p.versao, volumes: [] })
    expect(semPeso.status).toBe(422)
    expect((await ver(p.id)).volumes).toHaveLength(2)
    await req(`/api/pedidos/${p.id}/concluir`, { operadorId: BIA, versao: p.versao, volumes: [{ id: v2, pesoG: 300, embalagem: 'Envelope' }] })
    expect((await ver(p.id)).volumes).toMatchObject([{ id: v2, numero: 1, pesoG: 300 }])
  })
  test('recusa volta à fila só com o que foi bipado', async () => {
    const p = await emConferencia()
    const [i] = p.itens
    await bipe(p, i!.ean)
    await req(`/api/pedidos/${p.id}/recusar`, { operadorId: BIA, versao: p.versao, motivo: 'Item trocado' })
    const v = await ver(p.id)
    expect(v).toMatchObject({ status: 'aguardando', retorno: 'Item trocado', volumes: [] })
    expect(v.itens.map((x) => x.coletado)).toEqual(p.itens.map((x) => (x.id === i!.id ? 1 : 0)))
  })
  test('etiqueta de conferência reaberta deixa de valer', async () => {
    const p = await conferido()
    const codigo = p.volumes[0]!.codigo
    expect((await req(`/api/pedidos/${p.id}/reabrir`, { operadorId: BIA, versao: p.versao })).status).toBe(422)
    expect((await req(`/api/pedidos/${p.id}/reabrir`, { operadorId: GILDA, versao: p.versao })).status).toBe(200)
    const s = await ver(p.id)
    await req(`/api/pedidos/${p.id}/conferir`, { operadorId: BIA, versao: s.versao })
    expect((await ver(p.id)).volumes[0]!.codigo).not.toBe(codigo)
    expect((await req<{ mensagem: string }>('/api/romaneios/2/volumes', { texto: codigo })).corpo.mensagem).toBe('Volume não encontrado')
  })
  test('supervisor assume a conferência, menos a do que ele mesmo separou', async () => {
    const p = await emConferencia()
    expect((await req(`/api/pedidos/${p.id}/assumir`, { operadorId: GILDA, versao: p.versao })).status).toBe(200)
    expect((await ver(p.id)).conferenteId).toBe(GILDA)
    db.run('INSERT INTO pedido_separador VALUES (14, ?)', GILDA)
    const q = await ver(14)
    expect((await req('/api/pedidos/14/assumir', { operadorId: GILDA, versao: q.versao })).corpo.erro).toBe('Quem separou não confere')
  })
})

describe('embarque', () => {
  test('pedido partido segura o fechamento até o último volume', async () => {
    const r = (await req<RomaneioVisto>('/api/romaneios/2')).corpo
    expect(r.partidos).toHaveLength(1)
    const fechar = () => req('/api/romaneios/2/fechar', { operadorId: FABIO, motorista: 'Olavo Teste', placa: 'ABC1234' })
    expect((await fechar()).corpo.erro).toMatch(/1 de 2 volumes/)
    const resto = r.lista.find((v) => !v.carregado && v.pedido === r.partidos[0]!.pedido)!
    await req('/api/romaneios/2/volumes', { texto: resto.codigo })
    expect((await fechar()).status).toBe(200)
    const depois = (await req<RomaneioVisto>('/api/romaneios/2')).corpo
    expect(depois.lista.every((v) => v.carregado)).toBe(true)
    // Os conferidos que ficaram no chão continuam na casa.
    expect((await quadro()).pedidos.filter((p) => p.status === 'conferido').length).toBeGreaterThan(0)
  })
  test('um romaneio aberto por transportadora, e só com volume dela', async () => {
    expect((await req('/api/romaneios', { transportadoraId: 1 })).status).toBe(409)
    const { id } = (await req<{ id: number }>('/api/romaneios', { transportadoraId: 3 })).corpo
    const solto = (await req<RomaneioVisto>('/api/romaneios/2')).corpo.lista.find((v) => !v.carregado)!
    expect((await req<{ mensagem: string }>(`/api/romaneios/${id}/volumes`, { texto: solto.codigo })).corpo.mensagem).toBe('Volume da Rota Sul')
    expect((await req(`/api/romaneios/${id}/fechar`, { operadorId: BIA, motorista: 'Olavo Teste', placa: 'ABC1234' })).corpo.erro).toBe('Romaneio vazio')
  })
})

describe('galpão, lista e TV', () => {
  test('conta, move e não sobrepõe produto', async () => {
    const ps = (await req<{ id: number; produtoId: number | null; saldo: number }[]>('/api/galpao')).corpo
    const [a, b] = ps.filter((p) => p.produtoId !== null)
    const livre = ps.find((p) => p.produtoId === null)!
    expect((await req(`/api/enderecos/${a!.id}/contagem`, { saldo: 12 })).status).toBe(200)
    expect((await req(`/api/enderecos/${livre.id}/contagem`, { saldo: 12 })).status).toBe(422)
    expect((await req(`/api/enderecos/${a!.id}/mover`, { destinoId: b!.id })).status).toBe(409)
    expect((await req(`/api/enderecos/${a!.id}/mover`, { destinoId: livre.id })).status).toBe(200)
    const depois = (await req<typeof ps>('/api/galpao')).corpo
    expect(depois.find((p) => p.id === livre.id)).toMatchObject({ produtoId: a!.produtoId, saldo: 12 })
    expect(depois.find((p) => p.id === a!.id)).toMatchObject({ produtoId: null, saldo: 0 })
  })
  test('recebe do canal com corte futuro e número novo', async () => {
    const { ids } = (await req<{ ids: number[] }>('/api/pedidos/receber', { quantidade: 4 })).corpo
    expect(ids).toHaveLength(4)
    for (const id of ids) expect(Date.parse((await ver(id)).corteEm)).toBeGreaterThan(AGORA.getTime())
  })
  test('busca trata % como texto', async () => {
    expect((await req<unknown[]>('/api/pedidos?busca=20401')).corpo).toHaveLength(1)
    expect((await req<unknown[]>('/api/pedidos?busca=%25')).corpo).toHaveLength(0)
    expect((await req('/api/pedidos?status=perdido')).status).toBe(400)
  })
  test('TV soma igual ao quadro e o atraso acompanha o relógio', async () => {
    const tv = async () => (await req<PainelTv>('/api/tv')).corpo
    const antes = await tv()
    expect(Object.values(antes.conta).reduce((a, b) => a + b)).toBe((await quadro()).pedidos.length)
    expect(antes.noPrazo).toBe(antes.conta.expedido)
    expect(antes.atrasados).toHaveLength(1)
    agora = new Date(AGORA.getTime() + 3_600_000)
    expect((await tv()).atrasados.length).toBeGreaterThan(1)
  })
})

test('entrada ruim e id inexistente', async () => {
  expect((await req('/api/ondas', { operadorId: 1, pedidos: [] })).status).toBe(400)
  expect((await req('/api/ondas', { operadorId: 99, pedidos: [{ id: 1, versao: 1 }] })).status).toBe(404)
  expect((await req('/api/pedidos/abc')).status).toBe(400)
  expect((await req('/api/pedidos/9999')).status).toBe(404)
  expect((await req('/api/ondas/9999')).status).toBe(404)
  expect((await req('/api/romaneios/9999')).status).toBe(404)
  expect((await app.request('/api/ondas', { method: 'POST', body: '{' })).status).toBe(400)
  expect((await req('/api/nada')).status).toBe(404)
})
