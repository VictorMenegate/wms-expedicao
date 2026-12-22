export const STATUS = ['aguardando', 'em_separacao', 'separado', 'em_conferencia', 'conferido', 'expedido'] as const
export type Status = (typeof STATUS)[number]
export const NOME_STATUS: Record<Status, string> = {
  aguardando: 'Aguardando', em_separacao: 'Em separação', separado: 'Separado',
  em_conferencia: 'Em conferência', conferido: 'Conferido', expedido: 'Expedido',
}

export interface Operador { id: number; supervisor: boolean }
export interface ItemSituacao { quantidade: number; coletado: number; falta: number; faltaAceita: boolean; conferido: number }
export interface Situacao {
  status: Status
  /** Quem está com a onda agora. */
  separadorId: number | null
  conferenteId: number | null
  /** Todos que já puseram item na caixa, inclusive em ondas anteriores. */
  separadores: readonly number[]
  itens: readonly ItemSituacao[]
}

const TRANSICOES = {
  separar: ['aguardando', 'em_separacao'],
  devolver: ['em_separacao', 'aguardando'],
  concluir_separacao: ['em_separacao', 'separado'],
  repor: ['separado', 'aguardando'],
  conferir: ['separado', 'em_conferencia'],
  largar: ['em_conferencia', 'separado'],
  recusar: ['em_conferencia', 'aguardando'],
  concluir_conferencia: ['em_conferencia', 'conferido'],
  reabrir: ['conferido', 'separado'],
  expedir: ['conferido', 'expedido'],
} as const satisfies Record<string, readonly [Status, Status]>
export type Acao = keyof typeof TRANSICOES
export const ACOES = Object.keys(TRANSICOES) as Acao[]

export type Avaliacao = { ok: true; para: Status } | { ok: false; motivo: string; conflito: boolean }
const nao = (motivo: string, conflito = false): Avaliacao => ({ ok: false, motivo, conflito })

export const pendente = (i: ItemSituacao) => i.quantidade - i.coletado - i.falta
export const faltaAberta = (itens: readonly ItemSituacao[]) => itens.some((i) => i.falta > 0 && !i.faltaAceita)
export const nadaColetado = (itens: readonly ItemSituacao[]) => itens.every((i) => i.coletado === 0)

/** Única porta de mudança de status. Status de origem errado é conflito: outra pessoa chegou antes. */
export function avaliar(s: Situacao, acao: Acao, op: Operador): Avaliacao {
  const [de, para] = TRANSICOES[acao]
  if (s.status !== de) return nao(`Pedido está em “${NOME_STATUS[s.status]}”`, true)
  const sim: Avaliacao = { ok: true, para }
  const soDono = (dono: number | null, aceitaSupervisor: boolean) =>
    dono === op.id || (aceitaSupervisor && op.supervisor) ? null : nao('Está com outra pessoa', true)

  switch (acao) {
    case 'separar':
      return sim
    case 'devolver':
      return soDono(s.separadorId, true) ?? sim
    case 'concluir_separacao':
      return soDono(s.separadorId, false) ?? (s.itens.some((i) => pendente(i) > 0) ? nao('Ainda há item por coletar') : sim)
    case 'repor':
      if (!op.supervisor) return nao('Só supervisor decide falta')
      return faltaAberta(s.itens) ? sim : nao('Pedido sem falta em aberto')
    case 'conferir':
      return podeConferir(s, op) ?? sim
    case 'largar':
      return soDono(s.conferenteId, true) ?? sim
    case 'recusar':
      return soDono(s.conferenteId, false) ?? sim
    case 'concluir_conferencia':
      return soDono(s.conferenteId, false) ?? (s.itens.some((i) => i.conferido !== i.coletado) ? nao('Ainda há item por bipar') : sim)
    case 'reabrir':
      return op.supervisor ? sim : nao('Só supervisor reabre conferência')
    case 'expedir':
      return sim
  }
}

/** Vale também para supervisor: quem pôs na caixa não confere a própria caixa. */
export function podeConferir(s: Pick<Situacao, 'separadores' | 'itens'>, op: Operador): Avaliacao | null {
  if (s.separadores.includes(op.id)) return nao('Quem separou não confere')
  if (faltaAberta(s.itens)) return nao('Falta em aberto')
  if (nadaColetado(s.itens)) return nao('Nada foi coletado')
  return null
}
