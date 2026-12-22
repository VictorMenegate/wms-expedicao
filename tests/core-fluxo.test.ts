import { describe, expect, test } from 'vitest'
import { ACOES, avaliar, faltaAberta, STATUS, type Acao, type ItemSituacao, type Situacao, type Status } from '../src/core/fluxo.ts'

const item = (m: Partial<ItemSituacao> = {}): ItemSituacao => ({ quantidade: 2, coletado: 2, falta: 0, faltaAceita: false, conferido: 2, ...m })
const pedido = (m: Partial<Situacao> = {}): Situacao => ({ status: 'separado', separadorId: null, conferenteId: null, separadores: [1], itens: [item()], ...m })
const ana = { id: 1, supervisor: false }
const beto = { id: 2, supervisor: false }
const chefe = { id: 9, supervisor: true }
const motivo = (s: Situacao, a: Acao, op = beto) => { const r = avaliar(s, a, op); return r.ok ? r.para : r.motivo }

const VALIDAS: Record<Acao, [Status, Status]> = {
  separar: ['aguardando', 'em_separacao'], devolver: ['em_separacao', 'aguardando'], concluir_separacao: ['em_separacao', 'separado'],
  repor: ['separado', 'aguardando'], conferir: ['separado', 'em_conferencia'], largar: ['em_conferencia', 'separado'],
  recusar: ['em_conferencia', 'aguardando'], concluir_conferencia: ['em_conferencia', 'conferido'],
  reabrir: ['conferido', 'separado'], expedir: ['conferido', 'expedido'],
}

test('cada ação só sai do seu status, em todas as 60 combinações', () => {
  for (const acao of ACOES) for (const status of STATUS) {
    // Situação em que tudo o mais está permitido: resta só o status decidir.
    const s = pedido({ status, separadorId: 9, conferenteId: 9, itens: [acao === 'repor' ? item({ coletado: 1, falta: 1 }) : item()] })
    const r = avaliar(s, acao, chefe)
    if (status === VALIDAS[acao][0]) expect(r, `${acao} em ${status}`).toEqual({ ok: true, para: VALIDAS[acao][1] })
    else expect(r, `${acao} em ${status}`).toMatchObject({ ok: false, conflito: true })
  }
})

test('expedido é o fim da linha', () => {
  for (const a of ACOES) expect(avaliar(pedido({ status: 'expedido' }), a, chefe).ok).toBe(false)
})

describe('separador diferente de conferente', () => {
  test('quem separou não confere; outro confere', () => {
    expect(motivo(pedido(), 'conferir', ana)).toBe('Quem separou não confere')
    expect(motivo(pedido(), 'conferir', beto)).toBe('em_conferencia')
  })
  test('vale para quem separou só uma parte, em onda anterior', () => {
    expect(avaliar(pedido({ separadores: [1, 2] }), 'conferir', ana).ok).toBe(false)
  })
  test('supervisor não é exceção', () => {
    expect(motivo(pedido({ separadores: [9] }), 'conferir', chefe)).toBe('Quem separou não confere')
  })
})

describe('faltas', () => {
  const comFalta = [item({ coletado: 1, falta: 1 })]
  test('falta em aberto trava a conferência até alguém aceitar', () => {
    expect(motivo(pedido({ itens: comFalta }), 'conferir')).toBe('Falta em aberto')
    expect(motivo(pedido({ itens: [item({ coletado: 1, falta: 1, faltaAceita: true })] }), 'conferir')).toBe('em_conferencia')
  })
  test('pedido sem nada coletado não vai à conferência nem com falta aceita', () => {
    expect(motivo(pedido({ itens: [item({ coletado: 0, falta: 2, faltaAceita: true })] }), 'conferir')).toBe('Nada foi coletado')
  })
  test('repor é do supervisor e exige falta', () => {
    expect(motivo(pedido({ itens: comFalta }), 'repor', beto)).toBe('Só supervisor decide falta')
    expect(motivo(pedido({ itens: comFalta }), 'repor', chefe)).toBe('aguardando')
    expect(avaliar(pedido(), 'repor', chefe).ok).toBe(false)
  })
  test('basta um item com falta não aceita', () => {
    expect(faltaAberta([item(), item({ falta: 1, coletado: 1, faltaAceita: true })])).toBe(false)
    expect(faltaAberta([item(), item({ falta: 1, coletado: 1 })])).toBe(true)
  })
})

describe('posse', () => {
  const coletando = pedido({ status: 'em_separacao', separadorId: 1 })
  const conferindo = pedido({ status: 'em_conferencia', conferenteId: 2 })
  test('só o dono conclui, nem o supervisor passa por cima', () => {
    expect(avaliar(coletando, 'concluir_separacao', ana).ok).toBe(true)
    expect(avaliar(coletando, 'concluir_separacao', chefe)).toMatchObject({ ok: false, conflito: true })
    expect(avaliar(conferindo, 'concluir_conferencia', beto).ok).toBe(true)
    expect(avaliar(conferindo, 'concluir_conferencia', chefe).ok).toBe(false)
    expect(avaliar(conferindo, 'recusar', chefe).ok).toBe(false)
  })
  test('soltar pode ser pelo supervisor, mas não por um colega', () => {
    expect(avaliar(coletando, 'devolver', chefe).ok).toBe(true)
    expect(avaliar(coletando, 'devolver', beto).ok).toBe(false)
    expect(avaliar(conferindo, 'largar', chefe).ok).toBe(true)
    expect(avaliar(conferindo, 'largar', ana).ok).toBe(false)
  })
})

test('não conclui pela metade', () => {
  expect(motivo(pedido({ status: 'em_separacao', separadorId: 2, itens: [item(), item({ coletado: 1 })] }), 'concluir_separacao')).toBe('Ainda há item por coletar')
  expect(motivo(pedido({ status: 'em_separacao', separadorId: 2, itens: [item({ coletado: 1, falta: 1 })] }), 'concluir_separacao')).toBe('separado')
  expect(motivo(pedido({ status: 'em_conferencia', conferenteId: 2, itens: [item(), item({ conferido: 1 })] }), 'concluir_conferencia')).toBe('Ainda há item por bipar')
})
test('item em falta aceita não é cobrado no bipe', () => {
  const s = pedido({ status: 'em_conferencia', conferenteId: 2, itens: [item({ coletado: 1, falta: 1, faltaAceita: true, conferido: 1 })] })
  expect(avaliar(s, 'concluir_conferencia', beto).ok).toBe(true)
})
