import { useEffect, useRef, useState, type FormEvent } from 'react'
import { barrasCode128 } from '../core/code128.ts'
import { duracao, horaLocal, minutosAte, urgencia, type Doca } from '../core/corte.ts'
import { escreverEndereco, type Endereco } from '../core/enderecos.ts'
import { NOME_STATUS, STATUS, type Status } from '../core/fluxo.ts'
import { Botao, Selo, type Tom } from './kit/ui.tsx'

export const hora = (iso: string) => horaLocal(new Date(iso))
export const quilos = (g: number) => `${(g / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export function agrupar<T, K>(lista: readonly T[], chave: (t: T) => K): [K, T[]][] {
  const grupos = new Map<K, T[]>()
  for (const t of lista) grupos.set(chave(t), [...(grupos.get(chave(t)) ?? []), t])
  return [...grupos]
}

/** Recarrega de tempos em tempos, só com a aba à vista. */
export function usePulso(recarregar: () => unknown, ms = 10_000) {
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void recarregar() }, ms)
    return () => clearInterval(t)
  }, [recarregar, ms])
}
export function useAgora(ms = 10_000) {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), ms); return () => clearInterval(t) }, [ms])
  return agora
}

const TOM_URGENCIA = { atrasado: 'ruim', critico: 'ruim', atencao: 'aviso', folga: 'neutro' } as const
export function Prazo(p: { corteEm: string }) {
  const agora = useAgora()
  const u = urgencia(p.corteEm, agora)
  const t = duracao(minutosAte(p.corteEm, agora))
  return <span className={`prazo tom-${TOM_URGENCIA[u]}`} title={`Corte ${hora(p.corteEm)}`}>{u === 'atrasado' ? `−${t}` : t}</span>
}

const TOM_STATUS: Record<Status, Tom> = { aguardando: 'neutro', em_separacao: 'aviso', separado: 'destaque', em_conferencia: 'aviso', conferido: 'bom', expedido: 'bom' }
export const SeloStatus = (p: { status: Status }) => <Selo tom={TOM_STATUS[p.status]}>{NOME_STATUS[p.status]}</Selo>

export const Placa = (p: { e: Endereco; grande?: boolean }) => (
  <span className={`placa ${p.grande ? 'placa-g' : ''}`} aria-label={`Endereço ${escreverEndereco(p.e)}`}>
    <b>{p.e.rua}</b><b>{String(p.e.modulo).padStart(2, '0')}</b><b>{p.e.nivel}</b>
  </span>
)

export function Etapas(p: { porStatus: Record<Status, number>; total: number }) {
  return (
    <div className="etapas" role="img" aria-label={STATUS.map((s) => `${NOME_STATUS[s]}: ${p.porStatus[s]}`).join(', ')}>
      {[...STATUS].reverse().map((s) => p.porStatus[s] > 0 && <i key={s} className={`etapa-${s}`} style={{ flexGrow: p.porStatus[s] }} title={`${NOME_STATUS[s]}: ${p.porStatus[s]}`} />)}
    </div>
  )
}

export function PortaDoca(p: { doca: Doca & { nome: string; doca: number }; agora: Date; ativa?: boolean; aoTocar?: () => void }) {
  const d = p.doca
  const falta = d.total - d.porStatus.expedido
  const u = d.corteEm && falta ? urgencia(d.corteEm, p.agora) : 'folga'
  const dentro = (
    <>
      <span className="doca-num">{d.doca}</span>
      <span className="doca-nome">{d.nome}</span>
      <span className="doca-corte">{d.corteEm ? hora(d.corteEm) : 'Sem pedido'}</span>
      <strong className="doca-tempo">{!d.total ? '' : !falta ? 'Saiu' : `${u === 'atrasado' ? '−' : ''}${duracao(minutosAte(d.corteEm!, p.agora))}`}</strong>
      <Etapas porStatus={d.porStatus} total={d.total} />
      <span className="doca-pe"><span>{d.total ? (falta ? `${falta} de ${d.total} na casa` : `${d.total} embarcados`) : '\u00a0'}</span>{d.atrasados > 0 && <b className="tom-ruim">{plural(d.atrasados, 'atrasado', 'atrasados')}</b>}</span>
    </>
  )
  const classe = `doca doca-${falta ? u : 'saiu'}`
  return p.aoTocar ? <button type="button" className={classe} aria-pressed={p.ativa} onClick={p.aoTocar}>{dentro}</button> : <div className={classe}>{dentro}</div>
}

let audio: AudioContext | undefined
/** Agudo curto para certo, grave para errado: no galpão ninguém olha a tela a cada bipe. */
function apitar(bom: boolean) {
  try {
    audio ??= new AudioContext()
    const o = audio.createOscillator()
    const g = audio.createGain()
    o.frequency.value = bom ? 1320 : 180
    o.type = bom ? 'sine' : 'square'
    g.gain.value = 0.06
    o.connect(g).connect(audio.destination)
    o.start()
    o.stop(audio.currentTime + (bom ? 0.09 : 0.32))
  } catch { /* aparelho sem áudio */ }
}

export interface Retorno { bom: boolean; mensagem: string }
/**
 * Campo do leitor, que se comporta como teclado e termina em Enter. Os bipes entram numa fila: o leitor
 * é mais rápido que a rede, e a resposta de um não pode engolir o seguinte.
 */
export function Leitor(p: { aoBipar: (texto: string, chave: string) => Promise<Retorno>; exemplo?: string | undefined; rotulo?: string }) {
  const campo = useRef<HTMLInputElement>(null)
  const fila = useRef(Promise.resolve())
  const tratar = useRef(p.aoBipar)
  tratar.current = p.aoBipar
  const [ultimo, setUltimo] = useState<(Retorno & { n: number }) | null>(null)

  useEffect(() => {
    const focar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement
      if (/^[\dA-Z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !alvo.closest('input,select,textarea,dialog')) campo.current?.focus()
    }
    addEventListener('keydown', focar)
    return () => removeEventListener('keydown', focar)
  }, [])

  const enfileirar = (texto: string) => {
    if (!texto.trim()) return
    const chave = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
    fila.current = fila.current.then(async () => {
      let r: Retorno
      for (let vez = 0; ; vez++) {
        try { r = await tratar.current(texto, chave); break } catch (e) {
          // TypeError é a rede que caiu; repetir com a mesma chave não conta em dobro.
          if (e instanceof TypeError && vez < 2) { await new Promise((ok) => setTimeout(ok, 400 * (vez + 1))); continue }
          r = { bom: false, mensagem: e instanceof TypeError ? 'Sem conexão' : (e as Error).message }
          break
        }
      }
      apitar(r.bom)
      setUltimo((u) => ({ ...r, n: (u?.n ?? 0) + 1 }))
      // Deixa a tela receber o resultado antes do próximo da fila.
      await new Promise((ok) => setTimeout(ok, 20))
    })
  }
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    enfileirar(campo.current!.value)
    campo.current!.value = ''
  }
  return (
    <form className="leitor" onSubmit={enviar}>
      <div className="leitor-campo">
        <input ref={campo} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label={p.rotulo ?? 'Código'} placeholder={p.rotulo ?? 'Bipe o código'} />
        <Botao type="submit" tipo="primario">Bipar</Botao>
        {p.exemplo && <Botao onClick={() => enfileirar(p.exemplo!)}>Simular</Botao>}
      </div>
      <div key={ultimo?.n ?? 0} className={`visor ${ultimo ? (ultimo.bom ? 'visor-bom' : 'visor-ruim') : ''}`} role="status">{ultimo?.mensagem ?? 'Pronto'}</div>
    </form>
  )
}

export function CodigoBarras(p: { texto: string; altura?: number }) {
  const { barras, largura } = barrasCode128(p.texto)
  const a = p.altura ?? 50
  return (
    <svg className="barras128" viewBox={`0 0 ${largura} ${a}`} preserveAspectRatio="none" role="img" aria-label={`Código ${p.texto}`} shapeRendering="crispEdges">
      <rect width={largura} height={a} fill="#fff" />
      {barras.map((b) => <rect key={b.x} x={b.x} width={b.largura} height={a} fill="#000" />)}
    </svg>
  )
}
