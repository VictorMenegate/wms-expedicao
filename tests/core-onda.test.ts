import { describe, expect, test } from 'vitest'
import { caminhoAPe, escreverEndereco, lerEndereco, metros, serpentina, type Endereco } from '../src/core/enderecos.ts'
import { compararRota, distribuir, montarColeta, sugerirOnda, type Candidato, type LinhaColeta } from '../src/core/onda.ts'

const e = (t: string): Endereco => lerEndereco(t)!
const ordenar = (...t: string[]) => serpentina(t.map(e), (x) => x).map(escreverEndereco)

describe('endereço', () => {
  test('lê com ou sem hífen e volta ao mesmo texto', () => {
    expect(lerEndereco(' b-04-2 ')).toEqual({ rua: 'B', modulo: 4, nivel: 2 })
    expect(lerEndereco('B042')).toEqual({ rua: 'B', modulo: 4, nivel: 2 })
    expect(escreverEndereco(e('B042'))).toBe('B-04-2')
  })
  test.each(['', 'B-4-2', 'BB-04-2', 'B-00-1', 'B-04-0', '1-04-2', 'B-04-22'])('recusa %j', (t) => expect(lerEndereco(t)).toBeNull())
})

describe('serpentina', () => {
  test('sobe uma rua e desce a outra', () => {
    expect(ordenar('B-01-1', 'A-05-1', 'B-06-1', 'A-02-1', 'C-03-1', 'C-01-1')).toEqual(['A-02-1', 'A-05-1', 'B-06-1', 'B-01-1', 'C-01-1', 'C-03-1'])
  })
  test('rua sem parada não inverte o sentido da seguinte', () => {
    expect(ordenar('D-01-1', 'A-02-1', 'D-06-1')).toEqual(['A-02-1', 'D-06-1', 'D-01-1'])
  })
  test('no mesmo módulo, de baixo para cima, também na descida', () => {
    expect(ordenar('A-01-1', 'B-03-3', 'B-03-1', 'B-03-2')).toEqual(['A-01-1', 'B-03-1', 'B-03-2', 'B-03-3'])
  })
  test('não altera a lista de entrada', () => {
    const l = [e('B-01-1'), e('A-01-1')]
    serpentina(l, (x) => x)
    expect(l[0]!.rua).toBe('B')
  })
})

describe('caminho a pé', () => {
  test('sem parada não anda', () => { expect(caminhoAPe([], 6)).toEqual([]); expect(metros([])).toBe(0) })
  test('ida e volta na mesma rua', () => expect(metros(caminhoAPe([e('A-04-1')], 6))).toBe(2 * 4 * 1.5))
  test('troca de rua pelo lado mais curto', () => {
    const fundo = caminhoAPe([e('A-06-1'), e('B-06-1')], 6)
    expect(fundo).toContainEqual({ rua: 0, modulo: 7 })
    const frente = caminhoAPe([e('A-01-1'), e('B-01-1')], 6)
    expect(frente.some((p) => p.modulo === 7)).toBe(false)
  })
  test('nunca atravessa estante: cada trecho anda numa direção só, e muda de rua só nas pontas', () => {
    const pontos = caminhoAPe(['A-02-1', 'A-05-1', 'C-06-1', 'C-01-1', 'E-03-1'].map(e), 6)
    for (let i = 1; i < pontos.length; i++) {
      const [a, b] = [pontos[i - 1]!, pontos[i]!]
      if (a.rua !== b.rua) { expect(a.modulo).toBe(b.modulo); expect([0, 7]).toContain(a.modulo) }
    }
    expect(pontos.at(-1)).toEqual({ rua: 0, modulo: 0 })
  })
  test('em rua cheia, a serpentina anda menos que recomeçar toda rua pela frente', () => {
    const paradas = ['A', 'B', 'C', 'D'].flatMap((r) => [1, 3, 6].map((m) => e(`${r}-0${m}-1`)))
    expect(metros(caminhoAPe(serpentina(paradas, (x) => x), 6))).toBeLessThan(metros(caminhoAPe(paradas, 6)))
  })
})

