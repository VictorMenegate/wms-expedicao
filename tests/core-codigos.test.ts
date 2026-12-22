import { describe, expect, test } from 'vitest'
import { barrasCode128, SILENCIO, valoresCode128 } from '../src/core/code128.ts'
import { bipar, pesoEstimado, pesoSuspeito, type ItemConferencia } from '../src/core/conferencia.ts'
import { digitoEan13, eanValido, lerBipe } from '../src/core/ean.ts'

describe('EAN-13', () => {
  test('dígito de códigos conhecidos', () => {
    expect(digitoEan13('400638133393')).toBe(1)
    expect(digitoEan13('590123412345')).toBe(7)
    expect(digitoEan13('000000000000')).toBe(0)
  })
  test('pega qualquer dígito trocado', () => {
    const bom = '4006381333931'
    for (let i = 0; i < 13; i++) for (let d = 0; d < 10; d++) {
      const outro = bom.slice(0, i) + d + bom.slice(i + 1)
      expect(eanValido(outro)).toBe(outro === bom)
    }
  })
  test('tamanho e letra', () => {
    expect(eanValido('400638133393')).toBe(false)
    expect(eanValido('400638133393A')).toBe(false)
    expect(() => digitoEan13('123')).toThrow(RangeError)
  })
})

describe('texto do leitor', () => {
  test('limpa espaço e caractere de controle', () => expect(lerBipe('\u0002 4006381333931\r\n')).toEqual({ quantidade: 1, codigo: '4006381333931' }))
  test('multiplicador', () => {
    expect(lerBipe('12*4006381333931')).toEqual({ quantidade: 12, codigo: '4006381333931' })
    expect(lerBipe('3x4006381333931')?.quantidade).toBe(3)
    expect(lerBipe('0*4006381333931')).toBeNull()
  })
  test('UPC-A ganha o zero à esquerda', () => expect(lerBipe('036000291452')).toEqual({ quantidade: 1, codigo: '0036000291452' }))
  test.each(['', 'abc', '4006381333932', '40063813339314006381333931', '-1*4006381333931', '1000*4006381333931'])('recusa %j', (t) => expect(lerBipe(t)).toBeNull())
})

describe('conferência por bipe', () => {
  const itens: ItemConferencia[] = [
    { id: 1, ean: '4006381333931', nome: 'Caneta', esperado: 3, conferido: 1 },
    { id: 2, ean: '5901234123457', nome: 'Cola', esperado: 1, conferido: 1 },
    { id: 3, ean: '0036000291452', nome: 'Régua', esperado: 0, conferido: 0 },
  ]
  test('certo', () => expect(bipar(itens, '4006381333931')).toMatchObject({ tipo: 'ok', itemId: 1, quantidade: 1, mensagem: 'Caneta · 2 de 3' }))
  test('a mais: item fechado, e item em falta que ninguém coletou', () => {
    expect(bipar(itens, '5901234123457')).toMatchObject({ tipo: 'a_mais', quantidade: 0 })
    expect(bipar(itens, '036000291452').tipo).toBe('a_mais')
  })
  test('multiplicador além do que falta não conta nem uma parte', () => {
    expect(bipar(itens, '2*4006381333931').tipo).toBe('ok')
    expect(bipar(itens, '3*4006381333931')).toMatchObject({ tipo: 'a_mais', quantidade: 0, mensagem: 'A mais: Caneta só precisa de 2' })
  })
  test('errado é código bom de outro produto; inválido é leitura ruim', () => {
    expect(bipar(itens, '7890000010014'.slice(0, 12) + digitoEan13('789000001001')).tipo).toBe('errado')
    expect(bipar(itens, '4006381333932').tipo).toBe('invalido')
  })
})

test('peso: estimativa soma a embalagem e a tolerância tem piso', () => {
  expect(pesoEstimado([{ quantidade: 3, pesoG: 100 }, { quantidade: 1, pesoG: 50 }], 'Caixa P')).toBe(470)
  expect(pesoSuspeito(120, 70)).toBe(false)
  expect(pesoSuspeito(121, 70)).toBe(true)
  expect(pesoSuspeito(2200, 2000)).toBe(false)
  expect(pesoSuspeito(1799, 2000)).toBe(true)
})

/** Decodificador independente: lê larguras das barras e refaz o texto. */
function decodificar(texto: string) {
  const { barras, largura } = barrasCode128(texto)
  const cheio = Array.from({ length: largura }, () => 0)
  for (const b of barras) cheio.fill(1, b.x, b.x + b.largura)
  expect(cheio.slice(0, SILENCIO).some(Boolean) || cheio.slice(-SILENCIO).some(Boolean)).toBe(false)
  const larguras: number[] = []
  for (let i = SILENCIO, ini = i; i <= largura - SILENCIO; i++) if (i === largura - SILENCIO || cheio[i] !== cheio[ini]) { larguras.push(i - ini); ini = i }
  const simbolos: string[] = []
  for (let i = 0; i < larguras.length - 7; i += 6) simbolos.push(larguras.slice(i, i + 6).join(''))
  return { simbolos, fim: larguras.slice(-7).join('') }
}

describe('Code 128', () => {
  test('verificador do exemplo clássico PJJ123C no conjunto B', () => {
    const v = valoresCode128('PJJ123C')
    expect(v[0]).toBe(104)
    expect(v.at(-2)).toBe(55)
    expect(v.at(-1)).toBe(106)
  })
  test('número par vai inteiro no conjunto C', () => expect(valoresCode128('123456').slice(0, 4)).toEqual([105, 12, 34, 56]))
  test('troca para C no fim da etiqueta de volume', () => {
    expect(valoresCode128('VL00000042').slice(0, -2)).toEqual([104, 54, 44, 99, 0, 0, 0, 42])
  })
  test('dígito ímpar sobra no conjunto B, no começo e no fim', () => {
    expect(valoresCode128('A12345').slice(0, -2)).toEqual([104, 33, 17, 99, 23, 45])
    expect(valoresCode128('12345').slice(0, -2)).toEqual([105, 12, 34, 100, 21])
  })
  test('poucos dígitos no meio não compensam a troca', () => expect(valoresCode128('A1234B')).not.toContain(99))
  test('todo símbolo tem 11 módulos, barras em soma par, e nenhum se repete', () => {
    const vistos = new Set<string>()
    for (let i = 0; i < 100; i++) {
      const [, dado] = decodificar(String(i).padStart(2, '0')).simbolos
      vistos.add(dado!)
      const n = [...dado!].map(Number)
      expect(n.reduce((a, b) => a + b)).toBe(11)
      expect((n[0]! + n[2]! + n[4]!) % 2).toBe(0)
    }
    expect(vistos.size).toBe(100)
  })
  test('começa e termina com os símbolos do padrão', () => {
    const b = decodificar('Ab')
    expect(b.simbolos[0]).toBe('211214')
    expect(b.simbolos[1]).toBe('111323')
    expect(b.fim).toBe('2331112')
    expect(decodificar('1234').simbolos[0]).toBe('211232')
  })
  test('largura total: 11 por símbolo, 13 no fim, silêncio dos dois lados', () => {
    expect(barrasCode128('VL00000042').largura).toBe(10 + 11 * 9 + 13 + 10)
  })
  test.each(['', 'ação', 'a\nb'])('recusa %j', (t) => expect(() => valoresCode128(t)).toThrow(RangeError))
})
