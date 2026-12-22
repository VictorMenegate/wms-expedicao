import { useState } from 'react'
import { urgencia } from '../../core/corte.ts'
import { NOME_STATUS, STATUS } from '../../core/fluxo.ts'
import { CAIXAS } from '../../core/onda.ts'
import type { PedidoResumo, Quadro as Dados } from '../../server/servicos/pedidos.ts'
import { plural, PortaDoca, Prazo, hora, useAgora, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Estado, Selo, tentar, Topo } from '../kit/ui.tsx'
import { iniciais, useTurno } from '../operador.tsx'

export function Quadro() {
  const { eu } = useTurno()
  const agora = useAgora()
  const { dados, recarregar, ...estado } = useDados<Dados>('/api/quadro')
  usePulso(recarregar)
  const [doca, setDoca] = useState<number | null>(null)
  const [marcados, setMarcados] = useState<number[]>([])
  const pedidos = (dados?.pedidos ?? []).filter((p) => doca === null || p.transportadoraId === doca)
  const escolhidos = marcados.flatMap((id) => dados?.pedidos.find((p) => p.id === id && p.status === 'aguardando') ?? [])
  const naCasa = (dados?.pedidos ?? []).filter((p) => p.status !== 'expedido').length

  const marcar = (id: number) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))
  const sugerir = () => tentar(async () => { setDoca(null); setMarcados((await api<{ ids: number[] }>('/api/ondas/sugestao')).ids) })
  const criar = async () => {
    await tentar(async () => {
      const { id } = await api<{ id: number }>('/api/ondas', 'POST', { operadorId: eu.id, pedidos: escolhidos.map((p) => ({ id: p.id, versao: p.versao })) })
      ir(`/ondas/${id}`)
    })
    void recarregar()
  }
  const receber = () => tentar(async () => { await api('/api/pedidos/receber', 'POST', { quantidade: 3 }); await recarregar() }, '3 pedidos recebidos')

  return (
    <>
      <Topo titulo="Expedição" sub={dados && `${plural(naCasa, 'pedido', 'pedidos')} na casa`}>
        <Botao onClick={receber}>Receber pedidos</Botao>
        <Botao onClick={sugerir}>Sugerir onda</Botao>
        <Botao tipo="primario" disabled={!escolhidos.length || escolhidos.length > CAIXAS} onClick={criar}>
          {escolhidos.length > CAIXAS ? `Máximo ${CAIXAS}` : `Criar onda${escolhidos.length ? ` (${escolhidos.length})` : ''}`}
        </Botao>
      </Topo>
      <Estado {...estado}>
        <div className="docas">
          {dados?.docas.map((d) => <PortaDoca key={d.transportadoraId} doca={d} agora={agora} ativa={doca === d.transportadoraId} aoTocar={() => setDoca(doca === d.transportadoraId ? null : d.transportadoraId)} />)}
        </div>
        <div className="quadro">
          {STATUS.map((s) => {
            const lista = pedidos.filter((p) => p.status === s)
            if (s === 'expedido') lista.sort((a, b) => b.expedidoEm!.localeCompare(a.expedidoEm!))
            return (
              <section key={s} className="coluna">
                <header><i className={`etapa-${s}`} /><h2>{NOME_STATUS[s]}</h2><b>{lista.length}</b></header>
                <div className="pilha">
                  {lista.map((p) => <Ficha key={p.id} p={p} agora={agora} marcado={marcados.includes(p.id)} aoMarcar={() => marcar(p.id)} />)}
                </div>
              </section>
            )
          })}
        </div>
      </Estado>
    </>
  )
}

function destino(p: PedidoResumo) {
  if (p.status === 'em_separacao') return `/ondas/${p.ondaId}`
  return p.status === 'em_conferencia' ? `/conferencia/${p.id}` : `/pedidos/${p.id}`
}

function Ficha({ p, agora, marcado, aoMarcar }: { p: PedidoResumo; agora: Date; marcado: boolean; aoMarcar: () => void }) {
  const saiu = p.status === 'expedido'
  return (
    <article className={`ficha ficha-${saiu ? 'saiu' : urgencia(p.corteEm, agora)} ${marcado ? 'ficha-marcada' : ''}`}>
      <div className="ficha-topo">
        {p.status === 'aguardando' && <input type="checkbox" checked={marcado} onChange={aoMarcar} aria-label={`Marcar pedido ${p.numero}`} />}
        <a href={`#${destino(p)}`}>{p.numero}</a>
        {saiu ? <span className="prazo tom-bom">{hora(p.expedidoEm!)}</span> : <Prazo corteEm={p.corteEm} />}
      </div>
      <p>{p.cliente}</p>
      {!saiu && <small>{p.transportadora} · {p.unidades} un.</small>}
      {p.responsavel && <div className="ficha-quem"><span className="iniciais" title={p.responsavel}>{iniciais(p.responsavel)}</span><progress max={p.unidades} value={p.feitas} aria-label="Andamento" /></div>}
      {p.faltaAberta ? <Selo tom="ruim">Falta</Selo> : null}
      {p.retorno && p.status === 'aguardando' && <Selo tom="aviso">{p.retorno}</Selo>}
    </article>
  )
}
