import { useState } from 'react'
import type { Falta } from '../../server/servicos/pedidos.ts'
import { agrupar, Placa, Prazo, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Selo, tentar, Topo, Vazio } from '../kit/ui.tsx'
import { useTurno } from '../operador.tsx'

export function Faltas() {
  const { eu } = useTurno()
  const { dados, recarregar, ...estado } = useDados<Falta[]>('/api/faltas')
  usePulso(recarregar)
  const [repondo, setRepondo] = useState<Falta[] | null>(null)
  const grupos = agrupar(dados ?? [], (f) => f.pedidoId).map(([, itens]) => itens)
  const decidir = async (f: Falta, corpo: object, ok: string) => {
    if (await tentar(() => api(`/api/pedidos/${f.pedidoId}/falta`, 'POST', { operadorId: eu.id, versao: f.versao, ...corpo }), ok)) setRepondo(null)
    await recarregar()
  }
  return (
    <>
      <Topo titulo="Faltas">{!eu.supervisor && grupos.length > 0 && <Selo tom="aviso">Só supervisor decide</Selo>}</Topo>
      <Estado {...estado}>
        {!grupos.length && <Cartao><Vazio>Nenhuma falta em aberto</Vazio></Cartao>}
        {grupos.map((g) => {
          const f = g[0]!
          return (
            <Cartao key={f.pedidoId} titulo={<a href={`#/pedidos/${f.pedidoId}`}>{f.numero} · {f.cliente}</a>} acao={<Prazo corteEm={f.corteEm} />}>
              <ul className="itens">
                {g.map((i) => <li key={i.produtoId}><Placa e={i} /><div className="cresce">{i.produto}</div><Selo tom="ruim">Falta {i.falta} de {i.quantidade}</Selo></li>)}
              </ul>
              <div className="acoes pe">
                <Botao disabled={!eu.supervisor || f.coletadoPedido === 0} onClick={() => decidir(f, { decisao: 'parcial' }, 'Envio parcial liberado')}>Enviar parcial</Botao>
                <Botao tipo="primario" disabled={!eu.supervisor} onClick={() => setRepondo(g)}>Repor</Botao>
              </div>
            </Cartao>
          )
        })}
      </Estado>
      {repondo && <Repor itens={repondo} aoFechar={() => setRepondo(null)} aoConfirmar={(saldos) => decidir(repondo[0]!, { decisao: 'repor', saldos }, 'Voltou à fila')} />}
    </>
  )
}

function Repor(p: { itens: Falta[]; aoFechar: () => void; aoConfirmar: (s: { produtoId: number; saldo: number }[]) => void }) {
  const [saldos, setSaldos] = useState(() => p.itens.map((i) => String(i.falta)))
  const validos = p.itens.every((i, n) => /^\d{1,5}$/.test(saldos[n]!) && Number(saldos[n]) >= i.falta)
  return (
    <Dialogo titulo="Repor prateleira" aoFechar={p.aoFechar} pe={<Botao tipo="primario" disabled={!validos} onClick={() => p.aoConfirmar(p.itens.map((i, n) => ({ produtoId: i.produtoId, saldo: Number(saldos[n]) })))}>Repor</Botao>}>
      {p.itens.map((i, n) => (
        <Campo key={i.produtoId} rotulo={`Novo saldo de ${i.produto}`} dica={`Mínimo ${i.falta}`}>
          {(id) => <input id={id} inputMode="numeric" value={saldos[n]} onChange={(e) => setSaldos((s) => s.map((v, k) => (k === n ? e.target.value : v)))} />}
        </Campo>
      ))}
    </Dialogo>
  )
}
