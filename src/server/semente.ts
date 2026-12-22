import { EMBALAGENS, pesoEstimado, type Embalagem } from '../core/conferencia.ts'
import { horaLocal } from '../core/corte.ts'
import { digitoEan13 } from '../core/ean.ts'
import { canalSimulado, sorteador } from './canal.ts'
import type { Db } from './db.ts'
import { carregar, type Contexto } from './servicos/comum.ts'
import { concluirConferencia, iniciarConferencia, abrirVolume, recusarConferencia, registrarBipe } from './servicos/conferencia.ts'
import { abrirRomaneio, codigoVolume, embarcarVolume, fecharRomaneio } from './servicos/embarque.ts'
import { inserirPedido, verPedido } from './servicos/pedidos.ts'
import { coletar, concluirOnda, criarOnda, verOnda } from './servicos/separacao.ts'

const PRODUTOS: [string, number][] = [
  ['Caderno espiral 96 fl.', 310], ['Caderno brochura 48 fl.', 160], ['Bloco adesivo amarelo', 45], ['Bloco adesivo sortido', 90],
  ['Caneta azul 0.7', 9], ['Caneta preta 0.7', 9], ['Caneta gel verde', 11], ['Lápis HB cx. 12', 78], ['Lapiseira 0.5', 14],
  ['Grafite 0.5 HB', 6], ['Borracha branca', 18], ['Apontador metálico', 12], ['Marca-texto amarelo', 15], ['Marca-texto rosa', 15],
  ['Régua 30 cm', 24], ['Esquadro 45°', 30], ['Compasso escolar', 65], ['Tesoura 21 cm', 85], ['Estilete 18 mm', 48], ['Cola bastão 20 g', 28],
  ['Cola líquida 90 g', 104], ['Fita adesiva 45 mm', 120], ['Fita crepe 18 mm', 60], ['Grampeador 26/6', 260], ['Grampos 26/6 cx.', 140],
  ['Clipes nº 2 cx.', 55], ['Perfurador 2 furos', 390], ['Pasta L A4', 22], ['Pasta sanfonada', 280], ['Fichário 4 argolas', 620],
  ['Envelope A4 pct. 10', 190], ['Papel A4 resma', 2350], ['Papel kraft A4', 480], ['Agenda diária', 420], ['Planner mensal', 210], ['Quadro branco 40x60', 1450],
]
const OPERADORES: [string, number][] = [['Bia Nogueira', 0], ['Caio Prates', 0], ['Dalva Reis', 0], ['Everton Luz', 0], ['Fábio Serpa', 0], ['Gilda Moura', 1]]
const [BIA, CAIO, DALVA, EVERTON, FABIO] = [1, 2, 3, 4, 5]
/** Doca e minutos até o corte, contados de agora: a demonstração sempre abre no meio do turno. */
const TRANSPORTADORAS: [string, number][] = [['Rota Sul', 40], ['Trilho Expresso', 100], ['Serra Azul Cargas', 230], ['Vento Norte', -50]]
const [ROTA_SUL, TRILHO, SERRA, VENTO] = [1, 2, 3, 4]
const MIN = 60_000

