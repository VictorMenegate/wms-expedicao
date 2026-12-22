import type { PedidoVisto } from '../../server/servicos/pedidos.ts'
import { hora, plural, Prazo, quilos, SeloStatus, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Cartao, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'
import { useTurno } from '../operador.tsx'

export function Pedido({ id }: { id: number }) {
  const { eu } = useTurno()
  const { dados: p, recarregar, ...estado } = useDados<PedidoVisto>(`/api/pedidos/${id}`)
  usePulso(recarregar)
  if (!p) return <Estado {...estado}>{null}</Estado>
  const ref = { operadorId: eu.id, versao: p.versao }
  const agir = async (rota: string, corpo: object, destino: (r: { id: number }) => string | null) => {
    let para: string | null = null
    await tentar(async () => { para = destino(await api<{ id: number }>(rota, 'POST', corpo)) })
    if (para) ir(para)
    else void recarregar()
  }
  const embarcado = p.volumes.some((v) => v.romaneioId !== null)
  return (
    <>
      <Topo titulo={`Pedido ${p.numero}`} sub={<>{p.cliente} · {p.cidade}, {p.uf} · {p.canal}</>}>
        {p.status === 'aguardando' && <Botao tipo="primario" onClick={() => agir('/api/ondas', { operadorId: eu.id, pedidos: [{ id, versao: p.versao }] }, (r) => `/ondas/${r.id}`)}>Separar</Botao>}
        {p.status === 'em_separacao' && <Botao tipo="primario" onClick={() => ir(`/ondas/${p.ondaId}`)}>Ver onda</Botao>}
        {p.status === 'separado' && (p.faltaAberta
          ? <Botao tipo="primario" onClick={() => ir('/faltas')}>Ver falta</Botao>
          : <Botao tipo="primario" disabled={p.separadores.includes(eu.id)} onClick={() => agir(`/api/pedidos/${id}/conferir`, ref, () => `/conferencia/${id}`)}>{p.separadores.includes(eu.id) ? 'Você separou' : 'Conferir'}</Botao>)}
        {p.status === 'em_conferencia' && <Botao tipo="primario" onClick={() => ir(`/conferencia/${id}`)}>Ver conferência</Botao>}
        {p.status === 'conferido' && eu.supervisor && !embarcado && <Botao onClick={() => agir(`/api/pedidos/${id}/reabrir`, ref, () => null)}>Reabrir</Botao>}
        {(p.status === 'conferido' || p.status === 'expedido') && <Botao tipo="primario" onClick={() => ir(`/pedidos/${id}/etiquetas`)}>Etiquetas</Botao>}
      </Topo>
      <div className="linha-flex">
        <SeloStatus status={p.status} />
        <Selo>{p.transportadora} · doca {p.doca}</Selo>
        <Selo>Corte {data(p.corteEm).slice(0, 5)} {hora(p.corteEm)}</Selo>
        {p.status !== 'expedido' && <Prazo corteEm={p.corteEm} />}
        {p.retorno && p.status === 'aguardando' && <Selo tom="aviso">{p.retorno}</Selo>}
        {p.recusas > 0 && <Selo tom="ruim">{plural(p.recusas, 'bipe recusado', 'bipes recusados')}</Selo>}
      </div>
      <div className="mesa">
        <Cartao titulo="Itens">
          <Tabela linhas={p.itens} chave={(i) => i.id} colunas={[
            { titulo: 'Produto', ver: (i) => <>{i.nome}<small>{i.sku} · {i.ean}</small></> },
            { titulo: 'Pedido', num: true, ver: (i) => i.quantidade },
            { titulo: 'Coletado', num: true, ver: (i) => i.coletado },
            { titulo: 'Falta', num: true, ver: (i) => i.falta ? <span className="tom-ruim">{i.falta}</span> : '0' },
            { titulo: 'Conferido', num: true, ver: (i) => i.conferido },
          ]} />
        </Cartao>
        <div className="grade">
          {p.volumes.length > 0 && (
            <Cartao titulo="Volumes">
              <ul className="itens">{p.volumes.map((v) => (
                <li key={v.id}><span className="conta">{v.numero}</span><div className="cresce"><b>{v.codigo}</b><small>{v.embalagem}{v.pesoG ? ` · ${quilos(v.pesoG)}` : ''}</small></div>{v.romaneioId && <a href={`#/romaneios/${v.romaneioId}`}>Romaneio {v.romaneioId}</a>}</li>
              ))}</ul>
            </Cartao>
          )}
          <Cartao titulo="Histórico">
            <ol className="historico">{p.eventos.map((e) => <li key={e.id}><time>{hora(e.em)}</time><div>{e.texto}{e.operador && <small>{e.operador}</small>}</div></li>)}</ol>
          </Cartao>
        </div>
      </div>
    </>
  )
}
