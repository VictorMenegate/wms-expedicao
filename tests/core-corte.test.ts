import { describe, expect, test } from 'vitest'
import { duracao, horaLocal, inicioDoDia, proximoCorte, resumirDocas, urgencia, type PedidoNoCorte } from '../src/core/corte.ts'
import { avaliarCarga, lerPlaca, pedidosPartidos } from '../src/core/romaneio.ts'

const d = (t: string) => new Date(t)

describe('corte', () => {
  // 04/05/2026 é segunda-feira.
  test('hoje, se ainda não passou', () => expect(proximoCorte(d('2026-05-04T15:00:00-03:00'), '16:30')).toEqual(d('2026-05-04T16:30:00-03:00')))
  test('no minuto do corte já é o dia seguinte', () => expect(proximoCorte(d('2026-05-04T16:30:00-03:00'), '16:30')).toEqual(d('2026-05-05T16:30:00-03:00')))
  test('sexta à noite e fim de semana vão para segunda', () => {
    for (const t of ['2026-05-08T18:00:00-03:00', '2026-05-09T09:00:00-03:00', '2026-05-10T09:00:00-03:00']) expect(proximoCorte(d(t), '16:30')).toEqual(d('2026-05-11T16:30:00-03:00'))
  })
  test('23h em Brasília já é outro dia em UTC, e o corte não pula', () => {
    expect(proximoCorte(d('2026-05-05T02:00:00Z'), '23:30')).toEqual(d('2026-05-04T23:30:00-03:00'))
    expect(inicioDoDia(d('2026-05-05T02:00:00Z'))).toEqual(d('2026-05-04T03:00:00Z'))
    expect(horaLocal(d('2026-05-05T02:05:00Z'))).toBe('23:05')
  })
  test('vira o ano', () => expect(proximoCorte(d('2026-12-31T20:00:00-03:00'), '10:00')).toEqual(d('2027-01-01T10:00:00-03:00')))
  test.each(['24:00', '9:00', '12:60', ''])('recusa a hora %j', (h) => expect(() => proximoCorte(d('2026-05-04T12:00:00Z'), h)).toThrow(RangeError))

  test('faixas de urgência nos limites', () => {
    const corte = '2026-05-04T19:00:00.000Z'
    const em = (min: number) => urgencia(corte, new Date(Date.parse(corte) - min * 60_000))
    expect([em(-1), em(0), em(45), em(46), em(120), em(121)]).toEqual(['atrasado', 'critico', 'critico', 'atencao', 'atencao', 'folga'])
  })
  test('duração', () => expect([0, 59, 60, 95, -95, 1440, 3000].map(duracao)).toEqual(['0 min', '59 min', '1h00', '1h35', '1h35', '1 d', '2 d']))
})

describe('docas', () => {
  const agora = d('2026-05-04T15:00:00Z')
  const p = (status: PedidoNoCorte['status'], corteEm: string, transportadoraId = 1): PedidoNoCorte => ({ transportadoraId, status, corteEm })
  const hoje = '2026-05-04T19:00:00.000Z'
  const amanha = '2026-05-05T19:00:00.000Z'
  const ontem = '2026-05-03T19:00:00.000Z'
  test('mostra o próximo corte com pedido na casa e separa os vencidos', () => {
    const [x] = resumirDocas([1], [p('aguardando', amanha), p('conferido', hoje), p('expedido', hoje), p('separado', ontem), p('aguardando', hoje, 2)], agora)
    expect(x).toMatchObject({ corteEm: hoje, total: 2, atrasados: 1 })
    expect(x!.porStatus).toMatchObject({ conferido: 1, expedido: 1, aguardando: 0 })
  })
  test('tudo embarcado: fica no último corte, sem atraso', () => {
    expect(resumirDocas([1], [p('expedido', ontem), p('expedido', hoje)], agora)[0]).toMatchObject({ corteEm: hoje, total: 1, atrasados: 0 })
  })
  test('sem pedido', () => expect(resumirDocas([3], [], agora)[0]).toMatchObject({ corteEm: null, total: 0 }))
})

describe('romaneio', () => {
  const r = { id: 7, transportadoraId: 1 }
  const v = { transportadoraId: 1, transportadora: 'Rota Sul', statusPedido: 'conferido', romaneioId: null } as const
  test('aceita e reconhece repetido', () => {
    expect(avaliarCarga(r, v).tipo).toBe('ok')
    expect(avaliarCarga(r, { ...v, romaneioId: 7 }).tipo).toBe('repetido')
  })
  test('recusa desconhecido, de outro romaneio, de outra transportadora e não conferido', () => {
    expect(avaliarCarga(r, undefined).mensagem).toBe('Volume não encontrado')
    expect(avaliarCarga(r, { ...v, romaneioId: 3 }).tipo).toBe('recusado')
    expect(avaliarCarga(r, { ...v, transportadoraId: 2, transportadora: 'Vento Norte' }).mensagem).toBe('Volume da Vento Norte')
    expect(avaliarCarga(r, { ...v, statusPedido: 'em_conferencia' }).tipo).toBe('recusado')
  })
  test('pedido partido é o que tem volume nos dois lados', () => {
    const lista = [[1, true], [1, false], [2, true], [2, true], [3, false]].map(([pedido, carregado]) => ({ pedido: pedido as number, carregado: carregado as boolean }))
    expect(pedidosPartidos(lista)).toEqual([{ pedido: 1, carregados: 1, total: 2 }])
  })
  test('placa', () => {
    expect(lerPlaca('abc-1234')).toBe('ABC1234')
    expect(lerPlaca('ABC1D23')).toBe('ABC1D23')
    for (const t of ['AB1234', 'ABC12345', 'ABCD123', '']) expect(lerPlaca(t)).toBeNull()
  })
})