export function popular(db: Db, agora: Date) {
  const s = sorteador(20)
  const ha = (min: number): Contexto => ({ db, agora: new Date(agora.getTime() - min * MIN) })
  for (const [nome, sup] of OPERADORES) db.run('INSERT INTO operador (nome, supervisor) VALUES (?, ?)', nome, sup)
  const cortes = new Map<number, Date>()
  TRANSPORTADORAS.forEach(([nome, em], i) => {
    const corte = new Date(Math.floor((agora.getTime() + em * MIN) / (5 * MIN)) * 5 * MIN)
    cortes.set(i + 1, corte)
    db.run('INSERT INTO transportadora (nome, doca, corte) VALUES (?, ?, ?)', nome, i + 1, horaLocal(corte))
  })

  const enderecos: number[] = []
  for (const rua of 'ABCDE') for (let m = 1; m <= 6; m++) for (let n = 1; n <= 3; n++) enderecos.push(db.run('INSERT INTO endereco (rua, modulo, nivel) VALUES (?, ?, ?)', rua, m, n).id)
  PRODUTOS.forEach(([nome, peso], i) => {
    const doze = `7890000${String(1001 + i * 37).padStart(5, '0')}`
    const { id } = db.run('INSERT INTO produto (sku, nome, ean, peso_g) VALUES (?, ?, ?, ?)', `PAP-${String(i + 1).padStart(3, '0')}`, nome, `${doze}${digitoEan13(doze)}`, peso)
    const [posicao] = enderecos.splice(s.ate(enderecos.length), 1)
    db.run('UPDATE endereco SET produto_id = ?, saldo = ? WHERE id = ?', id, 25 + s.ate(70), posicao!)
  })

  const canal = canalSimulado(PRODUTOS.map((_, i) => `PAP-${String(i + 1).padStart(3, '0')}`), [ROTA_SUL])
  let numero = 20401
  const criar = (transportadoraId: number, quantos: number, minutos: number, corte = cortes.get(transportadoraId)!) =>
    canal.buscar(numero, quantos).map((e, i) => {
      numero++
      return inserirPedido(ha(minutos - i * 3), { ...e, transportadoraId }, corte)
    })
  const onda = (ids: number[], op: number, min: number) => criarOnda(ha(min), op, ids.map((id) => ({ id, versao: carregar(db, id).versao })))
  const colher = (ondaId: number, op: number, min: number, quantas = Infinity, faltaNa = -1) => {
    verOnda(db, ondaId).paradas.slice(0, quantas).forEach((p, i) => {
      const faltou = i === faltaNa
      coletar(ha(min), ondaId, op, { produtoId: p.produtoId, texto: p.ean, quantidade: faltou ? p.pendente - 1 : p.pendente, pendente: p.pendente, faltou })
    })
  }
  const separar = (ids: number[], op: number, min: number, faltaNa = -1) => {
    const o = onda(ids, op, min)
    colher(o, op, min - 6, Infinity, faltaNa)
    concluirOnda(ha(min - 12), o, op)
  }
  let chave = 0
  const conferir = (id: number, op: number, min: number, corte?: { bipes?: number; volumes?: number }) => {
    iniciarConferencia(ha(min), { pedidoId: id, operadorId: op, versao: carregar(db, id).versao })
    let volumeId = verPedido(db, id).volumes[0]!.id
    const itens = carregar(db, id).itens.filter((i) => i.coletado > 0)
    itens.slice(0, corte?.bipes ?? itens.length).forEach((i, n) => {
      if (n === 1 && corte?.volumes === 2) volumeId = abrirVolume(ha(min - 2), id, op)
      registrarBipe(ha(min - 2), id, { operadorId: op, volumeId, texto: `${i.coletado}*${i.ean}`, chave: `semente-${++chave}` })
    })
  }
  const fecharConferencia = (id: number, op: number, min: number) => {
    const p = verPedido(db, id)
    concluirConferencia(ha(min), { pedidoId: id, operadorId: op, versao: p.versao }, p.volumes.map((v) => {
      const total = pesoEstimado(v.itens, 'Envelope')
      const embalagem: Embalagem = total < 150 ? 'Envelope' : total < 700 ? 'Caixa P' : total < 2500 ? 'Caixa M' : 'Caixa G'
      return { id: v.id, embalagem, pesoG: total - EMBALAGENS.Envelope + EMBALAGENS[embalagem] + s.ate(12) }
    }))
  }
  const carregarTudo = (romaneio: number, id: number, min: number, ate = Infinity) =>
    verPedido(db, id).volumes.slice(0, ate).forEach((v) => embarcarVolume(ha(min), romaneio, codigoVolume(v.id)))
  const comLinhas = (ids: number[], minimo: number) => ids.find((id) => carregar(db, id).itens.length >= minimo)

  // Vento Norte: corte já passou e tudo embarcou antes dele.
  const cedo = criar(VENTO, 7, 330)
  separar(cedo.slice(0, 4), CAIO, 270)
  separar(cedo.slice(4), DALVA, 255)
  cedo.forEach((id, i) => { conferir(id, i % 2 ? BIA : FABIO, 200 - i * 9, i === 2 ? { volumes: 2 } : {}); fecharConferencia(id, i % 2 ? BIA : FABIO, 195 - i * 9) })
  const r1 = abrirRomaneio(ha(120), VENTO)
  for (const id of cedo) carregarTudo(r1, id, 110)
  fecharRomaneio(ha(75), r1, { operadorId: FABIO, motorista: 'Nelson Prado', placa: 'ABC1D23' })

  // Rota Sul: a doca apertada, com pedido em todas as etapas.
  const vencido = criar(ROTA_SUL, 1, 1500, new Date(cortes.get(ROTA_SUL)!.getTime() - 1440 * MIN))
  const sul = criar(ROTA_SUL, 11, 300)
  separar([...vencido, ...sul.slice(0, 4)], CAIO, 170)
  const emDois = comLinhas(sul.slice(0, 4), 2)
  const conferidos = [...vencido, ...sul.slice(0, 4)]
  conferidos.forEach((id, i) => { conferir(id, FABIO, 120 - i * 12, id === emDois ? { volumes: 2 } : {}); fecharConferencia(id, FABIO, 114 - i * 12) })
  const r2 = abrirRomaneio(ha(45), ROTA_SUL)
  if (emDois) carregarTudo(r2, emDois, 22, 1)
  for (const id of conferidos.filter((c) => c !== emDois).slice(1, 3)) carregarTudo(r2, id, 20)
  separar(sul.slice(4, 8), EVERTON, 80)
  const naMesa = comLinhas(sul.slice(4, 8), 3) ?? sul[4]!
  conferir(naMesa, BIA, 9, { bipes: 2 })
  const apertada = onda(sul.slice(8), DALVA, 18)
  colher(apertada, DALVA, 9, 3)

  // Trilho Expresso: onda da Bia pela metade, uma falta em aberto e um pedido devolvido pela conferência.
  const trilho = criar(TRILHO, 10, 240)
  separar(trilho.slice(0, 3), CAIO, 60, 1)
  const volta = [trilho[3]!]
  separar(volta, DALVA, 100)
  conferir(volta[0]!, FABIO, 70, { bipes: 0 })
  recusarConferencia(ha(64), { pedidoId: volta[0]!, operadorId: FABIO, versao: carregar(db, volta[0]!).versao }, 'Caixa trocada')
  const minha = onda(trilho.slice(4, 8), BIA, 25)
  colher(minha, BIA, 12, 4)

  criar(SERRA, 8, 90)
}