const linha = (m: Partial<LinhaColeta>): LinhaColeta => ({ itemId: 1, pedidoId: 1, caixa: 1, corteEm: '2026-05-04T19:00:00.000Z', produtoId: 1, endereco: e('A-01-1'), quantidade: 2, coletado: 0, falta: 0, ...m })

test('junta o mesmo produto de pedidos diferentes numa parada', () => {
  const paradas = montarColeta([
    linha({ itemId: 1, caixa: 2, quantidade: 3, coletado: 1 }), linha({ itemId: 2, pedidoId: 2, caixa: 1, quantidade: 2, falta: 1 }),
    linha({ itemId: 3, produtoId: 7, endereco: e('B-01-1') }),
  ])
  expect(paradas).toHaveLength(2)
  expect(paradas[0]).toMatchObject({ quantidade: 5, coletado: 1, falta: 1, pendente: 3 })
  expect(paradas[0]!.linhas.map((l) => l.caixa)).toEqual([1, 2])
})
test('rota da onda conta a parada em comum uma vez; a avulsa, uma por pedido', () => {
  const r = compararRota([linha({ endereco: e('A-04-1') }), linha({ itemId: 2, pedidoId: 2, endereco: e('A-04-1') })], 6)
  expect(r).toEqual({ onda: 12, avulso: 24 })
})

describe('repartir o que foi achado', () => {
  const cedo = linha({ itemId: 1, caixa: 3, corteEm: '2026-05-04T17:00:00.000Z' })
  const tarde = linha({ itemId: 2, pedidoId: 2, caixa: 1 })
  test('completa primeiro o corte mais próximo, não a primeira caixa', () => {
    expect(distribuir(3, [tarde, cedo])).toEqual([{ itemId: 1, coletado: 2, falta: 0 }, { itemId: 2, coletado: 1, falta: 1 }])
  })
  test('zero achado é tudo falta', () => expect(distribuir(0, [cedo, tarde]).map((d) => d.falta)).toEqual([2, 2]))
  test('desconta o que já foi resolvido e pula linha fechada', () => {
    expect(distribuir(1, [linha({ itemId: 1, coletado: 2 }), linha({ itemId: 2, coletado: 1 })])).toEqual([{ itemId: 2, coletado: 1, falta: 0 }])
  })
  test.each([-1, 5, 1.5])('recusa %d', (n) => expect(() => distribuir(n, [cedo, tarde])).toThrow(RangeError))
  test('coletado + falta sempre fecha com o pendente', () => {
    for (let n = 0; n <= 4; n++) {
      const d = distribuir(n, [cedo, tarde])
      expect(d.reduce((s, x) => s + x.coletado, 0)).toBe(n)
      expect(d.reduce((s, x) => s + x.coletado + x.falta, 0)).toBe(4)
    }
  })
})

describe('sugestão de onda', () => {
  const c = (id: number, m: Partial<Candidato> = {}): Candidato => ({ id, corteEm: '2026-05-04T19:00:00Z', criadoEm: '2026-05-04T10:00:00Z', unidades: 5, ruas: ['A'], ...m })
  test('fila vazia', () => expect(sugerirOnda([])).toEqual([]))
  test('começa pelo mais urgente e não mistura cortes', () => {
    expect(sugerirOnda([c(1), c(2, { corteEm: '2026-05-04T17:00:00Z' }), c(3)])).toEqual([2])
  })
  test('prefere quem não abre rua nova', () => {
    expect(sugerirOnda([c(1, { ruas: ['A', 'B'] }), c(2, { ruas: ['D', 'E'] }), c(3, { ruas: ['B'] })], 2)).toEqual([1, 3])
  })
  test('respeita caixas e unidades, e pula o que não cabe', () => {
    expect(sugerirOnda([c(1), c(2), c(3)], 2)).toHaveLength(2)
    expect(sugerirOnda([c(1, { unidades: 8 }), c(2, { unidades: 9 }), c(3, { unidades: 2 })], 6, 10)).toEqual([1, 3])
  })
  test('pedido maior que o limite sai sozinho, em vez de nunca sair', () => {
    expect(sugerirOnda([c(1, { unidades: 500 }), c(2)], 6, 60)).toEqual([1])
  })
})
