import type { Status } from './fluxo.ts'

export interface VolumeLido { transportadoraId: number; transportadora: string; statusPedido: Status; romaneioId: number | null }
export type ResultadoCarga = { tipo: 'ok' | 'repetido' | 'recusado'; mensagem: string }

export function avaliarCarga(romaneio: { id: number; transportadoraId: number }, v: VolumeLido | undefined): ResultadoCarga {
  if (!v) return { tipo: 'recusado', mensagem: 'Volume não encontrado' }
  if (v.romaneioId === romaneio.id) return { tipo: 'repetido', mensagem: 'Já está no caminhão' }
  if (v.romaneioId !== null) return { tipo: 'recusado', mensagem: 'Já embarcou em outro romaneio' }
  if (v.transportadoraId !== romaneio.transportadoraId) return { tipo: 'recusado', mensagem: `Volume da ${v.transportadora}` }
  if (v.statusPedido !== 'conferido') return { tipo: 'recusado', mensagem: 'Pedido ainda não conferido' }
  return { tipo: 'ok', mensagem: 'Embarcado' }
}

export interface VolumeNaDoca { pedido: number; carregado: boolean }
/** Pedidos com parte dos volumes no caminhão e parte no chão. Com um deles, o romaneio não fecha. */
export function pedidosPartidos(volumes: readonly VolumeNaDoca[]): { pedido: number; carregados: number; total: number }[] {
  const conta = new Map<number, { pedido: number; carregados: number; total: number }>()
  for (const v of volumes) {
    const c = conta.get(v.pedido) ?? { pedido: v.pedido, carregados: 0, total: 0 }
    c.total++
    if (v.carregado) c.carregados++
    conta.set(v.pedido, c)
  }
  return [...conta.values()].filter((c) => c.carregados > 0 && c.carregados < c.total)
}

/** Placa brasileira, antiga (ABC1234) ou Mercosul (ABC1D23), sem hífen; null se não for. */
export function lerPlaca(texto: string): string | null {
  const p = texto.toUpperCase().replace(/[\s-]/g, '')
  return /^[A-Z]{3}\d[A-Z\d]\d{2}$/.test(p) ? p : null
}
