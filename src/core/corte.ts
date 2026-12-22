import type { Status } from './fluxo.ts'

/** Brasília, sem horário de verão. O galpão não muda de fuso com o servidor. */
const FUSO_MIN = -180
const MIN = 60_000
const DIA = 1440 * MIN
const local = (d: Date) => new Date(d.getTime() + FUSO_MIN * MIN)

export const horaLocal = (d: Date) => local(d).toISOString().slice(11, 16)
export const inicioDoDia = (d: Date) => new Date(Math.floor(local(d).getTime() / DIA) * DIA - FUSO_MIN * MIN)

/** Próxima coleta da transportadora: hoje, se ainda não passou, ou no próximo dia útil. */
export function proximoCorte(agora: Date, hora: string): Date {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora)
  if (!m) throw new RangeError('Hora de corte inválida')
  let corte = new Date(inicioDoDia(agora).getTime() + (Number(m[1]) * 60 + Number(m[2])) * MIN)
  const fimDeSemana = (d: Date) => [0, 6].includes(local(d).getUTCDay())
  while (corte <= agora || fimDeSemana(corte)) corte = new Date(corte.getTime() + DIA)
  return corte
}

export type Urgencia = 'atrasado' | 'critico' | 'atencao' | 'folga'
export const minutosAte = (corteEm: string, agora: Date) => Math.floor((Date.parse(corteEm) - agora.getTime()) / MIN)
export function urgencia(corteEm: string, agora: Date): Urgencia {
  const m = minutosAte(corteEm, agora)
  return m < 0 ? 'atrasado' : m <= 45 ? 'critico' : m <= 120 ? 'atencao' : 'folga'
}
/** 95 vira "1h35"; 40 vira "40 min"; negativo mostra o atraso, sem sinal. */
export function duracao(minutos: number): string {
  const m = Math.abs(minutos)
  if (m < 60) return `${m} min`
  if (m >= 1440) return `${Math.floor(m / 1440)} d`
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
}

export interface PedidoNoCorte { transportadoraId: number; status: Status; corteEm: string }
export interface Doca { transportadoraId: number; corteEm: string | null; total: number; atrasados: number; porStatus: Record<Status, number> }
/**
 * Situação de cada transportadora no corte que importa agora: o próximo com pedido por embarcar ou,
 * se tudo saiu, o último. Pedido de corte vencido fica à parte, em `atrasados`.
 */
export function resumirDocas(transportadoras: readonly number[], pedidos: readonly PedidoNoCorte[], agora: Date): Doca[] {
  return transportadoras.map((id) => {
    const meus = pedidos.filter((p) => p.transportadoraId === id)
    const abertos = meus.filter((p) => p.status !== 'expedido')
    const vencido = (p: PedidoNoCorte) => urgencia(p.corteEm, agora) === 'atrasado'
    const futuros = abertos.filter((p) => !vencido(p)).map((p) => p.corteEm).sort()
    const corteEm = futuros[0] ?? meus.map((p) => p.corteEm).sort().at(-1) ?? null
    const doCorte = meus.filter((p) => p.corteEm === corteEm)
    const porStatus: Record<Status, number> = { aguardando: 0, em_separacao: 0, separado: 0, em_conferencia: 0, conferido: 0, expedido: 0 }
    for (const p of doCorte) porStatus[p.status]++
    return { transportadoraId: id, corteEm, total: doCorte.length, atrasados: abertos.filter(vencido).length, porStatus }
  })
}
