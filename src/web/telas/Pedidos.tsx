import { useDeferredValue, useState } from 'react'
import { NOME_STATUS, STATUS } from '../../core/fluxo.ts'
import type { PedidoResumo } from '../../server/servicos/pedidos.ts'
import { hora, SeloStatus } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Cartao, Estado, Tabela, Topo } from '../kit/ui.tsx'

export function Pedidos() {
  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState('')
  const termo = useDeferredValue(busca)
  const q = new URLSearchParams({ busca: termo, ...(status ? { status } : {}) })
  const { dados, erro, carregando } = useDados<PedidoResumo[]>(`/api/pedidos?${q}`)
  return (
    <>
      <Topo titulo="Pedidos">
        <input type="search" aria-label="Buscar" placeholder="Número ou cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select aria-label="Situação" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos</option>{STATUS.map((s) => <option key={s} value={s}>{NOME_STATUS[s]}</option>)}</select>
      </Topo>
      <Cartao>
        <Estado carregando={carregando && !dados} {...(erro ? { erro } : {})}>
          <Tabela linhas={dados ?? []} chave={(p) => p.id} aoAbrir={(p) => ir(`/pedidos/${p.id}`)} vazio="Nenhum pedido" colunas={[
            { titulo: 'Pedido', ver: (p) => <b>{p.numero}</b> },
            { titulo: 'Cliente', ver: (p) => <>{p.cliente}<small>{p.cidade} · {p.uf}</small></> },
            { titulo: 'Canal', ver: (p) => p.canal },
            { titulo: 'Transportadora', ver: (p) => p.transportadora },
            { titulo: 'Unidades', num: true, ver: (p) => p.unidades },
            { titulo: 'Corte', num: true, ver: (p) => <>{hora(p.corteEm)}<small>{data(p.corteEm)}</small></> },
            { titulo: 'Situação', ver: (p) => <SeloStatus status={p.status} /> },
          ]} />
        </Estado>
      </Cartao>
    </>
  )
}
